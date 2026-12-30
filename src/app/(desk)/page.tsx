import Link from "next/link";
import { redirect } from "next/navigation";
import { KeepReading } from "@/components/keep-reading";
import { Keys } from "@/components/keys";
import { First, Rows } from "@/components/rows";
import { requireUser } from "@/lib/auth";
import { NAV, TODAY } from "@/lib/copy";
import { q } from "@/lib/db";
import { MAY_PREPARE, isClosed, type Action, type Role, type Status } from "@/lib/domain";
import { LIMITS } from "@/lib/guidelines";
import { BEFORE_DAYS, queueFor, urgency } from "@/lib/priority";
import { schedule, short } from "@/lib/schedule";
import { listSubmissions, type ListRow } from "@/lib/submissions";

export const metadata = { title: NAV.today };

/** Work is grouped by what this person can do with it now. */
const GROUPS: Partial<Record<Role, [string, (a: Action | undefined) => boolean][]>> = {
  assistant: [[TODAY.groups.ask, (a) => a === "ask_broker"], [TODAY.groups.clear, (a) => !!a && a !== "ask_broker"], [TODAY.groups.failed, (a) => !a]],
  underwriter: [[TODAY.groups.quote, (a) => a === "quote"], [TODAY.groups.refer, (a) => a === "refer"], [TODAY.groups.decline, (a) => a === "decline"], [TODAY.groups.loose, (a) => a === "ask_broker" || !a]],
};
const value = (s: ListRow) => schedule(s.result).reduce((n, b) => n + b.value, 0);

export default async function Today() {
  const user = await requireUser();
  if (user.role === "compliance") redirect("/records");
  const all = (await listSubmissions()).sort((a, b) => urgency(b).score - urgency(a).score);
  const is = (...s: Status[]) => all.filter((x) => s.includes(x.status));
  const mine = queueFor(user, all), [first, ...rest] = mine;
  const reading = all.filter((s) => (s.status === "new" && s.run_status !== "failed") || s.run_status === "running");
  const waiting = (user.role === "assistant" ? is("broker") : is("review", "broker")).filter((s) => !reading.includes(s));
  const next = MAY_PREPARE.includes(user.role) ? is("new").filter((s) => !s.run_status).map((s) => s.id) : [];

  const notes: Record<string, string> = {};
  if (user.role === "senior") for (const e of await q<{ submission_id: string; actor: string; payload: string }>("select submission_id, actor, payload from events where type = 'decided' order by idx")) {
    const p = JSON.parse(e.payload); if (p.decision === "refer") notes[e.submission_id] = `${e.actor}: "${p.reason}"`;
  }
  const title = !mine.length && reading.length ? TODAY.busy : TODAY.title(user.role, mine.length, first?.insured.split(" ")[0]);

  const open = all.filter((s) => !isClosed(s.status) && !s.first_response_at), late = open.filter((s) => urgency(s).late).length;
  const above = mine.filter((s) => value(s) > LIMITS.underwriterTiv).length;
  const groups = GROUPS[user.role]?.map(([label, fits]) => [label, rest.filter((s) => fits(s.run_status === "failed" ? undefined : s.result?.recommendation?.action))] as const) ?? [[TODAY.groups.senior, rest] as const];
  return (
    <div className="page">
      <KeepReading next={next} active={all.some((s) => s.run_status === "running")} /><Keys />
      <div className="head"><h1>{title}</h1>{user.role !== "senior" && <Link href="/submissions/new" className="btn">{TODAY.add}</Link>}</div>
      <div className="lead-row">
        {first ? <First s={first} verb={user.role === "assistant" ? TODAY.open : TODAY.decide} note={notes[first.id]} />
          : <div className="card first"><p className="muted">{reading.length ? TODAY.busyNote : TODAY.idle}</p></div>}
        <div className="card side-note">
          {user.role === "underwriter" ? <><p className="label">{TODAY.authority}</p><p className="big">{short(LIMITS.underwriterTiv)}</p><p className="muted">{above ? TODAY.above(above) : TODAY.within}</p></>
            : <><p className="label">{TODAY.clock}</p><p className="big">{open.length - late}<span> of {open.length}</span></p><div className="seg" aria-hidden>{open.map((s, i) => <i key={s.id} className={i < open.length - late ? "ok" : ""} />)}</div><p className="muted">{open.length ? TODAY.clockNote(BEFORE_DAYS) : TODAY.clockDone}</p></>}
        </div>
      </div>
      {groups.map(([label, rows]) => rows.length > 0 && <section key={label}><h2>{label} <span className="count">{rows.length}</span></h2><Rows rows={rows} notes={notes} /></section>)}
      {reading.length > 0 && <section><h2>{TODAY.reading} <span className="count">{reading.length}</span></h2><Rows rows={reading} quiet /></section>}
      {waiting.length > 0 && <section><h2>{user.role === "assistant" ? TODAY.withBroker : TODAY.withAssistants} <span className="count">{waiting.length}</span></h2><Rows rows={waiting} quiet /></section>}
      {mine.length > 1 && <p className="keys small muted"><kbd>J</kbd> <kbd>K</kbd> {TODAY.keys[0]} &nbsp; <kbd>Enter</kbd> {TODAY.keys[1]}</p>}
    </div>
  );
}
