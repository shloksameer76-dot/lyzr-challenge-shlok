import { q } from "@/lib/db";
import { modelsHere, sampleMode } from "@/lib/gemini";
import { usedUpToday } from "@/lib/limits";

export const dynamic = "force-dynamic";
type Health = { ok: boolean; at: string; database: string; storageMb: number | null; agents: string; models: Record<string, string> };
let last: { until: number; said: Promise<Health> } | undefined;
/** Whether the demo still works: the database answers, and Google still accepts the key and offers the models. It asks no agent anything, so it costs none of the day's limit. */
async function look(): Promise<Health> {
  const [db, models] = await Promise.all([q<{ mb: number }>("select (pg_database_size(current_database()) / 1000000)::int as mb").then(async ([r]) => ({ mb: r.mb, out: await usedUpToday() })).catch(() => null), sampleMode() ? {} as Record<string, string> : modelsHere()]);
  const some = Object.values(models).includes("ok"), agents = sampleMode() ? "no key" : !some ? "not available" : db?.out ? "today's free limit is used up" : "ok";
  return { ok: !!db && some, at: new Date().toISOString(), database: db ? "ok" : "not available", storageMb: db?.mb ?? null, agents, models };
}
export async function GET() {
  // Kept for five minutes, so nobody can use it to keep the database awake or to trouble Google.
  if (!last || last.until < Date.now()) last = { until: Date.now() + 5 * 60_000, said: look() };
  const said = await last.said;
  return Response.json(said, { status: said.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
