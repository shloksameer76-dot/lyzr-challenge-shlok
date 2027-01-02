/** Keeps the product inside the Gemini project's quota. Counted in the database, so it holds across server instances. */
import { q, tx } from "./db";
import type { Limits } from "@/components/limits";
import { origin, visitor } from "./visitor";

export const RPM = Number(process.env.GEMINI_RPM ?? 10);
export const RPD = Number(process.env.GEMINI_RPD ?? 400);
export class QuotaError extends Error {}
/** The one refusal that waiting a minute does not help. */
export class DayError extends QuotaError { constructor() { super("Today’s free limit for the agents is used up. It starts again at midnight Pacific time."); } }

/** Google resets daily quotas at midnight Pacific time. */
const DAY = "date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'";

/** Takes a slot for one request. Waits for the minute limit, and refuses once the day's limit is used. */
export async function takeSlot(maxWaitMs = 90_000, onWait?: (ms: number) => unknown): Promise<void> {
  const until = Date.now() + maxWaitMs;
  for (;;) {
    const wait = await tx(async (t) => {
      await t("select pg_advisory_xact_lock(727002)");
      const [c] = await t<{ day: number; minute: number; oldest: Date | null }>(
        `select (count(*) filter (where at >= ${DAY}))::int as day, (count(*) filter (where at > now() - interval '60 seconds'))::int as minute,
                min(at) filter (where at > now() - interval '60 seconds') as oldest from model_calls where at > now() - interval '2 days'`);
      if (c.day >= RPD) throw new DayError();
      if (c.minute < RPM) { await t("insert into model_calls (at) values (now())"); return 0; }
      return Math.max(500, new Date(c.oldest!).getTime() + 60_500 - Date.now());
    });
    if (!wait) return;
    if (Date.now() + wait > until) throw new QuotaError("The agents are busy. Try again in a minute.");
    await onWait?.(wait);
    await new Promise((r) => setTimeout(r, wait));
  }
}
const NONE_LEFT = "exists (select 1 from uses where kind = 'none_left' and at > now() - interval '20 minutes')";
/** Google said that every model we use has nothing left today. Everyone is spared the wait for the next twenty minutes. */
export const noneLeft = () => q("insert into uses (kind, visitor, origin) values ('none_left', '', '')");
/** True when nobody can use the agents for now. */
export async function usedUpToday() {
  const [c] = await q<{ out: boolean }>(`select (select count(*) from model_calls where at >= ${DAY}) >= $1::int or ${NONE_LEFT} as out`, [RPD]);
  return c.out;
}

/** On a public link the free limit is shared, so each visitor gets a part of it, and so does each address, because a cookie is easy to clear. */
export const SHARE = { read: { visitor: 12, origin: 30 }, question: { visitor: 20, origin: 60 } };
/** What is used up right now for the person looking, and when it comes back. One query, because every page asks. */
export async function limitsNow(): Promise<Limits> {
  const who = await visitor(), from = who ? await origin() : "";
  const [c] = await q<{ out: boolean; next: Date }>(`select ((select count(*) from model_calls where at >= ${DAY}) >= $1::int or ${NONE_LEFT}) as out, (date_trunc('day', now() at time zone 'America/Los_Angeles') + interval '1 day') at time zone 'America/Los_Angeles' as next`, [RPD]);
  const share = { read: null, question: null } as Pick<Limits, "read" | "question">;
  if (who) {
    const rows = await q<{ kind: keyof typeof SHARE; at: Date; mine: boolean; near: boolean }>("select kind, at, visitor = $1 as mine, origin = $2 as near from uses where kind in ('read', 'question') and (visitor = $1 or origin = $2) and at > now() - interval '1 day' order by at", [who, from]);
    for (const kind of ["read", "question"] as const) {
      // A use counts for a day, so the next one is free a day after the one that has to drop out.
      const free = (on: "mine" | "near", most: number) => { const l = rows.filter((r) => r.kind === kind && r[on]); return l.length >= most ? +new Date(l[l.length - most].at) + 86_400_000 : 0; };
      const you = free("mine", SHARE[kind].visitor), net = free("near", SHARE[kind].origin);
      if (you || net) share[kind] = { until: new Date(Math.max(you, net)).toISOString(), whose: net > you ? "network" : "you", most: net > you ? SHARE[kind].origin : SHARE[kind].visitor };
    }
  }
  return { day: c.out ? new Date(c.next).toISOString() : null, ...share };
}
/** Counts one use, or throws when this visitor has had their share. On a laptop there is no share, only the day's limit. */
export async function takeShare(kind: keyof typeof SHARE): Promise<void> {
  if (await usedUpToday()) throw new DayError();
  const who = await visitor(); if (who === null) return;
  const from = await origin(), most = SHARE[kind];
  await tx(async (t) => {
    await t("select pg_advisory_xact_lock(727005, hashtext($1))", [from]);
    const [c] = await t<{ mine: number; near: number }>("select (count(*) filter (where visitor = $1))::int as mine, (count(*) filter (where origin = $2))::int as near from uses where kind = $3 and at > now() - interval '1 day'", [who, from, kind]);
    if (c.mine >= most.visitor || c.near >= most.origin) { const what = kind === "read" ? "agent reads" : "questions"; throw new QuotaError(`${c.mine >= most.visitor ? `You have used your ${most.visitor} ${what}` : `Your network has used its ${most.origin} ${what}`} for today. The free limit is shared, so everyone gets a part of it.`); }
    await t("insert into uses (kind, visitor, origin) values ($1,$2,$3)", [kind, who, from]);
  });
}
