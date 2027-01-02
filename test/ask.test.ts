/** The Intelligence agent. The replies are scripted, so each test shows what code does with a good or a bad one. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { USERS } from "../src/lib/domain";
import { startFake } from "./fake-gemini";

process.env.PGLITE_DIR = "memory"; process.env.GEMINI_API_KEY = "test"; process.env.SAVED_RUNS_DIR = "/tmp/caseready-no-saved-runs"; process.env.GEMINI_RPM = "10000"; process.env.GEMINI_RPD = "10000";
let fake: Awaited<ReturnType<typeof startFake>>, subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), ai: typeof import("../src/lib/agents/intelligence"), desk: typeof import("../src/lib/desk");
const [maya] = USERS, actor = { name: "Test", role: "test" }, id = async (name: string) => (await subs.listSubmissions()).find((s) => s.insured.startsWith(name))!.id;
const say = (answer: string, sources: string[] = [], found = true) => ({ json: { answer, sources, found } });
/** Asks with scripted replies, and gives back the answer with what the agent was sent. */
async function ask(question: string, replies: ReturnType<typeof say>[], current?: string) {
  const sent: string[] = [], notes: string[] = []; let n = 0;
  fake.ask = (asked) => { sent.push(JSON.stringify(asked.input)); return replies[Math.min(n++, replies.length - 1)]; };
  return { a: await ai.intelligenceAgent(question, { user: maya, current, note: (t) => notes.push(t) }), sent, notes };
}
before(async () => {
  fake = await startFake(); process.env.GOOGLE_GEMINI_BASE_URL = fake.url;
  subs = await import("../src/lib/submissions"); pipe = await import("../src/lib/agents/orchestrator"); ai = await import("../src/lib/agents/intelligence"); desk = await import("../src/lib/desk");
  await subs.ready(); for (const s of (await subs.listSubmissions()).filter((x) => x.docs)) await pipe.runPipeline(s.id, actor, false);
});
after(() => fake.close());

test("who has waited longest is worked out by the desk, and a closed submission is never the answer", async () => {
  const F = await desk.getFigures(), top = [...F.late].sort((a, b) => b.days - a.days)[0]; assert.equal(top.insured, "Delmar Print Works");
  const wrong = say("Wexley Tool and Die has waited longest.", ["TF-2042"]), right = say(`Delmar Print Works has waited longest, ${top.waited}. The documents disagree about the sprinklers.`, [top.id]), x = await ask("Who has waited longest, and why?", [wrong, right]);
  assert.match(x.sent[0], new RegExp(`1\\. ${top.id} Delmar Print Works.+has waited ${top.waited}`), "the agent is given the answer Home shows"); assert.match(x.sent[0], /CLOSED[^\n]*nobody is waiting/);
  assert.match(x.sent[1], /decided and closed/); assert.match(x.sent[1], /waited longest is Delmar Print Works/); assert.match(x.a.answer, /^Delmar/); assert.deepEqual(x.a.sources.map((s) => s.label), ["Delmar Print Works"]);
  const stuck = (await ask("Who has waited longest, and why?", [wrong])).a; assert.equal(stuck.unsure, true); assert.match(stuck.answer, /won’t guess/); assert.deepEqual(stuck.sources, []);
});
test("a suggested question is always answered, from the figures when Gemini has no good answer", async () => {
  const { ideasFor, fromFigures } = await import("../src/lib/agents/from-figures"), F = await desk.getFigures(), all = [...ideasFor(F), "Which submissions are over the $10m limit?", ...F.decided.map((r) => `Why was ${r.insured} ${r.decided.act === "quote" ? "quoted" : "declined"}?`), ...F.open.map((r) => `What is ${r.insured} still missing?`)];
  assert.equal(ideasFor(F).length, 3);
  for (const x of all) { const a = fromFigures(x, F); assert.ok(a && a.answer.length > 20 && a.sources.length, x); assert.ok(!/undefined|\.\.|\bD\d\b/.test(a.answer), a.answer); }
  assert.match(fromFigures("Who has waited longest, and why?", F)!.answer, /^Delmar Print Works has waited longest: /); assert.match(fromFigures("Which submissions are over the $10m limit?", F)!.answer, /^5 open submissions are over the \$10m limit, because of their insured value: .*Orrin/); assert.match(fromFigures("Which open submissions are over Rob’s limit, and why?", F)!.answer, /because of their insured value/);
  assert.equal(fromFigures("Why was the roof replaced?", F), undefined); assert.equal(fromFigures("How many are open?", F), undefined);
  fake.ask = () => say("Wexley Tool and Die has waited longest.", ["TF-2042"]);
  const bad = await ai.answerTo("Who has waited longest, and why?", { user: maya }); assert.equal(bad.model, "figures"); assert.match(bad.instead!, /didn’t match/); assert.match(bad.answer, /^Delmar/);
  fake.ask = () => say(`Delmar Print Works has waited longest, ${F.late.find((r) => r.insured === "Delmar Print Works")!.waited}.`, ["DESK"]);
  assert.notEqual((await ai.answerTo("Who has waited longest, and why?", { user: maya })).model, "figures", "a good answer from Gemini is the one shown");
});
test("a premium in a loss run is never given as ours", async () => {
  const x = await id("Tolland"), q = "What premium did we charge them last year?", wrong = say("We charged them $40,100 last year.", [x]), right = say("We have never insured Tolland Furniture. We quoted in 2024 and they did not take it up. The $40,100 on the loss run was charged by another insurer.", ["S-6120", x]);
  const r = await ask(q, [wrong, right], x);
  assert.match(r.sent[0], /Tarnfield never charged these premiums/); assert.match(r.sent[0], /S-6120.+not taken up/i); assert.match(r.sent[1], /another insurer's loss run/);
  assert.match(r.a.answer, /never insured/); assert.match(r.a.sources.find((s) => s.ref === "S-6120")!.text!, /not taken up/i, "our own record is shown in words");
  assert.equal((await ask(q, [wrong], x)).a.unsure, true); assert.ok(r.notes.includes("Opening Tolland Furniture"));
});
test("our own policy is told apart from another insurer's figures", async () => {
  const { ourRecords, lossRun } = await import("../src/lib/agents/desk-facts"), of = async (n: string) => { const r = (await subs.getRun(await id(n)))!.result, ours = ourRecords((await subs.getSubmission(await id(n)))!.insured, r); return { refs: ours.map((h) => h.ref), whose: lossRun(r, ours).whose }; };
  assert.deepEqual((await of("Tolland")).refs, ["S-6120"]); assert.deepEqual((await of("Kessler")).refs, ["S-7741"]); assert.deepEqual((await of("Marrow")).refs, [], "a neighbour is not the same business");
  const r = await of("Ridgeway"); assert.deepEqual(r.refs, ["P-20417"]); assert.match(r.whose, /Compare it with our own policies/);
});
test("a figure nobody gave, or an answer without a source, is not shown", async () => {
  assert.equal((await ask("How many are open?", [say("There are 73 open submissions.", ["DESK"])])).a.unsure, true);
  assert.equal((await ask("How are we doing?", [say("Very well.", ["TF-9999"])])).a.unsure, true);
  const none = (await ask("What did Tolland pay for its trucks?", [say("I could not find that. I looked at the file and our records.", [], false)])).a; assert.equal(none.unsure, undefined); assert.match(none.answer, /could not find/);
  const open = (await ask("How many are open?", [say("8 submissions are open.", ["DESK"])])).a; assert.deepEqual(open.sources.map((s) => s.href), ["/reports"]);
});
test("an answer cites the line that states the fact, claims included", async () => {
  const x = await id("Tolland"), { losses } = (await subs.getRun(x))!.result, fire = losses.find((l) => /fire/i.test(l.description))!, text = `Tolland Furniture had a fire in ${fire.date.slice(0, 4)}. It cost $${fire.incurred.toLocaleString("en-US")}.`;
  const a = await ask("What happened with the fire?", [say(text, [x])], x), claim = a.a.sources.find((s) => s.ref === `${x}/${fire.id}`)!;
  assert.ok(a.sent[0].includes(`${x}/${fire.id}`), "the agent is given a source for each claim"); assert.equal(a.sent.length, 1, "code finds the line, so nothing is sent back");
  assert.match(claim.label, new RegExp(`^Tolland Furniture, .+, line ${fire.line}$`)); assert.equal(claim.href, `/submissions/${x}?src=${fire.id}`); assert.match(claim.text!, /fire/i);
  // A figure that stands on several lines, or on none, is sent back once.
  const { cite } = await import("../src/lib/agents/desk-facts"), line = (ref: string, n: number, says: string) => ({ ref, id: "TF-1", doc: "D1", line: n, says }), two = [line("TF-1/L1", 4, "2023-05-20 Glycol leak 18600"), line("TF-1/L2", 5, "2023-08-03 Guest slipped 9400"), line("TF-1/R1", 6, "2023-2024 42300")];
  assert.deepEqual(cite("The leak in 2023 cost $18,600.", [], two, ""), { add: ["TF-1/L1"], left: [] }); assert.deepEqual(cite("There were claims in 2023.", [], two, ""), { add: [], left: [2023] });
  assert.deepEqual(cite("The ratio is 67%.", ["TF-1"], two, "is 67%."), { add: [], left: [] }); assert.deepEqual(cite("Something in 2023.", ["TF-1/L2"], two, ""), { add: [], left: [] });
});
test("a question can be stopped, and stops asking Gemini", async () => {
  let n = 0; fake.ask = () => { n++; return { ...say("Late.", ["DESK"]), wait: 1500 }; };
  const c = new AbortController(), t0 = Date.now(), p = ai.intelligenceAgent("How many are open?", { user: maya, signal: c.signal }); setTimeout(() => c.abort(new Error("Stopped")), 300);
  await assert.rejects(p, /Stopped/); assert.ok(Date.now() - t0 < 1200); await new Promise((r) => setTimeout(r, 1600)); assert.equal(n, 1); assert.ok(ai.ASK_MS < 120_000);
});

test("only the insured value puts a submission over the limit", async () => {
  const { unfounded } = await import("../src/lib/agents/desk-facts"), seen = { text: "13,800,000 11,900,000 13.8 11.9 10 10,000,000", premiums: [], open: [], closed: [] }, n = (a: string) => unfounded("Which are over Rob's limit, and why?", a, seen).length;
  assert.equal(n("Benning Hotels is over the limit due to a liability loss pattern."), 1); assert.equal(n("Ridgeway Foods exceeds the $10m limit because of an undisclosed prior cancellation."), 1);
  assert.equal(n("Benning Hotels is over the $10m limit because it is insured for $13.8m."), 0); assert.equal(n("They are over the limit because their insured values are above $10m."), 0);
  assert.equal(unfounded("Which open submissions are over Rob’s limit, and why?", "None of Rob’s submissions are over the limit.", { ...seen, over: ["Benning Hotels", "Ridgeway Foods"] }).length, 1);
  assert.equal(n("Orrin is referred because ammonia is above our limit."), 0); assert.equal(n("Benning Hotels shows a liability loss pattern."), 0);
});
