import { Suspense } from "react";
import { Side } from "@/components/side";
import { requireUser } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { needs } from "@/lib/view";

export default async function Nav({ children }: { children: React.ReactNode }) {
  const user = await requireUser(), { rows, open } = await getDesk();
  return <div className="app"><Suspense><Side name={user.name} title={user.title} open={open.length} mine={needs(user, rows).length} compliance={user.role === "compliance"} /></Suspense>{children}</div>;
}
