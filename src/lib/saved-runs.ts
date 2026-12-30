/**
 * Finished Gemini reads of the fictional sample files, kept in the repository with their date and model.
 * They let a demo go on when Gemini is busy. They are matched on the fingerprints of the documents,
 * so a saved run can only ever be used for exactly the files it was made from. Made by scripts/save-runs.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./documents";
import type { RunResult } from "./domain";

/** Tests set their own folder, so they never depend on, or change, the real saved runs. */
const DIR = path.resolve(/*turbopackIgnore: true*/ process.env.SAVED_RUNS_DIR ?? "samples/saved-runs");
export type SavedRun = { insured: string; readAt: string; models: string[]; documents: { ref: string; filename: string; sha256: string }[]; prompts: { hash: string; stage: string; body: string }[]; result: RunResult };
type Print = { ref: string; sha256: string };
const nameOf = (docs: Print[]) => sha256([...docs].sort((a, b) => a.ref.localeCompare(b.ref, "en", { numeric: true })).map((d) => `${d.ref} ${d.sha256}`).join("\n")).slice(0, 16);
const fileOf = (docs: Print[]) => path.join(DIR, `${nameOf(docs)}.json`);

export function findSaved(docs: Print[]): SavedRun | undefined {
  try { return JSON.parse(fs.readFileSync(fileOf(docs), "utf8")); } catch { return undefined; }
}
/** When the newest saved run for a business was made. */
export function lastRead(insured: string): Date | undefined {
  try { return fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as SavedRun).filter((r) => r.insured === insured).map((r) => new Date(r.readAt)).sort((a, b) => +b - +a)[0]; } catch { return undefined; }
}
export function writeSaved(run: SavedRun) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(fileOf(run.documents), JSON.stringify(run, null, 1) + "\n"); }
