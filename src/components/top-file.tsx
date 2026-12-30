import Link from "next/link";
import { FILE, TODAY, WHY, waitingFor } from "@/lib/copy";
import { ACTION_LABEL, FACTS, type Role } from "@/lib/domain";
import { conflictsIn, missingFacts } from "@/lib/guidelines";
import { ago, urgency, waiting } from "@/lib/priority";
import { docName, inPlaces, longDate, placeName, schedule } from "@/lib/schedule";
import type { ListRow } from "@/lib/submissions";
import { Blockers, Reread, type Blocker } from "./blockers";
import { QuickSend } from "./quick-send";
import { headline } from "./rows";
import { ScheduleStrip } from "./schedule";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The file on top of the desk, opened at the one thing this person came to do. Decisions are made inside the file, next to the evidence. */
export function TopFile({ s, role, docs, referral }: { s: ListRow; role: Role; docs: Record<string, string>; referral?: { by: string; reason: string } }) {
  const r = s.result, rec = s.run_status === "done" && !s.stale ? r?.recommendation : null, facts = r?.facts ?? [], first = s.contact.split(" ")[0];
  const buildings = schedule(r), wait = waiting(s), u = urgency(s);
  const where = (l: number, what: string) => (l ? `${cap(placeName(facts, l))}: ${what.toLowerCase()}` : what);
  const running = s.run_status === "running";
  const blockers: Blocker[] = [
    ...conflictsIn(facts).map((c) => ({ key: c.key, location: c.location, label: where(c.location, FACTS[c.key].label), options: c.facts.filter((f, i) => c.facts.findIndex((x) => x.norm === f.norm) === i).map((f) => ({ value: f.value, doc: docName(docs[f.doc] ?? f.doc) })) })),
    ...missingFacts(facts).map((m) => ({ ...m, label: where(m.location, FACTS[m.key].label), options: [] })),
  ];
  const findings = (r?.findings ?? []).filter((f) => f.severity !== "info");
  const over = (r?.checks ?? []).filter((c) => c.result === "refer" || c.result === "decline");
  const href = `/submissions/${s.id}`;
  return (
    <article className="top-file" key={s.id}>
      <header>
        <div><h2><Link href={href}>{s.insured}</Link></h2><p className="muted">{s.contact}, {s.broker}</p></div>
        <p className={`stamp ${u.late ? "late" : ""}`}>{wait ? waitingFor(wait) : ago(s.received_at)}<span className="muted">{u.why.filter((w) => w !== WHY.late).join(" · ") || (s.effective_date ? `${FILE.starts}${longDate(s.effective_date)}` : "")}</span></p>
      </header>
      {buildings.length > 0 && <div className="top-sov"><ScheduleStrip buildings={buildings} labels /></div>}
      <div className="top-work">
        {role === "assistant" && <>
          <p className={`call ${running ? "pulse" : ""}`} aria-live="polite">{headline(s)}</p>
          {!running && s.run_status === "done" && blockers.length > 0 && <Blockers key={s.id + blockers.length} id={s.id} items={blockers} />}
          {rec && !blockers.length && (findings.length > 0 ? <><p className="label">{TODAY.concern}</p>{findings.slice(0, 1).map((f) => <div key={f.id}><strong>{f.title}</strong><p className="muted">{f.detail}</p></div>)}</> : <p className="muted">{TODAY.clear}</p>)}
          <div className="actions">{rec?.action === "ask_broker" && rec.broker_email.body ? <><QuickSend key={s.id} id={s.id} first={first} subject={rec.broker_email.subject} body={rec.broker_email.body} /><Link href={href} className="btn">{TODAY.open}</Link></> : s.run_status === "failed" || s.stale ? <>{!running && <Reread key={s.id} id={s.id} reread={s.run_status === "failed" && !facts.length} label={s.stale ? FILE.update : FILE.again} />}<Link href={href} className="btn">{TODAY.open}</Link></> : <Link href={href} className="btn primary">{TODAY.open}</Link>}</div>
        </>}
        {role === "underwriter" && <>
          <p className="call">{headline(s)}</p>
          {rec && <div className="sides"><div><p className="label">{FILE.recommended}: {ACTION_LABEL[rec.action]}</p><p>{rec.reasons[0]?.text}</p></div>{rec.counterpoints[0] && <div><p className="label">{FILE.against}</p><p>{rec.counterpoints[0].text}</p></div>}</div>}
          <div className="actions"><Link href={href} className="btn primary">{TODAY.decide}</Link></div>
        </>}
        {role === "senior" && <>
          {referral ? <blockquote className="call">“{referral.reason}”<footer className="muted">{TODAY.referral(referral.by)}</footer></blockquote> : <p className="call">{headline(s)}</p>}
          {over.length > 0 && <><p className="label">{TODAY.overLimit}</p><ul className="blockers">{over.map((c, i) => <li key={i}><strong>{c.title}</strong><span className="muted">{inPlaces(c.detail, facts)}</span></li>)}</ul></>}
          <div className="actions"><Link href={href} className="btn primary">{TODAY.decide}</Link></div>
        </>}
      </div>
    </article>
  );
}
