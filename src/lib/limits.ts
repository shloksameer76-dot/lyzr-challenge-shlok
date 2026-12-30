/** Keeps the product inside the Gemini project's quota. Counted in the database, so it holds across server instances. */
import { q, tx } from "./db";

export const RPM = Number(process.env.GEMINI_RPM ?? 10);
export const RPD = Number(process.env.GEMINI_RPD ?? 400);
export class QuotaError extends Error {}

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
      if (c.day >= RPD) throw new QuotaError("Today's limit for agent runs has been reached. It resets at midnight Pacific time.");
      if (c.minute < RPM) { await t("insert into model_calls (at) values (now())"); return 0; }
      return Math.max(500, new Date(c.oldest!).getTime() + 60_500 - Date.now());
    });
    if (!wait) return;
    if (Date.now() + wait > until) throw new QuotaError("The agents are busy. Try again in a minute.");
    await onWait?.(wait);
    await new Promise((r) => setTimeout(r, wait));
  }
}
export async function usageToday() {
  const [c] = await q<{ day: number }>(`select count(*)::int as day from model_calls where at >= ${DAY}`);
  return { used: c.day, limit: RPD };
}
