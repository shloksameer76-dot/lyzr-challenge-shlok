/**
 * The record. Every event is chained to the one before it: its hash covers its own content and the previous hash.
 * The database refuses updates and deletes on the table, and verifyChain shows if anyone got round that.
 */
import { NAME } from "./copy";
import { AsyncLocalStorage } from "node:async_hooks";
import { sha256 } from "./documents";
import type { Q } from "./db";
import type { User } from "./domain";

export type EventRow = { submission_id: string; idx: number; at: string; actor: string; role: string; type: string; summary: string; payload: string; prev_hash: string; hash: string };
export type Actor = { name: string; role: string };
export const SYSTEM: Actor = { name: NAME, role: "system" };
export const asActor = (u: User): Actor => ({ name: u.name, role: u.title });

const hashOf = (e: Omit<EventRow, "hash">) => sha256(JSON.stringify([e.submission_id, e.idx, e.at, e.actor, e.role, e.type, e.summary, e.payload, e.prev_hash]));

const clock = new AsyncLocalStorage<Date>();
/** The time that goes on an entry. It is always now, except while the sample desk is set out with steps from earlier in the week. */
export const moment = () => clock.getStore() ?? new Date();
export const asOf = <T>(at: Date, fn: () => Promise<T>) => clock.run(at, fn);

/** Call inside a transaction. The row update on submissions makes concurrent writers take turns. */
export async function append(q: Q, submissionId: string, actor: Actor, type: string, summary: string, payload: unknown = {}, at = moment()) {
  const [s] = await q<{ idx: number }>("update submissions set next_event = next_event + 1 where id = $1 returning next_event - 1 as idx", [submissionId]);
  if (!s) throw new Error("Submission not found");
  const [prev] = await q<{ hash: string }>("select hash from events where submission_id = $1 and idx = $2", [submissionId, s.idx - 1]);
  const e = { submission_id: submissionId, idx: s.idx, at: at.toISOString(), actor: actor.name, role: actor.role, type, summary, payload: JSON.stringify(payload), prev_hash: prev?.hash ?? "start" };
  await q("insert into events (submission_id, idx, at, actor, role, type, summary, payload, prev_hash, hash) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [e.submission_id, e.idx, e.at, e.actor, e.role, e.type, e.summary, e.payload, e.prev_hash, hashOf(e)]);
}

/** expected = how many events the submission says it has. It catches a tail that was cut off. */
export function verifyChain(events: EventRow[], expected: number): { ok: boolean; brokenAt?: number } {
  let prev = "start";
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.idx !== i + 1 || e.prev_hash !== prev || hashOf(e) !== e.hash) return { ok: false, brokenAt: i + 1 };
    prev = e.hash;
  }
  return events.length === expected ? { ok: true } : { ok: false, brokenAt: events.length + 1 };
}
