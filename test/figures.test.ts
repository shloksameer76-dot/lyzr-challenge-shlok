/** Home, Submissions, Decision records, Reports and Intelligence have to show the same numbers. They read them from figures.ts, and link to the lists in filters.ts. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { USERS } from "../src/lib/domain";
import { startFake } from "./fake-gemini";

process.env.PGLITE_DIR = "memory"; process.env.GEMINI_API_KEY = "test"; process.env.SAVED_RUNS_DIR = "/tmp/caseready-no-saved-runs"; process.env.GEMINI_RPM = "10000"; process.env.GEMINI_RPD = "10000";
let fake: Awaited<ReturnType<typeof startFake>>, subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), desk: typeof import("../src/lib/desk"), filters: typeof import("../src/lib/filters"), fig: typeof import("../src/lib/figures"), path: typeof import("../src/lib/path");
const [maya, rob, ingrid, sam] = USERS, actor = { name: "Test", role: "test" };
const id = async (name: string) => (await subs.listSubmissions()).find((s) => s.insured.startsWith(name))!.id;
before(async () => {
  fake = await startFake(); process.env.GOOGLE_GEMINI_BASE_URL = fake.url;
  subs = await import("../src/lib/submissions"); pipe = await import("../src/lib/agents/orchestrator"); desk = await import("../src/lib/desk"); filters = await import("../src/lib/filters"); fig = await import("../src/lib/figures"); path = await import("../src/lib/path");
  await subs.ready();
});
after(() => fake.close());

async function agree() {
  const { rows, subs: all } = await desk.getDesk(), F = await desk.getFigures(), list = (key: string, me = maya) => filters.listed(rows, key, me), ids = (x: { id: string }[]) => x.map((r) => r.id).sort();
  assert.deepEqual(ids(F.open), ids(list(""))); assert.deepEqual(ids(F.late), ids(list("over"))); assert.deepEqual(ids(F.decided), ids(list("decided"))); assert.deepEqual(ids(F.week), ids(list("week"))); assert.deepEqual(ids(F.against), ids(list("againstweek")));
  for (const [key, who] of [["maya", "u1"], ["rob", "u2"], ["ingrid", "u3"], ["brokers", "broker"]]) assert.deepEqual(ids(F.held(who)), ids(list(key)));
  assert.equal(F.matched.length + F.against.length, F.week.length); assert.equal(F.deciders.reduce((n, d) => n + d.rows.length, 0), F.week.length);
  // Every submission is in one outcome, and the outcomes add up to everything insured.
  assert.deepEqual(ids(F.outcomes.flatMap((o) => o.rows)), ids(rows)); assert.equal(F.outcomes.reduce((n, o) => n + o.value, 0), fig.total(rows)); assert.equal(F.value, fig.total(list("")));
  // Every open submission stands in one group, and every referral, decline and quote against the agents is listed once.
  assert.deepEqual(ids(F.way.flatMap((w) => w.rows)), ids(F.open)); assert.equal(F.way.reduce((n, w) => n + w.value, 0), F.value); assert.ok(F.against.every((r) => F.notable.some((t) => t.r.id === r.id)));
  assert.equal(F.brokers.reduce((n, b) => n + b.rows.length, 0), rows.length); assert.equal(F.replied.length <= F.asked.length, true);
  // The reads on Intelligence are the ones Home counts, and their times give the same average.
  assert.equal(F.reads.length, F.work.done.length); assert.equal(F.work.documents, all.filter((s) => s.run_status === "done").reduce((n, s) => n + s.docs, 0));
  const secs = F.reads.flatMap((x) => (x.secs === null ? [] : [x.secs])); assert.ok(Math.abs((F.work.average ?? 0) - (fig.mean(secs) ?? 0)) < 1e-9);
  for (const x of F.points(rows)) assert.equal(x.n, F.reads.find((y) => y.r.id === x.r.id)!.points);
  // The policy system: every decided submission is sent, waiting, or a short sample record, and never two of these.
  assert.deepEqual(ids([...F.policy.waiting.map((w) => w.r), ...F.policy.sent.filter((x) => !x.reopened).map((x) => x.r), ...F.policy.short]), ids(list("decided"))); assert.deepEqual(ids(F.unread), ids(list("read")));
  return F;
}
test("every page agrees on an unread desk", async () => { const F = await agree(); assert.deepEqual([F.open.length, F.week.length, F.work.done.length, F.asked.length], [8, 5, 0, 0]); assert.equal(F.average!.toFixed(1), "0.9"); });
test("every page still agrees after a full day's work", async () => {
  for (const s of (await subs.listSubmissions()).filter((x) => x.docs)) await pipe.runPipeline(s.id, actor, false);
  const x = await id("Marrow"), tolland = await id("Tolland");
  await subs.askBroker(x, maya, "Details", "Please send the claims history."); await subs.addReply(x, maya, "Here it is.", []);
  await subs.passToUnderwriter(tolland, maya); await subs.decide(tolland, rob, "refer", "I would like a second opinion on the dust collection.", (await subs.getRun(tolland))!.version); await subs.decide(tolland, ingrid, "decline", "The dust collection is not good enough for us.", (await subs.getRun(tolland))!.version);
  const F = await agree();
  assert.deepEqual([F.open.length, F.week.length, F.asked.length, F.replied.length], [7, 6, 1, 1]); assert.deepEqual(F.turned.slice(0, 2).map((t) => [t.r.insured, t.act, t.by]), [["Tolland Furniture", "decline", ingrid.name], ["Tolland Furniture", "refer", rob.name]]);
  assert.ok(F.answers.some((a) => a.r.id === x), "asking the broker is a first answer"); assert.ok(F.against.some((r) => r.id === tolland));
  assert.equal(filters.listed((await desk.getDesk()).rows, "mine", sam).length, 0);
});
test("a decision waits for the policy system until it is sent, and again after it is reopened", async () => {
  const x = await id("Tolland"), names = (F: Awaited<ReturnType<typeof agree>>) => [F.policy.waiting.map((w) => w.r.insured), F.policy.sent.map((e) => [e.r.insured, e.reopened]), F.policy.short.length];
  assert.deepEqual(names(await agree()), [["Tolland Furniture"], [], 5]);
  await subs.sendToPolicySystem(x, maya); const F = await agree(); assert.deepEqual(names(F), [[], [["Tolland Furniture", false]], 5]); assert.equal(F.policy.sent[0].fields.Decision, "Decline");
  await subs.reopen(x, ingrid, "New survey arrived."); assert.deepEqual(names(await agree()), [[], [["Tolland Furniture", true]], 5]);
});
test("the bar on top tells a name from a question", async () => {
  const { asksSomething } = await import("../src/lib/format");
  for (const t of ["Which files are waiting for a broker?", "delmar?", "who decided harlan mills", "show me declined files"]) assert.equal(asksSomething(t), true, t);
  for (const t of ["Delmar", "delmar print", "Carrow Partners", "TF-2101", "Will Smith"]) assert.equal(asksSomething(t), false, t);
});
test("the path of a submission shows how far the agents got", async () => {
  const x = await id("Delmar"), view = async () => { const { subs: all, rows } = await desk.getDesk(), s = all.find((y) => y.id === x)!, r = rows.find((y) => y.id === x)!; return { s, r, docs: await subs.getDocs(x) }; }, v = await view();
  const done = path.pathOf(v.s, v.r, v.docs, null, false);
  assert.deepEqual(done.map((p) => [p.key, p.kind, p.state]), [["email", "mail", "done"], ["intake", "agent", "done"], ["guide", "code", "done"], ["verification", "agent", "done"], ["risk", "agent", "done"], ["triage", "agent", "done"], ["person", "person", "wait"]]);
  const found = done.find((p) => p.key === "intake")!.found.flatMap(([, i]) => i); assert.ok(found.every((i) => i.sources.length && i.sources[0].lines.some((l) => l.hit)), "every value opens at its line");
  const at = (run_status: string | null, run_stage: string | null, result = v.s.result) => path.pathOf({ ...v.s, run_status, run_stage, run_error: "Gemini’s limit was reached.", result }, v.r, v.docs, "Waiting for a free slot", false).map((p) => p.state);
  assert.deepEqual(at("running", "risk"), ["done", "done", "done", "done", "now", "wait", "wait"]); assert.deepEqual(at("failed", "triage"), ["done", "done", "done", "done", "done", "failed", "wait"]); assert.deepEqual(at(null, null, null), ["done", "wait", "wait", "wait", "wait", "wait", "wait"]);
  assert.equal(path.pathOf({ ...v.s, run_status: null, result: null }, v.r, v.docs, null, true)[1].line, "Waiting for a Gemini key");
});
