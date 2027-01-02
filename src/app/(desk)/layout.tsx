import { switchAction } from "@/app/actions";
import { Desk, StartOver } from "@/components/desk";
import { Ic } from "@/components/icons";
import { LimitBar, LimitsProvider } from "@/components/limits";
import { Plain } from "@/components/plain";
import { requireUser } from "@/lib/auth";
import { agentWork, getDesk, hasReply } from "@/lib/desk";
import { USERS } from "@/lib/domain";
import { sampleMode } from "@/lib/gemini";
import { limitsNow } from "@/lib/limits";
import { UserError } from "@/lib/submissions";
import { nextStep } from "@/lib/view";
import { policySystemData } from "@/standins/policy-system";

export const dynamic = "force-dynamic";
/** The strip on top belongs to the demo: it lets one person see the work of all five. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(), desk = await getDesk().catch((e) => { if (e instanceof UserError) return e.message; throw e; });
  // A desk that could not be set out says why, and is not mistaken for a database that is asleep.
  if (typeof desk === "string") return <Plain title="No desk could be opened"><p>{desk}</p></Plain>;
  const { subs, rows } = desk, work = agentWork(subs);
  const next = nextStep(user, rows);
  // Without a key only the samples can be shown. Anything else waits, and its page says why.
  const unread = subs.filter((s) => s.status === "new" && !s.run_status && (s.sample || !sampleMode())).map((s) => ({ id: s.id, key: s.id })), quiet = subs.filter((s) => s.run_status === "running" && s.run_quiet).map((s) => ({ id: s.id, key: `${s.id} ${s.run_resumed}` })), limits = sampleMode() ? null : await limitsNow(), out = !!limits?.day;
  return <LimitsProvider now={limits}><div className="screen">
    <a href="#main" className="skip">Skip to content</a>
    <div><nav className="strip" aria-label="Demo controls"><span className={`note ${work.live && !out ? "live" : ""}`}>{sampleMode() ? "Sample data. The agents aren’t live yet." : out ? "The agents are resting until their limit is back." : work.mixed ? "The agents are live now. Start over to have them read the samples." : "Sample data. The agents are live."}</span><i /><span>Viewing as</span>
      {USERS.map((u) => <form key={u.id} action={switchAction.bind(null, u.id, "/")}><button className={`p ${u.id === user.id ? "on" : ""}`} title={u.title} aria-pressed={u.id === user.id}>{u.name.split(" ")[0]}</button></form>)}<StartOver />
      <form action={switchAction.bind(null, next.who, next.path)}><button className="nx">Next: {next.text}<Ic n="arrow-right" s={13} /></button></form></nav><LimitBar /></div>
    {children}
    <Desk who={user.id} next={[...unread, ...quiet]} active={subs.some((s) => s.run_status === "running")} replies={subs.filter((s) => s.status === "broker" && !s.replied_at && hasReply(s)).map((s) => ({ id: s.id, from: s.contact }))} brokers={policySystemData.brokers.map((b) => b.name)} />
  </div></LimitsProvider>;
}
