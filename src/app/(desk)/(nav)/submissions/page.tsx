import { redirect } from "next/navigation";
import { ListView } from "@/components/list-view";
import { requireUser } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { SHUT } from "@/lib/filters";

export const metadata = { title: "Submissions" };
export default async function Submissions({ searchParams }: { searchParams: Promise<{ show?: string; q?: string }> }) {
  const user = await requireUser(), { show = "", q = "" } = await searchParams, { rows } = await getDesk(), key = show === "mine" && user.role === "compliance" ? "read" : show;
  // Decided submissions live in one place, Decision records.
  if (SHUT[key]) redirect(`/records?show=${key}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  return <ListView key={show + user.id + q} rows={rows} me={{ id: user.id, name: user.name, role: user.role }} show={show} start={q} />;
}
