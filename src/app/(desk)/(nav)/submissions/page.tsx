import { ListView } from "@/components/list-view";
import { requireUser } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { getRecord } from "@/lib/submissions";

export const metadata = { title: "Submissions" };
export default async function Submissions({ searchParams }: { searchParams: Promise<{ show?: string; q?: string }> }) {
  const user = await requireUser(), { show = "", q = "" } = await searchParams, { rows, decided } = await getDesk();
  const changed = show === "changed" ? (await Promise.all(decided.map(async (r) => ((await getRecord(r.id)).check.ok ? "" : r.id)))).filter(Boolean) : [];
  return <ListView key={show + user.id + q} rows={rows} me={{ id: user.id, name: user.name, role: user.role }} show={show} start={q} changed={changed} />;
}
