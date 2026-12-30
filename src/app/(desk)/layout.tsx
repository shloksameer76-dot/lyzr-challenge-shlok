import { switchAction } from "@/app/actions";
import { Desk, StartOver } from "@/components/desk";
import { Ic } from "@/components/icons";
import { requireUser } from "@/lib/auth";
import { INGRID, MAYA, ROB, SAMUEL, agentWork, getDesk, hasReply } from "@/lib/desk";
import { USERS } from "@/lib/domain";
import { sampleMode } from "@/lib/gemini";
import { usedUpToday } from "@/lib/limits";
import { policySystemData } from "@/standins/policy-system";

export const dynamic = "force-dynamic";
/** The strip on top belongs to the demo: it lets one person see the work of all four. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(), { subs, rows } = await getDesk(), work = agentWork(subs);
  const story = subs.find((s) => s.sample === "delmar-print-works"), d = story && rows.find((r) => r.id === story.id), file = `/submissions/${story?.id}`;
  const next: [who: string, path: string, text: string] = !d ? [MAYA.id, "/", "Home"]
    : d.reading || d.stale ? [MAYA.id, file, "The agents are reading Delmar"] : d.asks ? [MAYA.id, `${file}?tab=emails`, `Check the email to ${d.first} about Delmar`] : d.status === "broker" ? [MAYA.id, `${file}?tab=emails`, `${d.first}’s reply is on its way`]
    : d.settle ? [MAYA.id, file, "Settle Akron’s sprinklers"] : d.status === "review" ? [MAYA.id, file, "Pass Delmar to Rob"] : d.status === "underwriter" ? [ROB.id, file, "As Rob, decide what to do with Delmar"] : d.status === "referred" ? [INGRID.id, file, "As Ingrid, decide on Delmar"]
    : d.decided && !d.decided.read ? [SAMUEL.id, `/records/${d.id}`, "As Samuel, read Delmar’s record"] : [MAYA.id, "/", "You have seen the whole path"];
  // Without a key only the samples can be shown. Anything else waits, and its page says why.
  const unread = subs.filter((s) => s.status === "new" && !s.run_status && (s.sample || !sampleMode())).map((s) => ({ id: s.id, key: s.id })), quiet = subs.filter((s) => s.run_status === "running" && s.run_quiet).map((s) => ({ id: s.id, key: `${s.id} ${s.run_resumed}` })), out = !sampleMode() && (await usedUpToday());
  return <div className="screen">
    <a href="#main" className="skip">Skip to content</a>
    <nav className="strip" aria-label="Demo controls"><span className={`note ${work.live && !out ? "live" : ""}`}>{sampleMode() ? "Sample data. The agents aren’t live yet." : out ? "Today’s free agent limit is used up. Saved reads still work." : work.mixed ? "The agents are live now. Start over to have them read the samples." : "Sample data. The agents are live."}</span><i />
      {USERS.map((u) => <form key={u.id} action={switchAction.bind(null, u.id, "/")}><button className={`p ${u.id === user.id ? "on" : ""}`}>{u.name.split(" ")[0]}</button></form>)}<StartOver />
      <form action={switchAction.bind(null, next[0], next[1])}><button className="nx">Next: {next[2]}<Ic n="arrow-right" s={13} /></button></form></nav>
    {children}
    <Desk who={user.id} next={[...unread, ...quiet]} active={subs.some((s) => s.run_status === "running")} replies={subs.filter((s) => s.status === "broker" && !s.replied_at && hasReply(s)).map((s) => ({ id: s.id, from: s.contact }))} brokers={policySystemData.brokers.map((b) => b.name)} />
  </div>;
}
