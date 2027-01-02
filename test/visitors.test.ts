/** What a public link needs: a desk for each visitor, a share of the free limit, and reads that outlive their server. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { USERS } from "../src/lib/domain";
import { startFake } from "./fake-gemini";

if (!process.env.TEST_DATABASE_URL) process.env.PGLITE_DIR = "memory"; else process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.GEMINI_API_KEY = "test"; process.env.GEMINI_RPM = "10000"; process.env.GEMINI_RPD = "10000";
let fake: Awaited<ReturnType<typeof startFake>>, subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), db: typeof import("../src/lib/db"), v: typeof import("../src/lib/visitor"), lim: typeof import("../src/lib/limits");
const [maya] = USERS, actor = { name: "Test", role: "test" }, run = Date.now().toString(36), ANA = `ana-${run}`, BEN = `ben-${run}`;
const as = <T,>(who: string, fn: () => Promise<T>) => v.asVisitor(who, fn);
const find = async (name: string) => (await subs.listSubmissions()).find((s) => s.insured.startsWith(name))!;
before(async () => {
  fake = await startFake(); process.env.GOOGLE_GEMINI_BASE_URL = fake.url;
  subs = await import("../src/lib/submissions"); pipe = await import("../src/lib/agents/orchestrator"); db = await import("../src/lib/db"); v = await import("../src/lib/visitor"); lim = await import("../src/lib/limits");
  await db.q("delete from uses");
});
after(() => fake.close());

test("two visitors who arrive together each get a whole desk of their own", async () => {
  const [a, b, again] = await Promise.all([as(ANA, subs.listSubmissions), as(BEN, subs.listSubmissions), as(ANA, subs.listSubmissions)]);
  assert.equal(a.length, 13); assert.equal(b.length, 13); assert.deepEqual(again.map((s) => s.id), a.map((s) => s.id), "a second page does not make a second desk");
  assert.ok(!a.some((s) => b.some((o) => o.id === s.id))); assert.ok(a.filter((s) => s.docs).every((s) => s.run_status === "done"), "every sample opens with its saved run");
  for (const s of a.slice(-3)) assert.equal((await as(ANA, () => subs.getRecord(s.id))).check.ok, true);
});
test("nobody can open or change a file on another visitor's desk", async () => {
  const x = (await as(ANA, () => find("Delmar"))).id;
  assert.equal(await as(BEN, () => subs.getSubmission(x)), undefined); assert.equal(await as("", () => subs.getSubmission(x)), undefined);
  await assert.rejects(as(BEN, () => subs.setFact(x, maya, "sprinklers", 1, "Full", "The broker rang about it")), /no longer exists/);
  await assert.rejects(as(BEN, () => pipe.goOn(x, actor)), /no longer exists/);
});
test("starting over leaves the other desk alone, and the old file can still be opened", async () => {
  await db.q("update desks set made_at = made_at - interval '1 minute'");
  const was = await as(BEN, subs.listSubmissions), x = (await as(ANA, () => find("Delmar"))).id;
  await as(ANA, subs.startOver);
  assert.notEqual((await as(ANA, () => find("Delmar"))).id, x); assert.ok(await as(ANA, () => subs.getSubmission(x)));
  assert.deepEqual((await as(BEN, subs.listSubmissions)).map((s) => s.id), was.map((s) => s.id));
  await assert.rejects(as(ANA, subs.startOver), /a moment ago/);
});
test("the page knows which share is used up, and when the next one is free", async () => {
  await db.q("delete from uses");
  await db.q("insert into uses (kind, visitor, origin, at) select 'read', 'eve', 'x', now() - interval '20 hours' + g * interval '1 minute' from generate_series(1, 13) g");
  const l = await as("eve", lim.limitsNow), hours = (+new Date(l.read!.until) - Date.now()) / 3_600_000;
  assert.deepEqual([l.day, l.question, l.read!.whose, l.read!.most], [null, null, "you", 12]); assert.ok(hours > 4 && hours < 4.1, `free in ${hours} hours`);
  assert.equal((await as("someone-else", lim.limitsNow)).read, null); await db.q("delete from uses");
});
test("many people can share one address, and the limit says why when it is reached", async () => {
  const fill = (k: number) => db.q("insert into desks (n, visitor, origin, ready) select nextval('desk_numbers'), 'filler', (select origin from desks where visitor = $1 limit 1), true from generate_series(1, $2::int)", [ANA, k]);
  await fill(100); assert.equal((await as("first-after-100", subs.listSubmissions)).length, 13);
  await fill(subs.DESKS_A_DAY.origin); await assert.rejects(as("one-too-many", subs.listSubmissions), /from this network today/);
  assert.ok((await as(ANA, subs.listSubmissions)).length, "a desk that is already open still works");
  await db.q("delete from desks where visitor = 'filler'");
});
test("a visitor has a share of the free limit, and so does an address", async () => {
  for (let i = 0; i < lim.SHARE.read.visitor; i++) await as(ANA, () => lim.takeShare("read"));
  await assert.rejects(as(ANA, () => lim.takeShare("read")), /used your 12 agent reads/);
  await as(BEN, () => lim.takeShare("read")); await as(ANA, () => lim.takeShare("question"));
  let n = 0; try { for (; n < 40; n++) await as(`new-${n}`, () => lim.takeShare("read")); } catch { /* the address has had its share */ }
  assert.equal(n, lim.SHARE.read.origin - lim.SHARE.read.visitor - 1);
  await db.q("delete from uses");
});
test("a read that runs short of time hands over, and the next turn finishes the same read", () => as(BEN, async () => {
  const x = (await find("Tolland")).id, v0 = (await subs.getRun(x))!.version;
  assert.equal(await pipe.runPipeline(x, actor, true, -1), "more");
  let r = (await subs.getRun(x))!; assert.equal(r.status, "running"); assert.equal(r.quiet, true); assert.equal(r.stage, "verification"); assert.ok(r.result.facts.length);
  let turns = 1; while ((await pipe.runPipeline(x, actor, false, -1)) === "more") turns++;
  r = (await subs.getRun(x))!; assert.equal(r.status, "done"); assert.equal(r.version, v0 + 1); assert.equal(turns, 3);
  assert.deepEqual(r.result.stages.map((s) => s.name), ["intake", "verification", "risk", "triage"]); assert.equal((await subs.getRecord(x)).check.ok, true);
}));
test("a read whose server was stopped is carried on, and the old server can no longer write", () => as(BEN, async () => {
  const x = (await find("Lakefront")).id;
  await pipe.runPipeline(x, actor, true, -1);
  await db.q("update runs set holder = 'gone', beat = now() where submission_id = $1 and status = 'running'", [x]);
  await assert.rejects(pipe.runPipeline(x, actor, false), /already reading/);
  await db.q("update runs set beat = now() - interval '1 minute' where submission_id = $1 and status = 'running'", [x]);
  assert.equal((await find("Lakefront")).run_quiet, true);
  assert.equal(await pipe.runPipeline(x, actor, false), "done"); assert.equal((await find("Lakefront")).run_status, "done");
  await db.q("update runs set status = 'running', beat = now() - interval '1 minute', resumed = 6 where submission_id = $1 and version = $2", [x, (await subs.getRun(x))!.version]);
  assert.equal((await subs.getRun(x))!.status, "failed", "it is not carried on for ever");
}));
test("without the agents a person can still go on after a correction, but not past a new document", () => as(BEN, async () => {
  await db.q("update desks set made_at = made_at - interval '1 minute'"); await subs.startOver();
  const x = (await find("Tolland")).id; await assert.rejects(pipe.goOn(x, actor), /no suggestion to go on with/);
  await subs.setFact(x, maya, "roof_year", 1, "1961", "The broker rang about it"); await lim.noneLeft();
  await assert.rejects(pipe.runPipeline(x, actor, false).then(() => lim.takeShare("read")), lim.DayError);
  await db.q("update runs set stale = true where submission_id = $1", [x]);
  await pipe.goOn(x, actor); const r = (await subs.getRun(x))!;
  assert.equal(r.status, "done"); assert.equal(r.stale, false); assert.ok(r.result.unchecked); assert.ok(r.result.facts.some((f) => f.enteredBy && f.value === "1961"));
  const rec = await subs.getRecord(x); assert.equal(rec.events.at(-1)!.type, "went_on"); assert.equal(rec.check.ok, true);
  const k = (await find("Ridgeway")).id; await subs.addReply(k, maya, "Here are the loss runs you asked for.", []);
  await assert.rejects(pipe.goOn(k, actor), /have not read all/); await db.q("delete from uses");
}));
test("questions are kept on the page they were asked on, for the person who asked them", async () => {
  const ai = await import("../src/lib/agents/intelligence"), chat = "0b9f6c1e-6f0e-4a57-9d0a-0f1f5b1c2d3e", a = { answer: "Ridgeway Foods.", sources: [], model: "m", secs: 1 };
  await as(BEN, async () => { await ai.logQuestion(maya.name, "Who has waited longest?", { a }, chat, "TF-1"); await ai.logQuestion(maya.name, "And why?", { error: "You stopped this one." }, chat, "TF-1"); });
  const mine = await as(BEN, () => ai.openChat(maya.name, chat)); assert.deepEqual(mine.turns.map((t) => [t.q, t.a?.answer ?? t.error]), [["Who has waited longest?", "Ridgeway Foods."], ["And why?", "You stopped this one."]]); assert.equal(mine.about, "TF-1");
  const [past] = await as(BEN, () => ai.pastChats(maya.name)); assert.deepEqual([past.chat, past.question, past.more], [chat, "Who has waited longest?", 1]);
  assert.equal((await as(ANA, () => ai.openChat(maya.name, chat))).turns.length, 0, "another visitor cannot open it"); assert.equal((await as(BEN, () => ai.openChat("Rob Castellan", chat))).turns.length, 0);
});
