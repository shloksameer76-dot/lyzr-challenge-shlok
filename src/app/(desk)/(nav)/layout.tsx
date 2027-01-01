import { Suspense } from "react";
import { Side } from "@/components/side";
import { requireUser } from "@/lib/auth";
import { Top } from "@/components/top";
import { getFigures, getDesk } from "@/lib/desk";
import { needs } from "@/lib/view";

export default async function Nav({ children }: { children: React.ReactNode }) {
  const user = await requireUser(), { rows } = await getDesk(), F = await getFigures(), assistant = user.role !== "compliance";
  return <div className="app"><Suspense><Side role={user.role} name={user.name} title={user.title} open={F.open.length} mine={assistant ? needs(user, rows).length : 0} brokers={F.held("broker").length} unread={F.unread.length} waiting={F.policy.waiting.length} compliance={!assistant} /></Suspense><Top>{children}</Top></div>;
}
