/** Everything the pages need about the desk, read once per request. */
import { cache } from "react";
import { USERS } from "./domain";
import { isLive, listSubmissions, sampleMeta, type ListRow } from "./submissions";
import { sampleMode } from "./gemini";
import { queueFor, urgency } from "./priority";
import { toRow, type Row } from "./view";

export const getDesk = cache(async () => {
  const subs = await listSubmissions(), now = new Date(), score = new Map(subs.map((s) => [s.id, urgency(s, now).score]));
  // Open files most urgent first, then decided ones, newest first.
  const rows = subs.map((s) => toRow(s, subs, now)).sort((a, b) => a.decided && b.decided ? b.decided.at.localeCompare(a.decided.at) : a.decided ? 1 : b.decided ? -1 : score.get(b.id)! - score.get(a.id)!);
  return { subs, rows, now, open: rows.filter((r) => !r.decided), decided: rows.filter((r): r is Row & { decided: NonNullable<Row["decided"]> } => !!r.decided) };
});
/** What the agents did on this desk. live is false while the results are the written samples. */
export function agentWork(subs: ListRow[]) {
  const done = subs.filter((s) => s.run_status === "done" && s.result), live = done.length > 0 && done.every((s) => isLive(s.result)), real = done.filter((s) => isLive(s.result));
  const secs = real.map((s) => s.result!.stages.reduce((n, x) => n + x.ms, 0) / 1000), average = secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : null;
  return { done, live, documents: done.reduce((n, s) => n + s.docs, 0), average, mixed: !live && !sampleMode() && done.length > 0 };
}
export const time = (s: number) => (s < 90 ? `${Math.round(s)} seconds` : `${(s / 60).toFixed(1)} minutes`);
export const hasReply = (s: ListRow) => !!s.sample && s.sample !== "earlier" && !!sampleMeta(s.sample).reply;
export const [MAYA, ROB, INGRID, SAMUEL] = USERS;
