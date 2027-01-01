/** Alder Creek, the file a visitor adds. The saved reads are the real ones in the repository, and Gemini is never asked. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { before, test } from "node:test";
import { USERS } from "../src/lib/domain";

process.env.PGLITE_DIR = "memory"; process.env.GEMINI_API_KEY = "test"; process.env.GEMINI_RPD = "0";
const [maya] = USERS, actor = { name: "Maya Ellison", role: "assistant" }, dir = "samples/to-add/alder-creek-brewing/", eml = fs.readFileSync(`${dir}1_broker_email.eml`, "utf8").replace(/\r/g, ""), body = eml.slice(eml.indexOf("\n\n") + 2).trim().replace(/\n/g, "\r\n"); // as a form sends it
const files = ["2_application.pdf", "3_schedule_of_values.xlsx", "4_loss_run.csv"].map((filename) => ({ filename, bytes: fs.readFileSync(dir + filename) }));
let subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), guide: typeof import("../src/lib/guidelines");
before(async () => { subs = await import("../src/lib/submissions"); pipe = await import("../src/lib/agents/orchestrator"); guide = await import("../src/lib/guidelines"); });
const add = async () => {
  const id = await subs.createSubmission({ insured: "", subject: "New submission: Alder Creek Brewing", broker: "Carrow Partners", contact: "Nadia Osei", email: "nadia.osei@carrowpartners.example", body }, files, actor);
  await pipe.applySaved(id, actor); return id;
};
const asked = async () => { const id = await add(); await subs.askBroker(id, maya, "Two questions", "Could you tell us about the roof and the sprinklers?"); return id; };

test("Try a sample adds the same files as dropping them in, once, and falls back to the saved read", async () => {
  const x = await subs.addTrySample(maya), saved = await pipe.savedFor(x.id); assert.equal(x.there, false); assert.ok(saved, "the fingerprints are those of the saved read");
  assert.deepEqual((await subs.getDocs(x.id)).map((d) => d.filename), ["Broker's email", "2_application.pdf", "3_schedule_of_values.xlsx", "4_loss_run.csv"]);
  await pipe.applySaved(x.id, actor); assert.ok((await subs.getRun(x.id))!.result.saved, "a saved read is labelled"); await assert.rejects(subs.addTrySample(USERS[4]), /Your role/);
  const again = await subs.addTrySample(maya); assert.equal(again.there, true);
});
test("the first saved read is used, and its letter ties each answer about the sprinklers to a document", async () => {
  const rec = (await subs.getRun(await add()))!.result.recommendation!;
  assert.equal(rec.action, "ask_broker"); assert.equal(rec.questions.length, 2); assert.match(rec.broker_email.body, /The building list says full and the application says partial\. Which is right\?/); assert.match(rec.broker_email.body, /roof/);
});
test("after the reply the claims are matched, nothing is asked again, and settling the answer leads to a referral", async () => {
  const id = await asked(); await subs.useSampleReply(id, maya); await pipe.applySaved(id, actor);
  const r = (await subs.getRun(id))!.result, g12 = r.checks.find((c) => c.id === "G-12")!;
  assert.deepEqual(r.replied, ["D4", "D5"]); assert.ok([...r.losses, ...r.premiums].every((x) => x.verified), "the amounts stand on the lines the agent quoted from"); assert.equal(r.checks.find((c) => c.id === "G-06")!.result, "pass");
  assert.equal(g12.result, "conflict"); assert.equal(g12.answered, true); assert.match(g12.detail, /The reply says Partial\. A person still has to settle it/);
  assert.deepEqual([r.recommendation!.action, r.recommendation!.questions, r.recommendation!.broker_email.body], ["refer", [], ""]); assert.match(r.recommendation!.headline, /sprinkler protection/);
  await subs.setFact(id, maya, "sprinklers", 2, "Partial", "The client's letter says so"); await pipe.goOn(id, actor);
  const now = (await subs.getRun(id))!.result; assert.deepEqual([now.recommendation!.action, now.recommendation!.broker_email.body], ["refer", ""]); await subs.passToUnderwriter(id, maya);
});
test("a reply in someone's own words is kept, and the sample reply can take its place", async () => {
  const id = await asked(); await subs.addReply(id, maya, "The roof is from 2014 and only part of the building has sprinklers.", []);
  assert.equal(await pipe.savedFor(id), undefined); assert.deepEqual(subs.unreadReply(await subs.getDocs(id), (await subs.getRun(id))!.result.read), ["D4"]);
  await subs.useSampleReply(id, maya);
  assert.deepEqual((await subs.getDocs(id)).map((d) => d.ref), ["D0", "D1", "D2", "D3", "D4", "D5"]); assert.match((await subs.getAside(id))[0].lines[0].text, /only part of the building/);
  await pipe.applySaved(id, actor); const rec = await subs.getRecord(id); assert.equal(rec.check.ok, true); assert.ok(rec.events.some((e) => e.type === "reply_set_aside"));
  await assert.rejects(subs.useSampleReply(id, maya), /has been read/); await assert.rejects(subs.useSampleReply(id, USERS[4]), /Your role/);
});
test("a value that matches no document cannot decide a rule", async () => {
  const r = (await subs.getRun(await add()))!.result, area = r.facts.find((f) => f.key === "area_sqft" && f.location === 2)!, off = { ...area, value: "38,200", norm: "38200", verified: false };
  const rules = (facts: typeof r.facts, more = {}) => guide.applyGuidelines({ ...r, ...more, facts, today: new Date() }), of = (cs: ReturnType<typeof rules>, x: string) => cs.filter((c) => c.id === x).map((c) => c.detail).join(" ");
  const beside = rules([...r.facts, { ...off, id: "F90", doc: "D1" }]); assert.match(of(beside, "G-03"), /38,000/); assert.ok(!/Area/.test(of(beside, "G-12")));
  const alone = rules(r.facts.map((f) => (f.key === "area_sqft" && f.location === 2 ? off : f))); assert.ok(!/38,200/.test(of(alone, "G-03"))); assert.match(of(alone, "G-01"), /not matched to a line in a document.*area/i);
  const claims = rules(r.facts, { losses: r.losses.map((l) => ({ ...l, verified: false })) }).find((c) => c.id === "G-06")!; assert.equal(claims.result, "unmatched"); assert.match(claims.detail, /could not be matched/);
});
test("the broker is only asked what the guide needs", async () => {
  const { completeQuestions } = await import("../src/lib/agents/letter"), r = (await subs.getRun(await add()))!.result, extra = { question: "What safety measures have been taken in the taproom to prevent slip and fall accidents?", why: "", blocks_decision: false }, kept = (x: typeof r) => completeQuestions([extra], x, []).some((q) => /taproom/.test(q.question));
  assert.equal(kept(r), false); assert.equal(kept({ ...r, losses: [1, 2, 3].map((n) => ({ ...r.losses[0], id: `L${n}`, line_of_business: "General liability" })) }), true, "three liability claims are a pattern the guide asks about");
});
test("while something is missing the broker is asked first, whatever Triage says and even beside a rule that refers", async () => {
  const { holdToRules } = await import("../src/lib/agents/triage"), { letter } = await import("../src/lib/agents/letter"), r = (await subs.getRun(await add()))!.result, results = r.checks.filter((c) => c.result !== "pass").map((c) => `${c.id} ${c.result}`);
  assert.deepEqual(results, ["G-01 missing", "G-02 refer", "G-03 refer", "G-12 conflict"]); assert.deepEqual(guide.allowedActions(r.checks, r.findings), ["ask_broker"]);
  const held = holdToRules({ ...r.recommendation!, action: "refer", questions: [] }, r.checks, r.findings, r.facts, r), text = letter(held, "Alder Creek", "Nadia Osei").body;
  assert.equal(held.action, "ask_broker"); assert.equal(held.adjusted!.from, "refer"); assert.match(text, /roof/); assert.match(text, /Which is right\?/);
  assert.deepEqual(guide.allowedActions([...r.checks, { ...r.checks[0], id: "G-05", result: "decline" }]), ["decline"], "a decline still comes first");
  // The broker has already sent a value that nobody could match, so it is ours to check.
  const odd = [...r.facts, { ...r.facts[0], id: "F90", key: "insulated_panels" as const, location: 0, value: "Yes", norm: "yes", verified: false }], all = holdToRules({ ...r.recommendation!, action: "refer", questions: [] }, guide.applyGuidelines({ ...r, facts: odd, today: new Date() }), [], odd, r); assert.ok(all.questions.length > 1 && !all.questions.some((q) => /panels/.test(q.question)), all.questions.map((q) => q.question).join());
});
test("a person can go another way than the agents suggest, and the record says so", async () => {
  const last = async (id: string) => { const e = (await subs.getRecord(id)).events.at(-1)!; return { summary: e.summary, p: JSON.parse(e.payload) }; }, a = await add(); await subs.passToUnderwriter(a, maya);
  assert.match((await last(a)).summary, /The agents suggested asking the broker first$/); assert.equal((await last(a)).p.differs, true);
  const b = await asked(); assert.equal((await last(b)).p.differs, undefined); await subs.useSampleReply(b, maya); await pipe.applySaved(b, actor); await subs.askBroker(b, maya, "One more thing", "Could you send photos of the rack storage area?");
  assert.match((await last(b)).summary, /The agents suggested: refer$/); assert.equal((await last(b)).p.suggested, "refer");
});
test("a file is named after the legal name, not the short one in the email", async () => {
  const f = (value: string, doc: string) => ({ id: doc, key: "insured_name" as const, location: 0, value, norm: value, doc, line: 1, quote: value, verified: true });
  assert.equal(guide.bestFact([f("Alder Creek Brewing", "D0"), f("Alder Creek Brewing Company LLC", "D1")], "insured_name")!.value, "Alder Creek Brewing Company LLC");
});
test("a saved run can take the place of a read that is still going, and a step that stopped is tried again twice", async () => {
  const db = await import("../src/lib/db"), id = await add(), run = (status: string) => db.q("insert into runs (id, submission_id, version, status, stage, result, finished_at) select $1, $2, max(version) + 1, $3, 'risk', (array_agg(result))[1], case when $3 = 'failed' then now() end from runs where submission_id = $2", [`${id}${Math.random()}`, id, status]);
  assert.equal(await subs.mayTryAgain(id), false); await run("failed"); assert.equal(await subs.mayTryAgain(id), true); await run("failed"); assert.equal(await subs.mayTryAgain(id), true); await run("failed"); assert.equal(await subs.mayTryAgain(id), false);
  await run("running"); await assert.rejects(pipe.applySaved(id, actor), /already reading/); await pipe.applySaved(id, actor, true); assert.equal((await subs.getRun(id))!.status, "done");
});
test("a server that is already open brings its tables up to date when the code changes", async () => {
  const db = await import("../src/lib/db"), g = globalThis as unknown as { __db: { version: string; ready: unknown } }; await db.q("select 1");
  await db.q("alter table documents rename column aside to aside_before"); g.__db.version = "an older version"; await subs.getDocs((await db.q<{ id: string }>("select id from submissions limit 1"))[0].id);
});
