/**
 * Runs the real agents on every sample file and saves the results in samples/saved-runs/, with their date and model.
 * It uses its own database, so the product can stay open. It skips what is saved already, so it can be stopped and run again.
 *   npm run save-runs                     everything that is not saved yet
 *   npm run save-runs -- delmar --again   only names that match, read again
 */
import fs from "node:fs";
import path from "node:path";
process.env.PGLITE_DIR = "memory"; delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL;
try { process.loadEnvFile(".env.local"); } catch { /* no file */ }
process.env.DATABASE_URL = ""; process.env.POSTGRES_URL = "";
if (!process.env.GEMINI_API_KEY) { console.error("There is no GEMINI_API_KEY in .env.local, so nothing can be read."); process.exit(1); }

const { q } = await import("../src/lib/db"), { USERS } = await import("../src/lib/domain"), subs = await import("../src/lib/submissions"), { runPipeline } = await import("../src/lib/agents/orchestrator"), { findSaved, writeSaved } = await import("../src/lib/saved-runs");
const args = process.argv.slice(2), again = args.includes("--again"), only = args.filter((a) => !a.startsWith("--")), maya = USERS[0], by = { name: "Saved run", role: "system" };
let failed = 0;

/** True when this read is on disk, whether it was there before or was made now. */
async function save(id: string, label: string) {
  const docs = (await subs.getDocs(id)).map(({ ref, filename, sha256 }) => ({ ref, filename, sha256 }));
  if (findSaved(docs) && !again) { console.log(`${label}: saved already`); return true; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const t0 = Date.now();
    try {
      await runPipeline(id, by, false);
      const run = (await subs.getRun(id))!, { saved: _, ...result } = run.result, s = (await subs.getSubmission(id))!;
      if (!subs.isLive(result)) throw new Error("These are sample results, not a live read.");
      const prompts = await q<{ hash: string; stage: string; body: string }>("select hash, stage, body from prompts where hash = any($1::text[])", [result.stages.map((x) => x.promptHash)]);
      writeSaved({ insured: s.insured, readAt: new Date(run.finished_at!).toISOString(), models: [...new Set(result.stages.map((x) => x.model))], documents: docs, prompts, result });
      console.log(`${label}: ${Math.round((Date.now() - t0) / 1000)} s, ${result.stages.reduce((n, x) => n + x.apiCalls, 0)} requests, ${result.facts.length} details (${result.facts.filter((f) => !f.verified).length} unmatched), ${result.findings.length} findings (${result.findings.filter((f) => !f.sources.length).length} without a source), suggests ${result.recommendation!.action}, ${result.stages.map((x) => `${x.name} ${Math.round(x.ms / 1000)} s`).join(", ")}, ${result.stages.map((x) => x.model).filter((m, i, a) => a.indexOf(m) === i).join(" + ")}`);
      return true;
    } catch (e) { console.log(`${label}: attempt ${attempt} stopped. ${(e as Error).message}`); if (attempt < 3) await new Promise((r) => setTimeout(r, 60_000)); }
  }
  failed++; return false;
}

const wanted = (slug: string) => !only.length || only.some((o) => slug.includes(o));
for (const slug of fs.readdirSync("samples").filter((d) => fs.existsSync(path.join("samples", d, "email.json")) && wanted(d))) {
  const m = subs.sampleMeta(slug), id = await subs.createSubmission(m, subs.sampleFiles(slug, m.files), by, { sample: slug });
  if (!(await save(id, m.insured)) || !m.reply) continue;
  await subs.addReply(id, maya, m.reply.body, subs.sampleFiles(slug, m.reply.files, "reply"));
  await save(id, `${m.insured}, with the reply`);
}
console.log(failed ? `${failed} could not be read. Run this again later. What is saved stays saved.` : "Done. Look through samples/saved-runs, then commit it.");
process.exit(failed ? 1 : 0);
