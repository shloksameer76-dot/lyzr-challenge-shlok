import { redirect } from "next/navigation";
import { DeskPicker } from "@/components/desk-picker";
import { Mark } from "@/components/icons";
import { currentUser, needsPassword } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { ownDesks } from "@/lib/visitor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Who are you today?" };
const HOW = [["1. Read", "The agents read every document, and link each value to the line it came from."], ["2. Check", "Limits are checked against the appetite guide, and mismatches are shown."], ["3. Decide", "An underwriter quotes, declines or refers, and says why."], ["4. Record", "What was used, suggested and decided is kept for compliance."]];
/** The first page anyone sees. */
export default async function Start() {
  if (await currentUser()) redirect("/");
  // On a public link each visitor’s desk is set out when they choose who to be, so a passing robot leaves nothing behind.
  if (!ownDesks()) await getDesk();
  return <div className="screen" style={{ gridTemplateRows: "minmax(0,1fr)" }}><main className="st"><div><div className="brand"><Mark />CaseReady</div><h1>Every submission, read and checked before you open it.</h1><p className="lead">Agents read what the broker sent, compare the documents, check Tarnfield’s appetite guide and draft the email for anything missing. A person makes every decision.</p><h2>Who are you today?</h2><p className="mut" style={{ margin: "2px 0 14px" }}>New here? Start with Maya, where every submission arrives. You can change person at any time from the bar on top.</p>
    <DeskPicker password={needsPassword()} />
    <div className="how">{HOW.map(([a, b]) => <div key={a}><b>{a}</b><span className="mut sm">{b}</span></div>)}</div><p className="mut sm" style={{ marginTop: 28 }}>Tarnfield is fictional, and so is every business, broker and document here.</p></div></main></div>;
}
