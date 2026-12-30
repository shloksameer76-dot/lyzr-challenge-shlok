import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { USERS, type RunResult } from "../src/lib/domain";
import { startFake } from "./fake-gemini";

process.env.PGLITE_DIR = "memory"; process.env.GEMINI_API_KEY = "test"; process.env.GEMINI_RPM = "10000"; process.env.GEMINI_RPD = "10000";
let fake: Awaited<ReturnType<typeof startFake>>, subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), db: typeof import("../src/lib/db"), gem: typeof import("../src/lib/gemini"), guide: typeof import("../src/lib/guidelines");
const [maya, rob, ingrid, sam] = USERS;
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

test("the inbox starts with the eight submissions in the brief", async () => assert.equal((await subs.listSubmissions()).length, 8));

test("a clean file may be quoted", async () => {
  const { r } = await read("Tolland");
  assert.deepEqual(r.checks.filter((c) => c.result !== "pass"), []);
  assert.equal(r.recommendation!.action, "quote");
  assert.ok(r.facts.length > 15 && r.facts.every((f) => f.verified), "every detail matched its source");
});
test("sources that do not exist are removed or flagged", async () => {
  const { r } = await read("Ridgeway");
  assert.deepEqual(r.findings[0].sources, ["P-20417"]);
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
test("Delmar: ask, reply, settle, refer, decide, with a full record", async () => {
  const { id: x, r } = await read("Delmar");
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
  await assert.rejects(subs.decide(x, rob, "decline", "Changed my mind about this.", run.version), /Chief Underwriting Officer/);
  await subs.decide(x, ingrid, "quote", "Sprinkler work is ordered. Quote with completion as a condition.", run.version);
  await assert.rejects(subs.setFact(x, maya, "area_sqft", 1, "5", "after the fact"), /has been decided/);
  await assert.rejects(pipe.runPipeline(x, actor, true), /has been decided/);
  const rec = await subs.getRecord(x), last = JSON.parse(rec.events.at(-1)!.payload);
  assert.equal(rec.check.ok, true); assert.equal(last.differs, true); assert.equal(last.seen.documents.length, 7); assert.ok(last.seen.result.facts.length);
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
test("the Gemini client retries, repairs a bad answer once, and gives up cleanly", async () => {
  const { z } = await import("zod"), call = { system: "s", user: "u", output: z.object({ ok: z.boolean() }) }, none = async () => {};
  const ok = (t: string) => ({ status: "completed", output_text: t, steps: [{ type: "model_output", content: [{ type: "text", text: t }] }] }) as any;
  let n = 0;
  const r = await gem.runAgent(call, async () => { n++; if (n === 1) throw Object.assign(new Error("busy"), { status: 429 }); return n === 2 ? ok("{}") : ok('{"ok":true}'); }, none, none);
  assert.deepEqual([r.data, n], [{ ok: true }, 3]);
  n = 0; await assert.rejects(gem.runAgent(call, async () => { n++; throw Object.assign(new Error("bad key"), { status: 400 }); }, none, none)); assert.equal(n, 1);
  n = 0; await assert.rejects(gem.runAgent(call, async () => { n++; throw Object.assign(new Error("down"), { status: 503 }); }, none, none)); assert.equal(n, 4);
});
