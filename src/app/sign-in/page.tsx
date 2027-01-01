import { PROMISE } from "@/lib/copy";
import { redirect } from "next/navigation";
import { DeskPicker } from "@/components/desk-picker";
import { Brand } from "@/components/icons";
import { currentUser, needsPassword } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { ownDesks } from "@/lib/visitor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Choose a role" };
/** The first page anyone sees. */
export default async function Start() {
  if (await currentUser()) redirect("/");
  // On a public link each visitor’s desk is set out when they choose who to be, so a passing robot leaves nothing behind.
  if (!ownDesks()) await getDesk();
  return <div className="screen" style={{ gridTemplateRows: "minmax(0,1fr)" }}><main className="st"><div className="sea"><div><div className="brand"><Brand /></div><p className="promise">{PROMISE}</p><h1>AI agents prepare each insurance submission. A person decides.</h1><p className="lead">A submission is a broker’s request for insurance. In this demo, five people at an insurer called Tarnfield share the work on it, and you can try each role.</p><h2>Choose a role to start</h2><p className="mut" style={{ margin: "2px 0 0" }}>New here? Start with Maya. You can switch roles at any time in the bar at the top.</p></div></div>
    <div><DeskPicker password={needsPassword()} />
    <p className="mut sm">Tarnfield is fictional, and so is every business, broker and document here.</p></div></main></div>;
}
