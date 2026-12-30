import Link from "next/link";
import { cookies } from "next/headers";
import { KeepReading } from "@/components/keep-reading";
import { Keys } from "@/components/keys";
import { headline } from "@/components/rows";
import { Seen } from "@/components/seen";
import { TopFile } from "@/components/top-file";
import { WaitLine } from "@/components/wait-line";
import { requireUser } from "@/lib/auth";
import { NAV, RECORDS, TODAY, waitingFor } from "@/lib/copy";
import { q } from "@/lib/db";
import { ACTION_LABEL, MAY_PREPARE, isClosed, type Action, type Decision } from "@/lib/domain";
import { ago, queueFor, urgency, waiting, workingDays } from "@/lib/priority";
import { getDocs, getRecord, listSubmissions } from "@/lib/submissions";

export const metadata = { title: NAV.today };
type Ev = { submission_id: string; at: string; actor: string; role: string; type: string; payload: string; insured: string };
const SAY: Record<string, (e: Ev) => string> = {
  received: () => "New submission", passed_on: () => "Passed to underwriting", broker_asked: () => "Broker asked for more", reply_added: () => "Broker replied",
  decided: (e) => ({ quote: "Quoted", decline: "Declined", refer: "Referred" })[JSON.parse(e.payload).decision as Decision],
};
const short = (name: string) => name.split(" ").slice(0, name.length > 18 ? 1 : 2).join(" ");

/** The desk: one file open on top, the rest behind it in order. */
export default async function Today({ searchParams }: { searchParams: Promise<{ file?: string; sent?: string }> }) {
  const user = await requireUser(), { file, sent: sentId } = await searchParams, all = await listSubmissions();
  const events = await q<Ev>(`select e.submission_id, e.at, e.actor, e.role, e.type, case when e.type = 'decided' then e.payload else '{}' end as payload, s.insured from events e join submissions s on s.id = e.submission_id where e.type in ('received','passed_on','broker_asked','reply_added','decided') order by e.at desc limit 200`);
  const key = `seen_${user.id}`, left = Number((await cookies()).get(key)?.value) || Date.now() - 86_400_000;
  const since = events.filter((e) => Date.parse(e.at) > left && e.actor !== user.name && !(e.type === "received" && Date.parse(e.at) < Date.now() - 3_600_000)).filter((e, i, a) => a.findIndex((x) => x.submission_id === e.submission_id) === i && e.type !== "received");
  if (user.role === "compliance") return <Audit events={events} ids={all.map((s) => s.id)} />;

  const mine = queueFor(user, all), top = mine.find((s) => s.id === file) ?? all.find((s) => s.id === file && s.status === "review" && s.run_status === "running" && user.role === "assistant") ?? mine[0], behind = mine.filter((s) => s !== top);
  const reading = all.filter((s) => (s.status === "new" && s.run_status !== "failed") || s.run_status === "running");
  const next = MAY_PREPARE.includes(user.role) ? all.filter((s) => s.status === "new" && !s.run_status).map((s) => s.id) : [];
  const line = all.filter((s) => !isClosed(s.status) && !s.first_response_at).map((s) => ({ id: s.id, name: short(s.insured), days: workingDays(new Date(s.received_at), new Date()), said: waitingFor(waiting(s)!), mine: mine.includes(s) }));
  const docs = top ? Object.fromEntries((await getDocs(top.id)).map((d) => [d.ref, d.filename])) : {};
  const gone = all.find((s) => s.id === sentId && s.status === "broker");
  const sent = top && events.find((e) => e.type === "decided" && e.submission_id === top.id);
  return (
    <div className="page desk-page">
      <KeepReading next={next} active={all.some((s) => s.run_status === "running")} /><Seen name={key} />
      <Keys files={mine.map((s) => s.id)} current={top?.id} />
      <div className="head"><h1>{!mine.length && reading.length ? TODAY.busy : TODAY.title(user.role, mine.length, (mine[0]?.insured ?? "").split(" ")[0])}</h1><Link href="/submissions/new" className="btn">{TODAY.add}</Link></div>
      {gone && <p className="seal ok" role="status">{TODAY.sent(gone.insured, gone.contact.split(" ")[0])}</p>}
      <WaitLine files={line} current={top?.id} />
      {top ? <TopFile key={top.id} s={top} role={user.role} docs={docs} referral={sent ? { by: sent.actor, reason: JSON.parse(sent.payload).reason } : undefined} />
        : <p className="muted lead">{reading.length ? TODAY.busyNote : TODAY.idle}</p>}
      <div className="under">
        {behind.length > 0 && <section><p className="label">{TODAY.behind}</p><ul className="stack-list">{behind.map((s) => <li key={s.id}><Link href={`/?file=${s.id}`} scroll={false}><strong>{s.insured}</strong><span>{headline(s)}</span><span className={urgency(s).late ? "late" : "muted"}>{waiting(s) ?? ago(s.received_at)}</span></Link></li>)}</ul></section>}
        {since.length > 0 && <section><p className="label">{TODAY.since}</p><ul className="since">{since.slice(0, 5).map((e) => <li key={e.submission_id}><Link href={`/submissions/${e.submission_id}`}><strong>{e.insured}</strong></Link> <span className="muted">{SAY[e.type](e)}{e.role !== "system" ? `, ${e.actor.split(" ")[0]}` : ""}</span></li>)}</ul></section>}
      </div>
      {mine.length > 1 && <p className="keys small muted"><kbd>J</kbd> {TODAY.keys[0]} &nbsp; <kbd>Enter</kbd> {TODAY.keys[1]}</p>}
    </div>
  );
}

/** Compliance starts from the latest decision a person made against the recommendation. */
async function Audit({ events, ids }: { events: Ev[]; ids: string[] }) {
  const decided = events.filter((e) => e.type === "decided").map((e) => ({ ...e, p: JSON.parse(e.payload) as { decision: Decision; recommended: Action; reason: string; differs: boolean } }));
  const top = decided.find((e) => e.p.differs) ?? decided[0], rest = decided.filter((e) => e !== top);
  const ok = (await Promise.all(ids.map(async (id) => (await getRecord(id)).check.ok))).every(Boolean);
  return (
    <div className="page desk-page">
      <div className="head"><h1>{RECORDS.audit(decided.filter((e) => e.p.differs).length, decided.length)}</h1><Link href="/records" className="btn">{RECORDS.all}</Link></div>
      <p className={`seal ${ok ? "ok" : "bad"}`}>{ok ? RECORDS.sealed(ids.length) : RECORDS.brokenSome}</p>
      {top && <article className="top-file"><header><div><p className="label">{top.p.differs ? TODAY.latestAgainst : TODAY.latest}</p><h2><Link href={`/records/${top.submission_id}`}>{top.insured}</Link></h2></div><p className="stamp">{ago(top.at)}<span className="muted">{top.actor}</span></p></header>
        <div className="top-work"><div className="moved"><span><span className="label">{TODAY.saw}</span><b className={`tag t-${top.p.recommended}`}>{ACTION_LABEL[top.p.recommended]}</b></span><i aria-hidden /><span><span className="label">{TODAY.did}</span><b className={`tag t-${top.p.decision}`}>{ACTION_LABEL[top.p.decision]}</b></span></div>
          <blockquote className="call">“{top.p.reason}”</blockquote><div className="actions"><Link href={`/records/${top.submission_id}`} className="btn primary">{TODAY.check}</Link></div></div></article>}
      {rest.length > 0 && <div className="under"><section><p className="label">{TODAY.behind}</p><ul className="stack-list">{rest.slice(0, 8).map((e) => <li key={e.submission_id + e.at}><Link href={`/records/${e.submission_id}`}><strong>{e.insured}</strong><span>{e.p.reason}</span><span className="muted">{ACTION_LABEL[e.p.decision]}</span></Link></li>)}</ul></section></div>}
    </div>
  );
}
