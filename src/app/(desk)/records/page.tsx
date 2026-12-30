import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { NAV, RECORDS } from "@/lib/copy";
import { q } from "@/lib/db";
import { ACTION_LABEL, type Action, type Decision } from "@/lib/domain";
import { BEFORE_DAYS, when, workingDays } from "@/lib/priority";
import { getRecord, listSubmissions } from "@/lib/submissions";

export const metadata = { title: NAV.records };
type Row = { submission_id: string; insured: string; broker: string; at: string; actor: string; role: string; payload: string };
export default async function Records({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  const user = await requireUser(), audit = user.role === "compliance";
  const { q: term = "", show = "" } = await searchParams;
  const rows = (await q<Row>("select e.*, s.insured, s.broker from events e join submissions s on s.id = e.submission_id where e.type = 'decided' order by e.at desc"))
    .map((r) => ({ ...r, p: JSON.parse(r.payload) as { decision: Decision; reason: string; recommended: Action; differs: boolean } }));
  const answered = await q<{ received_at: Date; first_response_at: Date }>("select received_at, first_response_at from submissions where first_response_at is not null");
  const waits = answered.map((a) => workingDays(new Date(a.received_at), new Date(a.first_response_at))).sort((a, b) => a - b);
  const median = waits.length ? waits[Math.floor((waits.length - 1) / 2)] : undefined;
  const differs = rows.filter((r) => r.p.differs);
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  const ids = audit ? (await listSubmissions()).map((s) => s.id) : [];
  const broken = (await Promise.all(ids.map(async (id) => ({ id, ok: (await getRecord(id)).check.ok })))).filter((r) => !r.ok);
  const list = (show === "differs" ? differs : audit && !term ? [...differs, ...rows.filter((r) => !r.p.differs)] : rows).filter((r) => words.every((w) => `${r.submission_id} ${r.insured} ${r.broker} ${r.actor} ${r.p.reason}`.toLowerCase().includes(w)));
  return (
    <div className="page">
      <h1>{audit ? RECORDS.audit(differs.length, rows.length) : NAV.records}</h1>
      <p className="muted lead">{RECORDS.lead}</p>
      {audit && <p className={broken.length ? "seal bad" : "seal ok"}>{broken.length ? <>{RECORDS.broken}{broken.map((b) => <Link key={b.id} href={`/records/${b.id}`}>{b.id} </Link>)}</> : RECORDS.sealed(ids.length)}</p>}
      {median !== undefined && <p className="lead">{`Median first reply: ${median < 0.1 ? "under an hour" : `${median.toFixed(1)} working days`}. It used to average ${BEFORE_DAYS}.`}</p>}
      <form className="filters" role="search">
        <input name="q" defaultValue={term} placeholder={RECORDS.search} aria-label="Search records" />
        <select name="show" defaultValue={show} aria-label="Show"><option value="">{RECORDS.all}</option><option value="differs">{RECORDS.differs}</option></select>
        <button className="btn">Search</button>
      </form>
      {list.length ? <ul className="decisions">{list.map((r) => (
        <li key={r.submission_id + r.at}><Link href={`/records/${r.submission_id}`}>
          <span className="r-name"><strong>{r.insured}</strong><span className="muted">{r.broker}</span></span>
          <span className="r-line">{r.p.reason}<span className="muted r-why">{r.actor}, {r.role} · {when(r.at)}</span></span>
          <span className="r-tag"><span className={`tag t-${r.p.decision}`}>{ACTION_LABEL[r.p.decision]}</span>{r.p.differs && <span className="small muted">Recommended: {ACTION_LABEL[r.p.recommended].toLowerCase()}</span>}</span>
        </Link></li>))}</ul>
        : <p className="empty">{rows.length ? RECORDS.none : RECORDS.empty}</p>}
    </div>
  );
}
