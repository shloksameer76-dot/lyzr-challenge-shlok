/** The desk as it opens when the repository holds saved runs. It has its own database and its own folder of saved runs. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { USERS } from "../src/lib/domain";
import { startFake } from "./fake-gemini";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saved-runs-"));
process.env.PGLITE_DIR = "memory"; process.env.GEMINI_API_KEY = "test"; process.env.SAVED_RUNS_DIR = dir; process.env.GEMINI_RPM = "10000"; process.env.GEMINI_RPD = "10000";
let fake: Awaited<ReturnType<typeof startFake>>, subs: typeof import("../src/lib/submissions"), pipe: typeof import("../src/lib/agents/orchestrator"), saved: typeof import("../src/lib/saved-runs"), db: typeof import("../src/lib/db");
const [maya, rob, ingrid] = USERS, actor = { name: "Test", role: "test" }, prints = async (id: string) => (await subs.getDocs(id)).map(({ ref, filename, sha256 }) => ({ ref, filename, sha256 }));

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

test("saved runs fill the desk, with nobody's decision invented", async () => {
  const all = await subs.listSubmissions(), open = all.filter((s) => s.docs);
  assert.equal(open.length, 8); assert.ok(open.every((s) => s.run_status === "done" && s.result!.saved));
  // Rob's referral of Orrin is part of the sample desk. It is a decision on the record, and the file stays open.
  assert.deepEqual(open.filter((s) => s.last_decision).map((s) => [s.insured, s.status, s.last_decision!.decision]), [["Orrin Cold Storage", "referred", "refer"]]);
  assert.equal(all.filter((s) => ["quoted", "declined"].includes(s.status)).length, 5);
});
test("a file that opened from a saved run goes all the way to a sent decision", async () => {
  const id = (await subs.listSubmissions()).find((s) => s.insured.startsWith("Delmar"))!.id, version = async () => (await subs.getRun(id))!.version;
  await subs.askBroker(id, maya, "Two details", "Please confirm the year built and the sprinklers in Akron."); await subs.addSampleReply(id, maya);
  await pipe.applySaved(id, actor); assert.equal((await subs.getRun(id))!.result.saved!.readAt, "2026-12-30T10:00:00.000Z");
  await subs.setFact(id, maya, "sprinklers", 3, "Partial", "The broker confirmed it in the reply");
  await assert.rejects(pipe.applySaved(id, actor), /no saved run/, "a saved run never overwrites a correction");
  await pipe.runPipeline(id, actor, false); await subs.passToUnderwriter(id, maya);
  await subs.decide(id, rob, "refer", "Akron is only partly protected until February.", await version());
  await subs.decide(id, ingrid, "quote", "Quote with completion of the sprinklers as a condition.", await version());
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
