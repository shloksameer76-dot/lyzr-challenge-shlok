import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { USERS, type RunResult } from "../src/lib/domain";
import { startFake } from "./fake-gemini";

process.env.PGLITE_DIR = "memory"; process.env.GEMINI_API_KEY = "test"; process.env.SAVED_RUNS_DIR = "/tmp/caseready-no-saved-runs"; process.env.GEMINI_RPM = "10000"; process.env.GEMINI_RPD = "10000";
let fake: Awaited<ReturnType<typeof startFake>>, subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), db: typeof import("../src/lib/db"), gem: typeof import("../src/lib/gemini"), guide: typeof import("../src/lib/guidelines");
const [maya, rob, helen, ingrid, sam] = USERS;
const actor = { name: "Test", role: "test" };
const id = async (name: string) => (await subs.listSubmissions()).find((s) => s.insured.startsWith(name))!.id;
const read = async (name: string) => { const x = await id(name); await pipe.runPipeline(x, actor, true); return { id: x, r: (await subs.getRun(x))!.result as RunResult }; };
const result = (r: RunResult, g: string) => r.checks.filter((c) => c.id === g).map((c) => c.result);

before(async () => {
  fake = await startFake(); process.env.GOOGLE_GEMINI_BASE_URL = fake.url;
  subs = await import("../src/lib/submissions"); pipe = await import("../src/lib/agents/orchestrator"); db = await import("../src/lib/db"); gem = await import("../src/lib/gemini"); guide = await import("../src/lib/guidelines");
  await subs.ready();
});
after(() => fake.close());

test("the desk starts with eight samples to work on and five earlier decisions", async () => { const all = await subs.listSubmissions(); assert.equal(all.filter((s) => s.docs).length, 8); assert.equal(all.filter((s) => s.last_decision).length, 5); });

test("a clean file may be quoted", async () => {
  const { r } = await read("Tolland");
  assert.deepEqual(r.checks.filter((c) => c.result !== "pass"), []);
  assert.equal(r.recommendation!.action, "quote");
  assert.ok(r.facts.length > 15 && r.facts.every((f) => f.verified), "every detail matched its source");
});
test("sources that do not exist are removed or flagged", async () => {
  const { r } = await read("Ridgeway");
  assert.deepEqual(r.findings[0].sources, ["P-20417", "G-14"]);
  assert.equal(r.risk.factors.length, 1);
  assert.equal(r.recommendation!.reasons[1].unsupported, true);
  assert.deepEqual(result(r, "G-07"), ["missing"]);
});
test("limits are applied by code", async () => {
  const orrin = (await read("Orrin")).r;
  assert.deepEqual([result(orrin, "G-02"), result(orrin, "G-08"), result(orrin, "G-09")], [["refer"], ["refer"], ["refer"]]);
  assert.deepEqual(result((await read("Lakefront")).r, "G-05"), ["decline"]);
  assert.deepEqual(result((await read("Benning")).r, "G-06"), ["refer"]);
});
test("an agent cannot recommend what the rules forbid", async () => {
  const { holdToRules } = await import("../src/lib/agents/triage");
  const rec = { action: "quote", headline: "", summary: "", reasons: [], counterpoints: [], questions: [], conditions: [], broker_email: { subject: "", body: "" } } as const;
  const out = holdToRules(rec as any, [{ id: "G-05", title: "Flood", result: "decline", detail: "", sources: [] }]);
  assert.equal(out.action, "decline"); assert.equal(out.adjusted!.from, "quote");
});
test("where the guide is clear, code settles the suggestion", async () => {
  const { holdToRules } = await import("../src/lib/agents/triage"), { applyGuidelines, allowedActions } = guide;
  const { r } = await read("Lakefront"), ask = { ...r.recommendation!, action: "ask_broker" as const, broker_email: { subject: "s", body: "b" } };
  assert.equal(r.recommendation!.action, "decline"); assert.deepEqual(allowedActions(r.checks), ["decline"]);
  const held = holdToRules(ask, r.checks, r.findings, r.facts); assert.deepEqual([held.action, held.reasons[0].sources, held.broker_email.body, held.questions.length], ["decline", ["G-05"], "", 0]);
  // An address nobody could match to a document is not enough for a decline.
  const loose = applyGuidelines({ ...r, facts: r.facts.map((f) => (f.key === "address" ? { ...f, verified: false } : f)), today: new Date() }), g05 = loose.find((c) => c.id === "G-05")!;
  assert.equal(g05.result, "unmatched"); assert.match(g05.detail, /could not be matched/); assert.deepEqual(allowedActions(loose), ["refer"]);
  // With nothing missing, asking the broker first is not open. A second broker or an undisclosed cancellation rules out a quote, and may be asked about.
  const k = (await read("Kessler")).r; assert.ok(k.checks.every((c) => c.result === "pass"));
  assert.deepEqual(allowedActions(k.checks), ["quote", "refer"]); assert.deepEqual(allowedActions(k.checks, k.findings), ["refer", "ask_broker"]);
  assert.equal(holdToRules(ask, k.checks, k.findings, k.facts).action, "ask_broker"); assert.equal(holdToRules(ask, k.checks, [], k.facts).action, "quote");
  assert.equal(holdToRules({ ...ask, action: "quote" }, k.checks, k.findings, k.facts).action, "refer");
  const { gapsOf } = await import("../src/lib/view"), open = gapsOf({ ...k, recommendation: { ...k.recommendation!, action: "ask_broker" } }); assert.equal(open.title, "Another broker already has this business"); assert.equal(gapsOf(k).title, "Nothing");
  // If code has to ask the broker, there is something to send.
  const d = (await read("Marrow")).r, sent = holdToRules({ ...ask, action: "quote", questions: [], broker_email: { subject: "", body: "" } }, d.checks, d.findings, d.facts);
  assert.equal(sent.action, "ask_broker"); assert.ok(sent.questions.length >= 2);
});
test("an answer that breaks a rule is sent back once", async () => {
  const { z } = await import("zod"), none = async () => {}; let n = 0;
  const r = await gem.runAgent({ system: "s", user: "u", output: z.object({ a: z.string() }), review: (d: { a: string }) => (d.a === "good" ? null : "That is not open.") }, async () => ({ status: "completed", output_text: JSON.stringify({ a: ++n === 1 ? "bad" : "good" }), steps: [] }) as any, none, none);
  assert.deepEqual([r.data.a, n], ["good", 2]);
});
test("a finding can rest on a line that no detail covers", async () => {
  const { verificationAgent } = await import("../src/lib/agents/verification"); const x = await id("Lakefront"), { r } = { r: (await subs.getRun(x))!.result }, docs = await subs.getDocs(x);
  const doc = docs.find((d) => d.lines.some((l) => /90 metres/.test(l.text)))!, line = doc.lines.find((l) => /90 metres/.test(l.text))!;
  fake.finding = { severity: "attention", title: "Close to the lake", detail: "The site is 90 metres from the shore.", sources: [`${doc.ref}:${line.n}`] };
  try { const v = await verificationAgent(r, "Westmere", docs), note = v.notes.find((q) => q.line === line.n && q.doc === doc.ref)!; assert.equal(note.quote, line.text); assert.ok(v.findings[0].sources.includes(note.id)); }
  finally { fake.finding = undefined; }
});
test("Delmar: ask, reply, settle, refer, decide, with a full record", async () => {
  const { id: x, r } = await read("Delmar");
  const { reviewQuestions, completeQuestions } = await import("../src/lib/agents/letter"); assert.equal(reviewQuestions(completeQuestions([], r, r.findings), r, r.findings), null);
  assert.equal(guide.totalInsuredValue(r.facts).total, 18_400_000);
  assert.deepEqual(guide.missingFacts(r.facts), [{ key: "year_built", location: 3 }]);
  assert.deepEqual(guide.conflictsIn(r.facts).map((c) => [c.key, c.location]), [["sprinklers", 3]]);
  await assert.rejects(subs.decide(x, rob, "refer", "Too early to decide this one.", 1), /assistant still needs/);
  await assert.rejects(subs.askBroker(x, sam, "Hello", "A long enough message to send."), /Your role/);
  await subs.askBroker(x, maya, "Two details", "Please confirm the year built and the sprinklers in Akron.");
  await subs.addSampleReply(x, maya);
  await assert.rejects(subs.passToUnderwriter(x, maya), /have changed/);
  await pipe.runPipeline(x, actor, true);
  let run = (await subs.getRun(x))!;
  assert.equal(guide.missingFacts(run.result.facts).length, 0);
  await subs.setFact(x, maya, "sprinklers", 3, "Partial", "The broker confirmed it in the reply");
  assert.match((await subs.getRecord(x)).events.at(-1)!.summary, /^Confirmed sprinklers for Akron: Partial$/, "the record names the building");
  run = (await subs.getRun(x))!;
  assert.equal(run.stale, true); assert.equal(guide.conflictsIn(run.result.facts).length, 0);
  assert.ok(result(run.result, "G-03").includes("refer"));
  await pipe.runPipeline(x, actor, false);
  await subs.passToUnderwriter(x, maya);
  run = (await subs.getRun(x))!;
  await assert.rejects(subs.decide(x, maya, "quote", "I would like to quote this one.", run.version), /cannot decide/);
  await assert.rejects(subs.decide(x, rob, "quote", "I would like to quote this one.", run.version), /Above your authority/);
  await assert.rejects(subs.decide(x, rob, "refer", "Akron is only partly protected.", run.version - 1), /New information/);
  await subs.decide(x, rob, "refer", "Akron is only partly protected until February.", run.version);
  await assert.rejects(subs.decide(x, rob, "decline", "Changed my mind about this.", run.version), /senior underwriter/);
  await subs.decide(x, helen, "quote", "Sprinkler work is ordered. Quote with completion as a condition.", run.version);
  await assert.rejects(subs.setFact(x, maya, "area_sqft", 1, "5", "after the fact"), /has been decided/);
  await assert.rejects(pipe.runPipeline(x, actor, true), /has been decided/);
  const rec = await subs.getRecord(x), last = JSON.parse(rec.events.at(-1)!.payload);
  assert.equal(rec.check.ok, true); assert.equal(last.differs, false, "deciding a referral does not go against it"); assert.equal(last.seen.documents.length, 7); assert.ok(last.seen.result.facts.length);
});
test("a rule cannot pass on a fact an agent found disputed, until a person settles it", async () => {
  const x = await id("Tolland"), docs = await subs.getDocs(x), before = (await read("Tolland")).r, roof = before.facts.find((f) => f.key === "roof_year")!;
  assert.ok(result(before, "G-04").every((c) => c === "pass")); assert.deepEqual(result(before, "G-12"), ["pass"]);
  const at = docs.flatMap((d) => d.lines.flatMap((l) => { const y = /\b(19|20)\d\d\b/.exec(l.text)?.[0]; return d.ref !== roof.doc && y && y !== roof.norm ? [{ doc: d.ref, line: l.n, quote: y, value: y, norm: y }] : []; }))[0];
  fake.finding = { severity: "attention", title: "The documents disagree about the roof year", detail: "Two years are given.", sources: [roof.id, `${at.doc}:${at.line}`] };
  fake.other = [{ key: "roof_year", location: roof.location, ...at }, { key: "roof_year", location: roof.location, ...at, quote: "made up", norm: "1901" }];
  let r: RunResult; try { r = (await read("Tolland")).r; } finally { fake.finding = fake.other = undefined; }
  assert.equal(r.facts.filter((f) => f.key === "roof_year" && f.location === roof.location).length, 2, "the made-up value is left out");
  assert.ok(result(r, "G-04").includes("conflict")); assert.deepEqual(result(r, "G-12"), ["conflict"]); assert.ok(!guide.allowedActions(r.checks, r.findings).includes("quote"));
  assert.match((await subs.getRecord(x)).events.findLast((e) => e.type === "rules_applied")!.summary, /Verification found 1 more value/);
  const settled = guide.applyGuidelines({ ...r, today: new Date(), facts: [...r.facts, { ...roof, id: "P1", enteredBy: { name: "Maya", at: "", reason: "Broker confirmed" } }] });
  assert.ok(settled.filter((c) => c.id === "G-04" || c.id === "G-12").every((c) => c.result === "pass"));
  await read("Tolland");
});
test("code reads the other sprinkler level from the line a finding cites", async () => {
  const { sprinklersIn, addOther } = await import("../src/lib/agents/verification"), docs = [{ ref: "D2", filename: "s.csv", sha256: "", lines: [{ n: 3, text: "2,Covington,Full" }] }, { ref: "D1", filename: "a.pdf", sha256: "", lines: [{ n: 9, text: "The Covington building is partially sprinklered." }] }];
  const base = { doc: "D2", line: 3, verified: true }, facts = [{ ...base, id: "F1", key: "address" as const, location: 2, value: "12 Mill Road, Covington, KY", norm: "", quote: "Covington" }, { ...base, id: "F2", key: "sprinklers" as const, location: 2, value: "Full", norm: "full", quote: "Full" }];
  const at = (title: string, detail: string, sources: string[], notes: any[] = []) => sprinklersIn([{ title, detail, sources }], { facts, notes }, docs), found = (x: any[]) => guide.conflictsIn(addOther(facts, x, docs)).map((c) => c.facts.map((f) => f.norm));
  assert.deepEqual(found(at("Sprinklers at Covington", "The schedule and the application contradict each other.", ["F2", "D1:9"])), [["full", "partial"]]);
  assert.deepEqual(found(at("Rack storage", "All good.", ["D1:9"])), [["full", "partial"]], "the words of the finding do not matter"); assert.deepEqual(at("Full", "Sprinklers are full.", ["F2"]), []);
  assert.deepEqual(found(at("Other", "Nothing.", [], [{ id: "N1", doc: "D1", line: 9, text: "", quote: "", verified: true }])), [["full", "partial"]], "a note counts too");
});
test("Alder Creek: a gap in the sprinklers is found from the application, whatever the finding says", async () => {
  const { sprinklersIn, addOther } = await import("../src/lib/agents/verification"), { readLines, levelIn } = await import("../src/lib/documents"), { needed } = await import("../src/lib/agents/letter"), fs = await import("node:fs"), dir = "samples/to-add/alder-creek-brewing/";
  const docs = await Promise.all(["2_application.pdf", "3_schedule_of_values.xlsx"].map(async (filename, i) => ({ ref: `D${i + 1}`, filename, sha256: "", lines: await readLines(filename, fs.readFileSync(dir + filename)) }))), row = docs[1].lines.find((l) => /Russell/.test(l.text))!.n;
  const base = { doc: "D2", line: row, location: 2, verified: true }, facts = [{ ...base, id: "F1", key: "address" as const, value: "415 Russell Street, Covington, KY 41011", norm: "", quote: "415 Russell Street" }, { ...base, id: "F2", key: "sprinklers" as const, value: "Full", norm: "full", quote: "Full" }];
  const lines = docs[0].lines.filter((l) => /rack storage area|Sprinklers cover/.test(l.text)); assert.ok(lines.length);
  for (const l of lines) { const all = addOther(facts, sprinklersIn([{ title: "Incomplete protection", detail: "The Covington rack storage area lacks sprinklers, so protection is partial.", sources: [`D1:${l.n}`] }], { facts, notes: [] }, docs), docs);
    assert.deepEqual(guide.conflictsIn(all).map((c) => c.facts.map((f) => f.norm)), [["full", "partial"]], l.text); assert.match(needed({ facts: all, checks: [] }).map((n) => n.question).join(), /differ on the sprinkler protection.+Full.+Partial/i); }
  for (const [t, l] of [["The warehouse has no racks and is fully sprinklered.", "full"], ["No sprinklers in the paper store.", "partial"], ["The building is unsprinklered.", "none"], ["It will be fully sprinklered in May.", undefined], ["Not yet fully sprinklered.", "partial"]] as const) assert.equal(levelIn(t), l, t);
});
test("a value cannot be stored as something its own quote does not say", async () => {
  const { addOther } = await import("../src/lib/agents/verification"), { verifyFact } = await import("../src/lib/documents"), docs = [{ ref: "D3", filename: "schedule_of_values.xlsx", sha256: "", lines: [{ n: 4, text: "2,Covington,Full" }, { n: 5, text: "Covington is partial" }] }];
  const f = { key: "sprinklers" as const, location: 2, doc: "D3", line: 4, quote: "Full", value: "Full", norm: "full" }, facts = [{ ...f, id: "F1", verified: true }];
  assert.equal(addOther(facts, [{ ...f, norm: "partial" }], docs).length, 1, "Full stays Full"); assert.equal(addOther(facts, [{ ...f, quote: "Covington", value: "Partial", norm: "partial" }], docs).length, 1, "the words have to say it");
  assert.equal(verifyFact(docs, { ...f, norm: "partial" }).problem, "The value does not match the quoted words.");
  const both = addOther(facts, [{ ...f, line: 5, quote: "partial", value: "partial", norm: "partial" }], docs); assert.deepEqual(both.map((x) => x.value), ["Full", "Partial"]);
  const rule = (x: any[]) => guide.applyGuidelines({ facts: x, losses: [], premiums: [], today: new Date() }).find((c) => c.id === "G-12")!;
  assert.equal(rule(both).result, "conflict"); const settled = rule([...both, { ...f, id: "P1", doc: "", line: 0, quote: "", value: "Partial", norm: "partial", verified: true, enteredBy: { name: "Maya Ellison", at: "", reason: "The letter is newer" } }]);
  assert.equal(settled.result, "pass"); assert.match(settled.detail, /^The documents disagreed about sprinklers\. Maya Ellison settled it as Partial\./);
});
test("agents write in codes, and the record shows names", async () => {
  const { inWords } = await import("../src/lib/words"), docs = [["D0", "Broker's email"], ["D2", "schedule_of_values.xlsx"], ["D5", "covington_building_letter.pdf"], ["D6", "Broker's reply"]].map(([ref, filename]) => ({ ref, filename }));
  const facts = [{ id: "F1", key: "address" as const, location: 2, value: "4 Mill Road, Covington, KY", norm: "", doc: "D2", line: 4, quote: "", verified: true }], say = (t: string) => inWords(t, docs, "Nadia", facts);
  assert.equal(say("Location 2 is Full (D2) but Partial in document D5, line 3."), "Covington is Full (the building list) but Partial in the Covington building letter, line 3.");
  assert.equal(say("Referral per rule G-03. D6 confirms it (F12, F14)."), "Referral per our sprinkler protection rule. Nadia’s reply confirms it."); assert.equal(say("Policy P-20417 was cancelled in 2023."), "Policy P-20417 was cancelled in 2023.");
  const rows = (await import("../src/lib/view")).guideRows({ facts, checks: [{ id: "G-12", title: "Conflicting information", result: "conflict", detail: "Sprinklers at location 2: D2 says Full, D5 says Partial.", sources: [] }] } as any, (r) => r === "D2" ? "the building list" : "the letter");
  assert.equal(rows[0].text, "Sprinklers at Covington: the building list says Full, the letter says Partial.");
});
test("the letter to the broker is set out by code", async () => {
  const { letter } = await import("../src/lib/agents/letter"), q = (question: string, blocks_decision = true) => ({ question, why: "", blocks_decision }), rec = (action: string, ...questions: any[]) => ({ action, questions }) as any;
  assert.deepEqual(letter(rec("ask_broker", q("When was the roof replaced?")), "Delmar Print Works", "Nadia Osei"), { subject: "Delmar Print Works: one question", body: "Hi Nadia,\n\nThank you for sending us Delmar Print Works. Before we can take it further, could you help with this?\n\nWhen was the roof replaced?\n\nYou can reply to this email.\n\nThank you,\nTarnfield Underwriting" });
  assert.match(letter(rec("ask_broker", q("Useful?", false), q("Nadia’s reply says Full. Is it?")), "Delmar", "Nadia Osei").body, /\n\n1\. Your reply says Full\. Is it\?\n2\. Useful\?\n\n/);
  assert.deepEqual([letter(rec("decline", q("x")), "D", "N").body, letter(rec("quote"), "D", "N").body], ["", ""]);
});
test("one letter asks for everything, and never accuses", async () => {
  const { reviewQuestions, completeQuestions, tooPointed } = await import("../src/lib/agents/letter"), { r } = await read("Ridgeway"), q = (question: string) => ({ question, why: "", blocks_decision: true });
  const short = r.checks.map((c) => (c.id === "G-07" ? { ...c, result: "missing" as const, detail: "Loss run covers 2 of 5 years." } : c)), state = { facts: r.facts, checks: short }, found = [{ id: "V1", severity: "serious" as const, title: "Cancelled before", detail: "", sources: ["P-20417", "G-14"] }];
  const sharp = "Why did the application state there were no prior cancellations when one was cancelled in 2023?", wrong = reviewQuestions([q(sharp)], state, found)!;
  assert.match(wrong, /loss run/); assert.match(wrong, /accusation/);
  const fixed = completeQuestions([q(sharp)], state, found).map((x) => x.question); assert.ok(fixed.some((x) => /loss run/.test(x)) && fixed.some((x) => /tell us about any policy/.test(x))); assert.ok(!fixed.some((x) => tooPointed(x, found)));
  assert.equal(reviewQuestions(fixed.map(q), state, found), null, "what code writes passes its own check");
  assert.equal(tooPointed("Please explain the non-payment cancellation of the Ridgeway Food Processing policy in 2023.", found), true); assert.equal(tooPointed("Are you aware of a letter on file from another agency?"), true);
  assert.equal(tooPointed("Could you tell us about any cancellation in the last five years?", found), false); assert.equal(tooPointed("Why was the building vacant in 2023?"), false);
  // Every gap in the other samples is covered too, and several gaps in one building make one question.
  const m = (await read("Marrow")).r, all = completeQuestions([], m, m.findings); assert.equal(reviewQuestions(all, m, m.findings), null); assert.ok(all.some((x) => /construction type, .+ for 1190 Alder/.test(x.question)), all.map((x) => x.question).join("|"));
});
test("a late agent answers with what it has", async () => {
  const { z } = await import("zod"), none = async () => {}, now = Date.now; let clock = now(), n = 0; gem.rested();
  try { Date.now = () => clock; const r = await gem.runAgent({ system: "s", user: "u", output: z.object({ a: z.string() }), review: () => "Better, please." }, async () => { n++; clock += 50_000; return { status: "completed", output_text: '{"a":"x"}', steps: [] } as any; }, none, none); assert.deepEqual([r.data.a, n], ["x", 1]); } finally { Date.now = now; }
});
test("a decision is sent to the policy system once, exactly as shown", async () => {
  const x = await id("Delmar"), s = await subs.getSubmission(x), run = (await subs.getRun(x))!, d = (await subs.getRecord(x)).events.findLast((e) => e.type === "decided")!;
  await assert.rejects(subs.sendToPolicySystem(x, sam), /Your role/);
  await subs.sendToPolicySystem(x, maya);
  const [row] = await db.q<{ fields: Record<string, string> }>("select fields from policy_entries where submission_id = $1", [x]);
  assert.deepEqual(row.fields, subs.policyMessage(s, { decision: "quote", reason: JSON.parse(d.payload).reason, by: d.actor, at: d.at }, run.result));
  assert.match(row.fields.Sprinklers, /Partial$/); assert.equal(row.fields["Insured value"], "$18,400,000");
  await assert.rejects(subs.sendToPolicySystem(x, maya), /already been sent/);
  await assert.rejects(subs.sendToPolicySystem(await id("Harlan"), maya), /no details behind it/);
  await subs.markRead(x, sam); assert.equal((await subs.listSubmissions()).find((r) => r.id === x)!.read_by_compliance, true);
});
test("a corrected claim keeps its old amount, reruns the rules and survives a new read", async () => {
  const { id: x, r } = await read("Benning"), loss = r.losses.reduce((a, b) => (b.incurred > a.incurred ? b : a));
  await assert.rejects(subs.setAmount(x, maya, loss.id, "abc", "Broker said so"), /amount in dollars/);
  await subs.setAmount(x, maya, loss.id, "$1", "The insurer closed it without payment");
  let run = (await subs.getRun(x))!, now = run.result.losses.find((l) => l.id === loss.id)!;
  assert.deepEqual([now.incurred, now.enteredBy!.previous, run.stale], [1, String(loss.incurred), true]);
  assert.notDeepEqual(run.result.checks.find((c) => c.id === "G-06")!.detail, r.checks.find((c) => c.id === "G-06")!.detail);
  await pipe.runPipeline(x, actor, true); run = (await subs.getRun(x))!; now = run.result.losses.find((l) => l.line === loss.line && l.doc === loss.doc)!;
  assert.equal(now.incurred, 1);
});
test("a failed read carries on from the agent that failed", async () => {
  const x = await id("Lakefront"), risk = await import("../src/lib/agents/risk");
  await db.q("update runs set status = 'failed', stage = 'risk', stale = false where submission_id = $1", [x]);
  const before = (await subs.getRun(x))!.result, calls = (await subs.getRecord(x)).events.filter((e) => e.type === "agent_finished").length;
  await pipe.runPipeline(x, actor, false);
  assert.ok(risk); assert.equal((await subs.getRecord(x)).events.filter((e) => e.type === "agent_finished").length, calls + 2, "only risk and triage ran again");
  assert.deepEqual((await subs.getRun(x))!.result.facts, before.facts);
});
test("the record cannot be changed, and tampering shows", async () => {
  const x = await id("Delmar");
  await assert.rejects(db.q("update events set summary = 'x' where submission_id = $1", [x]), /not changed/);
  await assert.rejects(db.q("delete from events where submission_id = $1", [x]), /not changed/);
  const { verifyChain } = await import("../src/lib/record"), { events } = await subs.getRecord(x);
  assert.equal(verifyChain(events.map((e, i) => (i === 3 ? { ...e, summary: "x" } : e)), events.length).brokenAt, 4);
  assert.equal(verifyChain(events.slice(0, -1), events.length).ok, false);
});
test("two reads of one file cannot run together", async () => {
  const x = await id("Marrow"), both = await Promise.allSettled([pipe.runPipeline(x, actor, true), pipe.runPipeline(x, actor, true)]);
  assert.equal(both.filter((b) => b.status === "rejected").length, 1);
});
test("scans and damaged files are refused with a useful message", async () => {
  const n = { insured: "A", subject: "A", broker: "B", contact: "C", email: "", body: "Hi" };
  await assert.rejects(subs.createSubmission(n, [{ filename: "a.pdf", bytes: Buffer.from("not a pdf") }], actor), /could not be opened/);
  await assert.rejects(subs.createSubmission(n, [{ filename: "a.exe", bytes: Buffer.from("x") }], actor), /not supported/);
});
test("a detail entered by hand can be undone until the file is passed on", async () => {
  const x = await id("Kessler"); await pipe.runPipeline(x, actor, true);
  const before = guide.bestFact((await subs.getRun(x))!.result.facts, "roof_year", 1)!.value;
  await subs.setFact(x, maya, "roof_year", 1, "1961", "Typed in by mistake");
  await subs.undoFact(x, maya, "roof_year", 1);
  const run = (await subs.getRun(x))!, { events, check } = await subs.getRecord(x);
  assert.equal(guide.bestFact(run.result.facts, "roof_year", 1)!.value, before); assert.equal(run.stale, true);
  assert.deepEqual(events.slice(-2).map((e) => e.type), ["detail_changed", "detail_undone"]); assert.equal(check.ok, true);
  await assert.rejects(subs.undoFact(x, maya, "roof_year", 1), /nothing to undo/);
  await pipe.runPipeline(x, actor, false); await subs.setFact(x, maya, "roof_year", 1, "2015", "Broker said so by phone"); await pipe.runPipeline(x, actor, false);
  await subs.passToUnderwriter(x, maya);
  await assert.rejects(subs.undoFact(x, maya, "roof_year", 1), /passed on/);
});
test("one unreadable attachment is kept and blocks a quote until a new copy arrives", async () => {
  const fs = await import("node:fs"), dir = "samples/tolland-furniture/", m = subs.sampleMeta("tolland-furniture");
  const files = m.files.map((f) => ({ filename: f, bytes: fs.readFileSync(dir + f) }));
  const x = await subs.createSubmission({ ...m, insured: "Tolland Two", broker: "Other" }, [...files, { filename: "scan.pdf", bytes: Buffer.from("not a pdf") }], actor);
  await pipe.runPipeline(x, actor, true);
  let r = (await subs.getRun(x))!.result;
  assert.deepEqual(r.unreadable, ["scan.pdf"]); assert.ok(result(r, "G-01").includes("missing")); assert.ok(!guide.allowedActions(r.checks).includes("quote"));
  await subs.addReply(x, maya, "Here is a clean copy.", [{ filename: "scan.txt", bytes: Buffer.from("A clean copy") }]);
  await pipe.runPipeline(x, actor, true); r = (await subs.getRun(x))!.result;
  assert.deepEqual(r.unreadable, []); assert.deepEqual(result(r, "G-01"), ["pass"]);
});
test("an underwriter cannot quote business two brokers sent", async () => {
  const fs = await import("node:fs"), m = subs.sampleMeta("tolland-furniture"), files = m.files.map((f) => ({ filename: f, bytes: fs.readFileSync("samples/tolland-furniture/" + f) }));
  const x = await subs.createSubmission({ ...m, insured: "TOLLAND FURNITURE, INC.", broker: "Halden Brokerage" }, files, actor), first = await id("Tolland Furniture");
  const all = await subs.listSubmissions(), s = all.find((r) => r.id === x)!;
  assert.deepEqual(subs.twinsOf(s, all).map((r) => r.id), [first]);
  await pipe.runPipeline(x, actor, true); await subs.passToUnderwriter(x, maya);
  await assert.rejects(subs.decide(x, rob, "quote", "Clean file and inside appetite.", 1), /Another broker/);
  await subs.decide(x, rob, "decline", "The first broker holds the letter.", 1);
  await assert.rejects(subs.reopen(x, maya, "I would like this one back."), /Only the person who decided/);
  await subs.reopen(x, rob, "Halden sent a broker of record letter.");
  assert.equal((await subs.getSubmission(x)).status, "underwriter");
  assert.deepEqual((await subs.getRecord(x)).events.slice(-2).map((e) => e.type), ["decided", "reopened"]);
});
test("starting over sets out a new desk and keeps the old records", async () => {
  const old = await id("Delmar"), n = (await subs.getRecord(old)).events.length;
  await subs.startOver();
  const all = await subs.listSubmissions();
  assert.equal(all.length, 13); assert.ok(!all.some((s) => s.id === old)); assert.equal((await subs.getRecord(old)).events.length, n);
  const tolland = all.find((s) => s.insured === "Tolland Furniture")!; // read before, from the same documents
  assert.equal(tolland.status, "underwriter"); assert.ok((await subs.getRecord(tolland.id)).events.some((e) => e.type === "read_carried_over"));
  await assert.rejects(subs.startOver(), /a moment ago/);
});
test("a contradiction stays when the next read leaves one side out", async () => {
  // As it happened with a real run: the schedule said Full, a letter then said Partial, and the second read reported only the letter.
  const { id: x, r } = await read("Delmar"), sides = (y: RunResult) => y.facts.filter((f) => f.key === "sprinklers" && f.location === 3), first = sides(r); assert.ok(first.length > 1);
  fake.drop = (f) => f.key === "sprinklers" && f.location === 3 && f.doc === first[0].doc;
  let again: RunResult; try { again = (await read("Delmar")).r; } finally { fake.drop = undefined; }
  assert.deepEqual(sides(again).map((f) => f.norm).sort(), first.map((f) => f.norm).sort()); assert.ok(result(again, "G-12").includes("conflict"));
  assert.equal(new Set(again.facts.map((f) => f.id)).size, again.facts.length); assert.match((await subs.getRecord(x)).events.findLast((e) => e.type === "agent_finished" && e.actor.startsWith("Intake"))!.summary, /kept, because the documents still say so/);
  const { keepEarlier } = await import("../src/lib/agents/keep"), docs = await subs.getDocs(x), f = first[0];
  assert.equal(keepEarlier([{ ...f, norm: "none" }], [f], docs).length, 1, "the same document read again gives the newer answer");
  assert.equal(keepEarlier([], [{ ...f, quote: "not in there at all" }], docs).length, 0, "a value that is not in the document does not come back");
  assert.equal(keepEarlier([], [{ ...f, enteredBy: { name: "Maya", at: "", reason: "" } }], docs).length, 0, "what a person entered is kept elsewhere");
});
test("working days leave out weekends, both ways", async () => {
  const { workingDays, workingDaysBefore } = await import("../src/lib/priority"), monday = new Date("2027-01-04T15:00:00Z");
  for (const d of [0.2, 1.1, 2.6, 7.3]) assert.ok(Math.abs(workingDays(workingDaysBefore(monday, d), monday) - d) < 1e-6);
  assert.equal(workingDaysBefore(monday, 1).toISOString().slice(0, 10), "2027-01-01");
});
test("what went wrong is said in words a person can act on", () => {
  assert.match(gem.explain(Object.assign(new Error("quota"), { status: 429 })), /limit/); assert.match(gem.explain(Object.assign(new Error("API key not valid"), { status: 400 })), /key/); assert.match(gem.explain(Object.assign(new Error("x"), { status: 503 })), /overloaded/);
});
test("the Gemini client retries, repairs a bad answer once, and gives up cleanly", async () => {
  const { z } = await import("zod"), call = { system: "s", user: "u", output: z.object({ ok: z.boolean() }) }, none = async () => {};
  const ok = (t: string) => ({ status: "completed", output_text: t, steps: [{ type: "model_output", content: [{ type: "text", text: t }] }] }) as any;
  let n = 0;
  const r = await gem.runAgent(call, async () => { n++; if (n === 1) throw Object.assign(new Error("busy"), { status: 429 }); return n === 2 ? ok("{}") : ok('{"ok":true}'); }, none, none);
  assert.deepEqual([r.data, n], [{ ok: true }, 3]);
  n = 0; await assert.rejects(gem.runAgent(call, async () => { n++; throw Object.assign(new Error("bad key"), { status: 400 }); }, none, none)); assert.equal(n, 1);
  n = 0; await assert.rejects(gem.runAgent(call, async () => { n++; throw Object.assign(new Error("down"), { status: 503 }); }, none, none), /down/); assert.equal(n, 9, "two tries on each of three models, then one more round");
});
test("when Google retires the usual model, the next one takes over", async () => {
  const { z } = await import("zod"), none = async () => {};
  gem.rested(); const asked: string[] = [];
  const r = await gem.runAgent({ system: "s", user: "u", output: z.object({ ok: z.boolean() }) }, async (x) => { asked.push(x.model as string); if (x.model === gem.MODEL) throw Object.assign(new Error("no longer available"), { status: 404 }); return { status: "completed", output_text: '{"ok":true}', steps: [], model: x.model } as any; }, none, none);
  assert.equal(r.data.ok, true); assert.equal(asked.length, 2); assert.notEqual(asked[1], gem.MODEL); gem.rested();
});
test("an overloaded model hands over to the next free one, and is then left alone", async () => {
  const { z } = await import("zod"), call = { system: "s", user: "u", output: z.object({ ok: z.boolean() }) }, none = async () => {}, asked: string[] = [];
  gem.rested();
  const send = async (r: any) => { asked.push(r.model); if (r.model === gem.MODEL) throw Object.assign(new Error("high demand"), { status: 503 }); return { status: "completed", output_text: '{"ok":true}', steps: [], model: r.model } as any; };
  const r = await gem.runAgent(call, send, none, none);
  assert.deepEqual([asked, r.model, r.apiCalls], [[gem.MODEL, gem.MODEL, "gemini-3.1-flash-lite"], "gemini-3.1-flash-lite", 3]);
  await gem.runAgent(call, send, none, none); assert.equal(asked.length, 4, "the busy model is not asked again straight away");
  gem.rested();
});
test("an agent that keeps searching is made to answer", async () => {
  const { z } = await import("zod"), none = async () => {}, tools = [gem.defineTool("look", "", z.object({}), () => "x")], base = { system: "s", user: "u", output: z.object({ ok: z.boolean() }), tools, maxLookups: 2 };
  const search = { status: "requires_action", steps: [{ type: "function_call", id: "1", name: "look", arguments: {} }] } as any; let n = 0;
  const r = await gem.runAgent(base, async (q: any) => { n++; return q.tools ? search : { status: "completed", output_text: '{"ok":true}', steps: [] } as any; }, none, none);
  assert.deepEqual([r.data, n, r.toolCalls], [{ ok: true }, 3, 2]);
  await assert.rejects(gem.runAgent(base, async () => search, none, none), (e) => /kept searching/.test(gem.explain(e)) && /is kept/.test(gem.explain(e)));
  gem.rested();
});
test("the usual lookups are done by code, for every building", async () => {
  const { id: x, r } = await read("Benning"), last = (await subs.getRecord(x)).events.filter((e) => e.type === "looked_up").map((e) => JSON.parse(e.payload)).filter((e, _, a) => e.version === a.at(-1).version);
  assert.equal(last.filter((e) => e.tool === "lookup_hazard").length, 3); assert.equal(last.filter((e) => e.tool === "search_policy_system").length >= 3, true);
  assert.equal(r.stages.find((s) => s.name === "verification")!.apiCalls, 1);
});
test("facts about the whole business are kept once, and findings cite every side", async () => {
  const { checkIntake } = await import("../src/lib/agents/intake"), { fullSources } = await import("../src/lib/agents/verification");
  const docs = [{ ref: "D1", filename: "a.csv", sha256: "", lines: [1, 2, 3].map((n) => ({ n, text: "Printing" })) }, { ref: "D2", filename: "b.pdf", sha256: "", lines: [{ n: 1, text: "printing." }] }];
  const occ = (doc: string, line: number) => ({ key: "occupancy" as const, location: line, value: "Printing", norm: "Printing", doc, line, quote: "Printing" });
  assert.equal(checkIntake({ facts: [occ("D1", 1), occ("D1", 2), occ("D1", 3), occ("D2", 1)], losses: [], premiums: [], notes: [] }, docs).facts.length, 1);
  const { r } = await read("Delmar"), sides = r.facts.filter((f) => f.key === "sprinklers" && f.location === 3).map((f) => f.id);
  assert.ok(sides.length > 1);
  const s = fullSources({ title: "Sprinklers at Akron", detail: "The documents disagree." }, [sides[0]], r).sources; assert.ok(sides.every((x) => s.includes(x)));
  const gap = fullSources({ title: "Year built is missing", detail: "Not given for one location." }, [], { ...r, facts: r.facts.filter((f) => !(f.key === "year_built" && f.location === 3)) });
  assert.deepEqual(gap.sources, ["G-01", r.facts.find((f) => f.key === "address" && f.location === 3)!.id]);
  assert.equal(fullSources({ title: "Something else", detail: "" }, [], r).unsupported, true);
});
test("a second broker and an undisclosed cancellation bring in the guide, whatever the agent cites", async () => {
  const { verificationAgent } = await import("../src/lib/agents/verification"), run = async (name: string, broker: string, finding: unknown) => { const x = await id(name), r = (await read(name)).r; fake.finding = finding; try { return { r, v: await verificationAgent(r, broker, await subs.getDocs(x)) }; } finally { fake.finding = undefined; } };
  const k = await run("Kessler", "Orchard Risk", { severity: "info", title: "Already open", detail: "The same address is open.", sources: ["S-7741"] });
  assert.ok(k.v.findings[0].sources.includes("G-13")); assert.deepEqual(guide.allowedActions(k.r.checks, k.v.findings), ["refer", "ask_broker"]);
  const t = await run("Tolland", "Pike and Lowe", { severity: "attention", title: "Quoted before", detail: "We quoted this in 2024.", sources: ["S-6120"] });
  assert.deepEqual(t.v.findings[0].sources, ["S-6120"], "a closed submission from the same broker is no conflict"); assert.deepEqual(guide.allowedActions(t.r.checks, t.v.findings), ["quote", "refer"]);
  const d = await run("Ridgeway", "Carrow Partners", { severity: "serious", title: "Cancelled before", detail: "", sources: ["P-20417"] }); assert.ok(d.v.findings[0].sources.includes("G-14"));
  const fire = await run("Tolland", "Pike and Lowe", { severity: "attention", title: "Dust collector fire", detail: "A $27,600 fire on 2023-02-08 was not mentioned.", sources: [] }); assert.deepEqual(fire.v.findings[0].sources, [fire.r.losses.find((l) => l.incurred === 27600)!.id]);
});
test("a blank that was filled in is not a contradiction", async () => {
  const { noConflict } = await import("../src/lib/agents/verification"), { r } = await read("Delmar"), f = (title: string) => ({ title });
  assert.equal(noConflict(f("Conflicting year built information"), [], r), true); assert.equal(noConflict(f("Conflicting sprinklers at Akron"), [], r), false);
  assert.equal(noConflict(f("Our records contradict the year built"), ["P-1"], r), false); assert.equal(noConflict(f("Year built is missing"), [], r), false);
});
test("a slow model is left at once, and an agent does not go on for ever", async () => {
  const { z } = await import("zod"), none = async () => {}, call = { system: "s", user: "u", output: z.object({ ok: z.boolean() }) }, asked: string[] = []; gem.rested();
  const slow = Object.assign(new Error("Request timed out"), { name: "APIConnectionTimeoutError" });
  const r = await gem.runAgent(call, async (q: any, ms) => { asked.push(q.model); assert.equal(ms, asked.length < 3 ? 20_000 : 35_000, "the last model left gets longer"); if (asked.length < 3) throw slow; return { status: "completed", output_text: '{"ok":true}', steps: [], model: q.model } as any; }, none, none);
  assert.deepEqual([asked.length, new Set(asked).size, r.data.ok], [3, 3, true]);
  gem.rested(); const now = Date.now; let clock = now(), n = 0;
  try { Date.now = () => clock; await assert.rejects(gem.runAgent(call, async () => { n++; clock += 50_000; throw slow; }, none, none), /timed out/); } finally { Date.now = now; gem.rested(); }
  assert.equal(n, 2);
});
test("a document is named once, and a contradiction is put to the broker with both answers", async () => {
  const { inWords } = await import("../src/lib/words"), { completeQuestions } = await import("../src/lib/agents/letter"), docs = [{ ref: "D1", filename: "2_application.pdf" }, { ref: "D2", filename: "3_schedule_of_values.xlsx" }, { ref: "D3", filename: "covering_note.pdf" }];
  const say = (t: string) => inWords(t, docs, "Priya", []);
  assert.equal(say("The Schedule of Values (D2) shows partial, and the application (D1, line 7) says full."), "The Schedule of Values shows partial, and the application says full.");
  assert.equal(say("The covering note in D3 says it is full."), "The covering note says it is full."); assert.equal(say("It is on the application (the application)."), "It is on the application."); assert.equal(say("Shown as partial (D2)."), "Shown as partial (the building list).");
  const at = (id: string, doc: string, value: string, norm: string) => ({ id, doc, value, norm, key: "sprinklers", location: 1, line: 3, quote: value, verified: true }) as any, state = { facts: [at("F1", "D2", "The rack storage area at the rear does not have them yet", "partial"), at("F2", "D3", "Full", "full")], checks: [] };
  const [q] = completeQuestions([{ question: "Could you confirm the sprinkler protection?", why: "", blocks_decision: true }], state, []);
  assert.match(q.question, /\. D2 says partial and D3 says full\. Which is right\?$/);
  const good = { question: "The list says partial sprinklers and the note says full. Which is it?", why: "", blocks_decision: true }; assert.deepEqual(completeQuestions([good], state, [])[0], good);
});
