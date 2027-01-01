/** Everything the pages need about the desk, read once per request. */
import { cache } from "react";
import { USERS } from "./domain";
import { q } from "./db";
import { figures, type Ev } from "./figures";
import { listSubmissions, sampleMeta, type ListRow } from "./submissions";
import { urgency } from "./priority";
import { toRow, type Row } from "./view";

export const getDesk = cache(async () => {
  const subs = await listSubmissions(), now = new Date(), score = new Map(subs.map((s) => [s.id, urgency(s, now).score]));
  // Open files most urgent first, then decided ones, newest first.
  const rows = subs.map((s) => toRow(s, subs, now)).sort((a, b) => a.decided && b.decided ? b.decided.at.localeCompare(a.decided.at) : a.decided ? 1 : b.decided ? -1 : score.get(b.id)! - score.get(a.id)!);
  return { subs, rows, now, open: rows.filter((r) => !r.decided), decided: rows.filter((r): r is Row & { decided: NonNullable<Row["decided"]> } => !!r.decided) };
});
/** Every number on this desk. The sums are in figures.ts. */
export const getFigures = cache(async () => {
  const { subs, rows, now } = await getDesk();
  const events = await q<Omit<Ev, "p"> & { payload: string }>("select submission_id as id, at, actor, type, payload from events where submission_id = any($1) and type in ('decided','broker_asked','reply_added','sent_to_policy_system') order by at, idx", [subs.map((s) => s.id)]);
  return figures(subs, rows, events.map(({ payload, ...e }) => ({ ...e, p: JSON.parse(payload) })), now);
});
export const hasReply = (s: ListRow) => !!s.sample && s.sample !== "earlier" && !!sampleMeta(s.sample).reply;
export const [MAYA, ROB, HELEN, INGRID, SAMUEL] = USERS;
export { agentWork } from "./figures";
export { time } from "./format";
