/** The desk as it opens when the repository holds saved runs. It has its own database and its own folder of saved runs. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { USERS } from "../src/lib/domain";
import { startFake } from "./fake-gemini";
import { agree } from "./agree";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saved-runs-"));
process.env.PGLITE_DIR = "memory"; process.env.GEMINI_API_KEY = "test"; process.env.SAVED_RUNS_DIR = dir; process.env.GEMINI_RPM = "10000"; process.env.GEMINI_RPD = "10000";
let fake: Awaited<ReturnType<typeof startFake>>, subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), saved: typeof import("../src/lib/saved-runs"), db: typeof import("../src/lib/db");
const [maya, rob, helen, ingrid, sam] = USERS, actor = { name: "Test", role: "test" }, prints = async (id: string) => (await subs.getDocs(id)).map(({ ref, filename, sha256 }) => ({ ref, filename, sha256 }));

before(async () => {
  fake = await startFake(); process.env.GOOGLE_GEMINI_BASE_URL = fake.url;
  subs = await import("../src/lib/submissions"); pipe = await import("../src/lib/agents/orchestrator"); saved = await import("../src/lib/saved-runs"); db = await import("../src/lib/db");
  for (const slug of fs.readdirSync("samples").filter((d) => fs.existsSync(path.join("samples", d, "email.json")))) {
    const m = subs.sampleMeta(slug), id = await subs.createSubmission(m, subs.sampleFiles(slug, m.files), actor);
    const keep = async () => { await pipe.runPipeline(id, actor, false); saved.writeSaved({ insured: m.insured, readAt: "2026-12-30T10:00:00.000Z", models: ["m"], documents: await prints(id), prompts: [], result: (await subs.getRun(id))!.result }); };
    await keep();
    if (m.reply) { await subs.addReply(id, maya, m.reply.body, subs.sampleFiles(slug, m.reply.files, "reply")); await keep(); }
  }
  await subs.startOver();
});
after(() => { fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("saved runs fill the desk, and one sample is finished with its steps marked as written", async () => {
  const all = await subs.listSubmissions(), read = all.filter((s) => s.docs), open = read.filter((s) => !["quoted", "declined"].includes(s.status));
  assert.equal(read.length, 8); assert.equal(open.length, 7); assert.ok(read.every((s) => s.run_status === "done" && s.result!.saved));
  // Rob's referrals, and Helen's of Orrin, are part of the sample desk. Each is a decision on the record, and the file stays open.
  assert.deepEqual(open.filter((s) => s.last_decision).map((s) => [s.insured, s.status, s.last_decision!.decision]).sort(), [["Benning Hotels", "referred", "refer"], ["Orrin Cold Storage", "escalated", "refer"]]);
  assert.equal(all.length - open.length, 6);
});
test("the finished sample is a whole record, comes first for Samuel, and every page counts it", async () => {
  const F = await agree(), { rows } = await (await import("../src/lib/desk")).getDesk(), { needs } = await import("../src/lib/view"), first = needs(sam, rows)[0], { events, check } = await subs.getRecord(first.id);
  assert.equal(first.insured, "Marrow Street Logistics"); assert.equal(check.ok, true); assert.equal((await subs.getDocs(first.id)).length, 6);
  assert.deepEqual(events.map((e) => e.type), ["received", "sample_setup", "saved_run_used", "broker_asked", "reply_added", "saved_run_used", "detail_changed", "went_on", "passed_on", "decided", "sent_to_policy_system"]);
  assert.deepEqual([...events].sort((a, b) => a.at.localeCompare(b.at) || a.idx - b.idx).map((e) => e.idx), events.map((e) => e.idx), "the dates run in order"); for (const e of events.filter((x) => x.type === "saved_run_used")) assert.ok(e.at > JSON.parse(e.payload).readAt, "a read is never used before it was made");
  const d = JSON.parse(events[9].payload); assert.equal(d.decision, "decline"); assert.equal(d.differs, true); assert.ok(d.seen.result.facts.some((f: { enteredBy?: object }) => f.enteredBy)); assert.equal(d.seen.documents.length, 6);
  assert.deepEqual([F.open.length, F.week.length, F.policy.sent.map((x) => x.r.id), F.policy.waiting.length, F.policy.short.length], [7, 6, [first.id], 0, 5]);
  assert.ok(F.against.some((r) => r.id === first.id)); assert.ok(first.firstAnswer! < 1, "the email to the broker is the first answer");
});
test("the sample's dates come after its reads, and spread over days once there is room", () => {
  const made = new Date("2026-12-30T17:09:06Z"), order = ["arrived", "read", "asked", "replied", "reread", "called", "passed", "decided", "sent"] as const;
  for (const now of ["2026-12-30T21:00:00Z", "2026-12-31T15:00:00Z", "2027-01-04T15:00:00Z", "2027-01-20T15:00:00Z"].map((x) => new Date(x))) { const s = subs.storyDates(now, made), at = order.map((k) => +s[k]); assert.deepEqual([...at].sort((a, b) => a - b), at, now.toISOString()); assert.ok(at[1] > +made && at[8] < +now); }
  const late = subs.storyDates(new Date("2027-01-20T15:00:00Z"), made); assert.ok(+late.sent - +late.arrived > 2 * 86_400_000 - 1000);
});
test("Home and the strip name the same next step, and each person has their own", async () => {
  const { rows } = await (await import("../src/lib/desk")).getDesk(), { needs, nextStep } = await import("../src/lib/view"), steps = USERS.map((u) => nextStep(u, rows));
  USERS.forEach((u, i) => { assert.equal(steps[i].who, u.id); assert.ok(steps[i].path.includes(needs(u, rows)[0].id) && steps[i].text.includes(needs(u, rows)[0].insured)); });
  assert.equal(steps[0].text, "Email Priya about Delmar Print Works"); assert.equal(new Set(steps.map((x) => x.path)).size, 5);
  const only = rows.filter((r) => r.holder === "u3"); assert.deepEqual(nextStep(maya, only), { who: "u3", path: "/", text: "Carry on as Ingrid, with 1 to decide" }); assert.equal(nextStep(maya, []).text, "Nothing is waiting for anyone");
  // A broker who has answered comes first, however long the others have waited, and the step opens the answer.
  const back = rows.map((r) => (r.insured.startsWith("Delmar") ? { ...r, settle: true, replied: true, asks: false, tab: "overview" as const } : r)).sort((a) => (a.insured.startsWith("Delmar") ? 1 : -1)), delmar = back.at(-1)!;
  assert.equal(needs(maya, back)[0].id, delmar.id); assert.deepEqual(nextStep(maya, back), { who: "u1", path: `/submissions/${delmar.id}?go=settle`, text: "Choose the answer on Delmar Print Works" });
  assert.equal(needs(maya, back.map((r) => ({ ...r, settle: false })))[0].id, delmar.id, "it stays first until it is passed on");
});
test("trying a new limit shows what would change, and changes nothing", async () => {
  const { getDesk } = await import("../src/lib/desk"), { readTry, whatIf } = await import("../src/lib/what-if"), { LIMITS } = await import("../src/lib/guidelines"), { open, subs: all } = await getDesk(), was = JSON.stringify([all, LIMITS]);
  const run = (rule: string, to: string) => whatIf(open, (id) => all.find((s) => s.id === id)?.result, readTry(rule, to)!), orrin = open.find((r) => r.insured.startsWith("Orrin"))!, more = run("underwriterTiv", "20"), over = open.filter((r) => r.value > 10e6);
  assert.ok(over.length >= 3); assert.deepEqual(more.changes.map((c) => c.r.id).sort(), over.filter((r) => r.value <= 20e6).map((r) => r.id).sort()); assert.ok(more.changes.every((c) => c.was === "Refer" && c.then === "Pass")); const at25 = run("underwriterTiv", "25").changes.find((c) => c.r.id === orrin.id)!; assert.equal(at25.opens, false); assert.ok(at25.still.includes("Ammonia refrigeration"), "other rules still stand");
  assert.equal(run("underwriterTiv", "10").changes.length, 0); const less = run("underwriterTiv", "4"); assert.deepEqual(less.changes.map((c) => c.r.id).sort(), open.filter((r) => r.value > 4e6 && r.value <= 10e6).map((r) => r.id).sort()); assert.ok(less.changes.every((c) => c.then === "Refer"));
  assert.equal(readTry("underwriterTiv", "abc"), undefined); assert.equal(readTry("underwriterTiv", ""), undefined); assert.equal(readTry("lossYears", "3"), undefined); assert.equal(readTry("roofAge", "900"), undefined);
  assert.equal(JSON.stringify([all, LIMITS]), was);
});
test("a file that opened from a saved run goes all the way to a sent decision", async () => {
  const id = (await subs.listSubmissions()).find((s) => s.insured.startsWith("Delmar"))!.id, version = async () => (await subs.getRun(id))!.version;
  await subs.askBroker(id, maya, "Two details", "Please confirm the year built and the sprinklers in Akron."); await subs.addSampleReply(id, maya);
  await pipe.applySaved(id, actor); assert.equal((await subs.getRun(id))!.result.saved!.readAt, "2026-12-30T10:00:00.000Z");
  await subs.setFact(id, maya, "sprinklers", 3, "Partial", "The broker confirmed it in the reply");
  const said = JSON.parse((await subs.getRecord(id)).events.at(-1)!.payload), now = (await subs.getRun(id))!.result; assert.match((await subs.getRecord(id)).events.at(-1)!.summary, said.before === said.after ? /^Confirmed sprinklers for Akron: Partial$/ : /^Changed/); assert.equal(!!said.confirmed, now.facts.find((f) => f.enteredBy)!.enteredBy!.confirmed ?? false);
  await assert.rejects(pipe.applySaved(id, actor), /no saved run/, "a saved run never overwrites a correction");
  await pipe.runPipeline(id, actor, false); await subs.passToUnderwriter(id, maya);
  await subs.decide(id, rob, "refer", "Akron is only partly protected until February.", await version());
  await subs.decide(id, helen, "quote", "Quote with completion of the sprinklers as a condition.", await version());
  await subs.sendToPolicySystem(id, maya); assert.equal((await subs.getRecord(id)).check.ok, true);
});
test("a saved run fits only the exact same documents", async () => {
  const id = (await subs.listSubmissions()).find((s) => s.insured.startsWith("Kessler"))!.id, docs = await prints(id);
  assert.ok(saved.findSaved(docs)); assert.equal(saved.findSaved([...docs, { ref: "D9", filename: "x", sha256: "1" }]), undefined); assert.equal(saved.findSaved(docs.map((d) => ({ ...d, sha256: "0" }))), undefined);
  assert.equal((await subs.getRecord(id)).events.at(-1)!.type, "saved_run_used");
  assert.ok((await db.q("select 1 from runs where submission_id = $1", [id])).length === 1);
});
test("starting over takes the newest saved run, not an older read on the desk before", async () => {
  const kessler = async () => (await subs.listSubmissions()).find((s) => s.insured.startsWith("Kessler"))!, old = await kessler(), docs = await prints(old.id), was = saved.findSaved(docs)!;
  // A read made here by Gemini, and after it a newer saved run in the repository.
  await pipe.runPipeline(old.id, actor, true); assert.equal((await kessler()).result!.saved, undefined);
  saved.writeSaved({ ...was, readAt: "2026-12-31T09:00:00.000Z", result: { ...was.result, recommendation: { ...was.result.recommendation!, headline: "From the newest saved run" } } });
  await db.q("update prompts set first_used = now() - interval '1 minute'"); await subs.startOver();
  const now = await kessler(); assert.notEqual(now.id, old.id); assert.equal(now.result!.recommendation!.headline, "From the newest saved run"); assert.equal(now.result!.saved!.readAt, "2026-12-31T09:00:00.000Z");
  // Without a saved run, the read from the desk before is still used, so nothing is read twice.
  fs.rmSync(dir, { recursive: true, force: true }); await db.q("update prompts set first_used = now() - interval '1 minute'"); await subs.startOver();
  assert.equal((await kessler()).run_status, "done");
});
