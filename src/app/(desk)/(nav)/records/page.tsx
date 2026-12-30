import { ListView } from "@/components/list-view";
import { requireUser } from "@/lib/auth";
import { getDesk } from "@/lib/desk";

export const metadata = { title: "Decision records" };
export default async function Records() {
  const user = await requireUser(), { rows } = await getDesk();
  return <ListView key={user.id} rows={rows} me={{ id: user.id, name: user.name, role: user.role }} show="decided" records />;
}
