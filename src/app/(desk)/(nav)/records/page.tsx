import { ListView } from "@/components/list-view";
import { requireUser } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { SHUT } from "@/lib/filters";
import { money } from "@/lib/format";
import { LIMITS } from "@/lib/guidelines";
import { getRecord } from "@/lib/submissions";

export const metadata = { title: "Decision records" };
export default async function Records({ searchParams }: { searchParams: Promise<{ show?: string; q?: string }> }) {
  const user = await requireUser(), { show = "", q = "" } = await searchParams, { rows, decided } = await getDesk(), key = SHUT[show] ? show : "decided";
  const changed = key === "changed" ? (await Promise.all(decided.map(async (r) => ((await getRecord(r.id)).check.ok ? "" : r.id)))).filter(Boolean) : [];
  return <ListView limit={money(LIMITS.underwriterTiv).replace(".0", "")} key={key + user.id + q} rows={rows} me={{ id: user.id, name: user.name, role: user.role }} show={key} start={q} changed={changed} />;
}
