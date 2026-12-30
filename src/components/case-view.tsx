"use client";
/** One submission on one page: recommendation, what needs attention, the details, then the next step. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { askBrokerAction, decideAction, passOnAction, replyAction, sampleReplyAction, reopenAction, setFactAction, takeAction, undoFactAction, type Result } from "@/app/actions";
import { BROKER, CHECK, DECIDE, FILE, NAV, PASS, STAGE, waitingFor } from "@/lib/copy";
import { ACTION_LABEL, FACTS, FACT_KEYS, type Action, type AgentName, type Decision, type DocLine, type Fact, type FactKey, type RecordHit, type Role, type RunResult, type Status } from "@/lib/domain";
import { inPlaces, locations as locationsIn, longDate, docName, isSheet, nice, passage, sheetTables, placeName, plural, schedule, short, usd } from "@/lib/schedule";
import { FactEditor, startRead } from "./fact-editor";
import { Keys, typing } from "./keys";
import { KeepReading } from "./keep-reading";
import { ScheduleStrip } from "./schedule";
import { tooBig } from "./ui";

export type CaseProps = {
  s: { id: string; insured: string; subject: string; broker: string; contact: string; email: string; status: Status; statusText: string; received: string; waiting: string | null; entryRef: string | null; mine: boolean; why: string[] };
  docs: { id: string; ref: string; filename: string; lines: DocLine[] }[];
  run: { version: number; status: "running" | "done" | "failed"; stage: string | null; stale: boolean; error: string | null } | null;
  result: RunResult | null; records: RecordHit[];
  conflicts: { key: FactKey; location: number; facts: Fact[] }[]; missing: { key: FactKey; location: number }[];
  totals: { tiv: number; incurred: number; premium: number; ratio?: number; years: number };
  changes: string[]; unreadable: string[]; twins: { id: string; broker: string }[]; reopen: boolean; next: { id: string; insured: string } | null;
  history: { idx: number; summary: string; by: string; at: string; person: boolean }[];
  entry: Record<string, string>; rulesAllow: Action[];
  can: { prepare: boolean; decide: boolean; blocked: Record<Decision, string | null> };
  role: Role; sampleReply: boolean;
  decided: { summary: string; by: string; at: string; reason: string; differs: boolean } | null;
  asked: { at: string; by: string; body: string } | null;
};
type Target = { doc: string; line: number; at: number } | { record: string; at: number };
const STAGES: AgentName[] = ["intake", "verification", "risk", "triage"];

export function CaseView(p: CaseProps) {
  const router = useRouter();
  const [target, setTarget] = useState<Target | null>(null);
  const [edit, setEdit] = useState<{ key: FactKey; location: number; value?: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, start] = useTransition();
  const r = p.result, rec = r?.recommendation, running = p.run?.status === "running", failed = p.run?.status === "failed";
  const facts = r?.facts ?? [];

  const act = useCallback((fn: () => Promise<Result>, then?: () => void) => start(async () => { setNotice(""); const x = await fn(); if (x.error) setNotice(x.error); else then?.(); }), []);
  const read = useCallback(async (reread: boolean) => {
    setNotice("");
    const go = startRead(p.s.id, reread);
    setTimeout(() => router.refresh(), 700);
    setNotice((await go) ?? "");
    router.refresh();
  }, [p.s.id, router]);

  const place = useCallback((l: number) => (l ? placeName(facts, l) : ""), [facts]);

  /** Every source id leads somewhere: a line in a document, or an entry in our own records. */
  const cites = useMemo(() => {
    const m = new Map<string, { label: string; go: () => void }>();
    const name = (ref: string) => docName(p.docs.find((d) => d.ref === ref)?.filename ?? ref);
    for (const x of [...facts, ...(r?.losses ?? []), ...(r?.premiums ?? []), ...(r?.notes ?? [])]) {
      if ("enteredBy" in x && x.enteredBy) m.set(x.id, { label: `Entered by ${x.enteredBy.name}`, go: () => document.getElementById("details")?.scrollIntoView({ behavior: "smooth" }) });
      else m.set(x.id, { label: `${name(x.doc)}, line ${x.line}`, go: () => setTarget({ doc: x.doc, line: x.line, at: Date.now() }) });
    }
    for (const x of p.records) m.set(x.ref, { label: x.kind === "guideline" ? `Guide: ${x.title.toLowerCase()}` : { policy: "Our policy record", submission: "Our earlier submission", broker: "Our broker record", hazard: "Hazard data" }[x.kind], go: () => setTarget({ record: x.ref, at: Date.now() }) });
    return m;
  }, [facts, r, p.docs, p.records]);
  /** Findings, checks and risk factors are followed down to the documents beneath them. */
  const roots = useCallback((ids: string[], depth = 0): string[] => ids.flatMap((id) => {
    const inner = r?.findings.find((f) => f.id === id)?.sources ?? r?.risk.factors.find((f) => f.id === id)?.sources ?? (cites.has(id) ? undefined : r?.checks.find((c) => c.id === id)?.sources);
    return inner && depth < 3 ? roots(inner, depth + 1) : cites.has(id) ? [id] : [];
  }), [cites, r]);
  const Sources = ({ ids, max = 4 }: { ids: string[]; max?: number }) => {
    const seen = new Map<string, () => void>();
    for (const id of roots(ids)) { const c = cites.get(id)!; if (!seen.has(c.label)) seen.set(c.label, c.go); }
    const all = [...seen];
    if (!all.length) return null;
    return <span className="sources">{all.slice(0, max).map(([label, go]) => <button key={label} className="chip" onClick={go}>{label}</button>)}{all.length > max && <span className="small muted">and {all.length - max} more</span>}</span>;
  };

  const attention = (r?.checks ?? []).filter((c) => !["pass", "conflict"].includes(c.result) && c.id !== "G-01");
  const locations = locationsIn(facts), buildings = schedule(r), starts = facts.find((f) => f.key === "effective_date" && f.enteredBy) ?? facts.find((f) => f.key === "effective_date");
  const openCount = p.conflicts.length + p.missing.length + p.unreadable.length + p.twins.length + attention.length + (r?.findings.filter((f) => f.severity !== "info").length ?? 0);
  const verified = facts.filter((f) => !f.enteredBy && !f.verified).length;
  const toSettle = [...p.conflicts, ...p.missing], byHand = facts.filter((f) => f.enteredBy);
  const editor = (key: FactKey, location: number) => edit?.key === key && edit.location === location &&
    <FactEditor key={edit.value ?? ""} k={key} start={edit.value} busy={busy} cancel={() => setEdit(null)} save={(v, why) => act(() => setFactAction(p.s.id, key, location, v, why), () => { setEdit(null); if (toSettle.length === 1 && toSettle[0].key === key && toSettle[0].location === location) void read(false); })} />;

  const outlook = r && r.risk.factors.length > 0 && <section><h2>{FILE.outlook}</h2><p>{r.risk.summary}</p><ul className="factors">{r.risk.factors.map((f) => <li key={f.id} className={f.effect}><h3>{f.title} <span className="small muted">{f.effect === "raises" ? FILE.raises : FILE.lowers}</span></h3><p>{f.detail}</p><Sources ids={f.sources} /></li>)}</ul></section>;

  return (
    <div className={`case ${target ? "with-doc" : ""}`}>
      <KeepReading next={!p.run && p.can.prepare ? [p.s.id] : []} active={running} />
      <div className="case-main">
        <div className="crumb"><Link href="/">{p.role === "compliance" ? NAV.records : NAV.today}</Link>{p.next && <Link href={`/submissions/${p.next.id}`} className="next-file">Next: {p.next.insured} <kbd>N</kbd></Link>}</div><Keys next={p.next ? `/submissions/${p.next.id}` : undefined} />
        <header className="case-head">
          <div><h1>{p.s.insured}</h1><p className="muted">{p.s.contact}, {p.s.broker} · {p.s.id}</p>{(p.s.waiting || p.s.why.length > 0) && <p className="why">{[...(p.s.waiting ? [waitingFor(p.s.waiting)] : []), ...p.s.why].join(" · ")}</p>}</div>
          <div className="actions"><span className="status">{p.s.statusText}</span>{p.can.prepare && !p.s.mine && <button className="link" disabled={busy} onClick={() => act(() => takeAction(p.s.id))}>{FILE.take}</button>}{p.s.mine && <span className="muted small">{FILE.yours}</span>}<Link href={`/records/${p.s.id}`}>{FILE.record}</Link></div>
        </header>
        {buildings.length > 0 && <section className="sov">
          <p className="glance"><span><strong>{FILE.insured(short(p.totals.tiv), buildings.length)[0]}</strong>{FILE.insured("", buildings.length)[1]}</span>{(([a, b]) => <span><strong>{a}</strong>{b}</span>)(p.totals.years ? FILE.losses(r!.losses.length, p.totals.years) : FILE.noLosses)}{starts && <span>{FILE.starts}<strong>{longDate(starts.norm || starts.value)}</strong></span>}</p>
          <ScheduleStrip buildings={buildings} labels />
        </section>}
        {notice && <p className="error" role="alert">{notice}</p>}

        {p.decided && <section className="panel decided"><h2>{p.decided.summary}</h2><blockquote>{p.decided.reason}</blockquote><p className="muted small">{p.decided.by}. {p.decided.at}.{p.decided.differs && ` ${DECIDE.against}`}</p>{p.reopen && <Reopen busy={busy} go={(why) => act(() => reopenAction(p.s.id, why))} />}</section>}

        {(!p.run || running) && <section className="panel" aria-live="polite"><h2>{FILE.reading}</h2><ol className="stages">{STAGES.map((n) => { const at = STAGES.indexOf((p.run?.stage as AgentName) ?? "intake"), i = STAGES.indexOf(n); return <li key={n} className={i < at ? "done" : i === at ? "now" : ""}>{STAGE[n]}</li>; })}</ol><p className="muted small">{FILE.readingNote}</p></section>}
        {failed && <section className="panel warn"><h2>{FILE.failed}</h2><p>{p.run!.error}</p>{p.can.prepare && <button className="btn primary" onClick={() => read(!facts.length)}>{FILE.again}</button>}</section>}
        {p.run?.status === "done" && p.run.stale && <section className="panel warn"><h2>{FILE.stale}</h2><p>{FILE.staleNote}</p>{p.can.prepare && <button className="btn primary" onClick={() => read(p.docs.some((d) => d.filename === "Broker's reply") && !facts.some((f) => f.enteredBy))}>{FILE.update}</button>}</section>}

        {p.changes.length > 0 && p.run?.status === "done" && !p.decided && <section className="panel changed"><p className="label">{FILE.changed}</p><ul className="reasons">{p.changes.map((c) => <li key={c}>{c}</li>)}</ul></section>}

        {rec && p.run?.status === "done" && (
          <section className={`panel rec ${p.run.stale ? "old" : ""}`}>
            <p className="eyebrow">{FILE.recommended} <span className={`tag t-${rec.action}`}>{ACTION_LABEL[rec.action]}</span></p>
            <h2>{rec.headline}</h2>
            <p>{rec.summary}</p>
            <ul className="reasons">{rec.reasons.map((x, i) => <li key={i}>{x.text} {x.unsupported ? <span className="small warn-text">{FILE.noSource}</span> : <Sources ids={x.sources} max={3} />}</li>)}</ul>
            {rec.counterpoints.length > 0 && <><h3>{FILE.against}</h3><ul className="reasons">{rec.counterpoints.map((x, i) => <li key={i}>{x.text} <Sources ids={x.sources} max={3} /></li>)}</ul></>}
            {rec.conditions.length > 0 && <><h3>{FILE.conditions}</h3><ul className="reasons">{rec.conditions.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
            {rec.adjusted && <p className="small muted">The agent first suggested: {ACTION_LABEL[rec.adjusted.from].toLowerCase()}. The appetite guide does not allow that here ({rec.adjusted.why}).</p>}
            <p className="small muted">{FILE.basis(p.docs.length, verified)}</p>
          </section>
        )}

        {r && (facts.length > 0 || p.unreadable.length > 0) && <section>
          <h2>{openCount ? FILE.open : FILE.none} {openCount > 0 && <span className="count">{openCount}</span>}</h2>
          {!openCount && <p className="muted">{FILE.noneNote}</p>}
          <ul className="issues">
            {p.twins.map((t) => <li key={t.id} className="serious"><h3>{FILE.twin(t.broker)}</h3><p>{FILE.twinNote}</p><Link href={`/submissions/${t.id}`}>{FILE.openTwin}</Link></li>)}
            {p.unreadable.map((u) => <li key={u}><h3>{FILE.unreadable(u)}</h3><p>{FILE.unreadableNote}</p></li>)}
            {p.conflicts.map((c) => <li key={c.key + c.location}>
              <h3>{FILE.conflict(c.location ? FACTS[c.key].label.toLowerCase() : FACTS[c.key].label, cap(place(c.location)))}</h3>
              <div className="versus">{c.facts.map((f) => <button key={f.id} className="quote" onClick={() => cites.get(f.id)?.go()}><strong>{f.value}</strong><Passage p={p} f={f} /><span className="small muted">{docName(p.docs.find((d) => d.ref === f.doc)?.filename ?? "")}, line {f.line}</span></button>)}</div>
              {p.can.prepare && !running && (editor(c.key, c.location) || <div className="actions">{c.facts.filter((f, i) => c.facts.findIndex((x) => x.norm === f.norm) === i).map((f) => <button key={f.id} className="btn" onClick={() => setEdit({ key: c.key, location: c.location, value: f.value })}>{FILE.use(short_(f.value))}</button>)}<button className="link" onClick={() => setEdit({ key: c.key, location: c.location })}>{FILE.other}</button></div>)}
            </li>)}
            {p.missing.map((m) => <li key={m.key + m.location}>
              <h3>{FILE.missing(m.location ? FACTS[m.key].label.toLowerCase() : FACTS[m.key].label, cap(place(m.location)))}</h3>
              {p.can.prepare && !running && (editor(m.key, m.location) || <button className="link" onClick={() => setEdit(m)}>{FILE.add}</button>)}
            </li>)}
            {r.findings.filter((f) => f.severity !== "info").map((f) => <li key={f.id} className={f.severity}><h3>{f.title}</h3><p>{f.detail}</p><Sources ids={f.sources} /></li>)}
            {attention.map((c, i) => <li key={c.id + i} className={c.result === "decline" ? "serious" : ""}><h3>{c.title} <span className="small muted">{CHECK[c.result]}</span></h3><p>{inPlaces(c.detail, facts)}</p><Sources ids={[...c.sources, c.id]} /></li>)}
          </ul>
          {byHand.length > 0 && !p.decided && <><p className="label by-hand">{FILE.byHand}</p><ul className="plain settled">{byHand.map((f) => <li key={f.id}><span><strong>{f.location ? `${cap(place(f.location))}: ${FACTS[f.key].label.toLowerCase()}` : FACTS[f.key].label}</strong> {pretty(f)}</span><span className="muted">{f.enteredBy!.reason}</span>{p.can.prepare && !running && ["review", "broker"].includes(p.s.status) && <button className="link" disabled={busy} onClick={() => act(() => undoFactAction(p.s.id, f.key, f.location))}>{FILE.undo}</button>}</li>)}</ul></>}
        </section>}

        {p.can.decide && outlook}
        {!running && p.run && <NextStep p={p} busy={busy} act={act} read={read} openCount={openCount} />}

        {facts.length > 0 && <section id="details">
          <h2>{FILE.details}</h2>
          <p className="muted">{FILE.detailsNote}</p>
          <FactGrid keys={FACT_KEYS.filter((k) => !FACTS[k].perLocation)} {...{ facts, cites, editor, setEdit }} editable={p.can.prepare && !running} />
          <SovTable {...{ locations, place, facts, cites, editor, setEdit }} editable={p.can.prepare && !running} />
          <h3>{FILE.losses_}</h3>
          <p>{p.totals.years ? `${FILE.losses(r!.losses.length, p.totals.years).join("")}${r!.losses.length ? `, ${usd(p.totals.incurred)} incurred` : ""}.${p.totals.ratio !== undefined ? ` Loss ratio ${Math.round(p.totals.ratio * 100)}%.` : ""}` : `${FILE.noLosses.join("")}.`}</p>
          {r!.losses.length > 0 && <table><thead><tr><th>Date</th><th>Loss</th><th>Line</th><th className="num">Incurred</th></tr></thead><tbody>{r!.losses.map((l) => <tr key={l.id}><td>{longDate(l.date)}</td><td><button className="value" onClick={() => cites.get(l.id)?.go()}>{l.description}</button>{!l.verified && <span className="small warn-text"> Check this</span>}</td><td>{l.line_of_business}</td><td className="num">{usd(l.incurred)}</td></tr>)}</tbody></table>}
        </section>}

        {!p.can.decide && outlook}

        {r && r.checks.length > 0 && <details className="more"><summary>{FILE.checks} ({r.checks.length})</summary><ul className="plain">{r.checks.map((c, i) => <li key={c.id + i}><button className="value" onClick={() => setTarget({ record: c.id, at: Date.now() })}>{c.title}</button> <span className={c.result === "pass" ? "muted" : "warn-text"}>{CHECK[c.result]}</span><br /><span className="muted">{inPlaces(c.detail, facts)}</span></li>)}</ul></details>}
        {r && (r.notes.length > 0 || r.findings.some((f) => f.severity === "info")) && <details className="more"><summary>{FILE.notes}</summary><ul className="plain">{r.findings.filter((f) => f.severity === "info").map((f) => <li key={f.id}>{f.title}. {f.detail} <Sources ids={f.sources} /></li>)}{r.notes.map((n) => <li key={n.id}>{n.text} <Sources ids={[n.id]} /></li>)}</ul></details>}


        <details className="more"><summary>{FILE.history} ({p.history.length})</summary><ol className="timeline short">{p.history.map((e) => <li key={e.idx} className={e.person ? "human" : "machine"}><p>{e.summary}</p><p className="small muted">{e.by} · {e.at}</p></li>)}</ol><p><Link href={`/records/${p.s.id}`}>{FILE.record}</Link></p></details>
        <section><h2>{FILE.documents}</h2><ul className="plain docs">{p.docs.map((d) => <li key={d.id}><button className="value" onClick={() => setTarget({ doc: d.ref, line: 0, at: Date.now() })}>{docName(d.filename)}</button> <a className="small" href={`/api/documents/${d.id}`}>Download</a></li>)}</ul></section>
      </div>
      {target && <Viewer p={p} target={target} setTarget={setTarget} />}
    </div>
  );
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type CellProps = { facts: Fact[]; cites: Map<string, { go: () => void }>; editor: (k: FactKey, l: number) => React.ReactNode; setEdit: (e: { key: FactKey; location: number }) => void; editable: boolean };
const pretty = (f: Fact) => { const t = FACTS[f.key].type; return t === "money" && f.norm ? usd(Number(f.norm)) : t === "date" && f.norm ? longDate(f.norm) : f.key === "area_sqft" && f.norm ? Number(f.norm).toLocaleString("en-US") : f.value; };

/** One detail: every different value found for it, each a link to its source, or the one a person entered. */
function Detail({ k, location, facts, cites, setEdit, editable }: CellProps & { k: FactKey; location: number }) {
  const all = facts.filter((f) => f.key === k && f.location === location), person = all.find((f) => f.enteredBy);
  const show = person ? [person] : all.filter((f, i) => all.findIndex((x) => x.norm === f.norm && (x.norm || x.value === f.value)) === i);
  return <>
    {show.map((f) => <span key={f.id} className="fact">{f.enteredBy ? <span title={f.enteredBy.reason}>{pretty(f)} <span className="small muted">from {f.enteredBy.name}</span></span> : <button className={`value ${show.length > 1 && FACTS[k].type !== "text" ? "clash" : ""}`} onClick={() => cites.get(f.id)?.go()}>{pretty(f)}</button>}{!f.verified && <span className="small warn-text" title={f.problem}> Check this</span>}</span>)}
    {!show.length && (FACTS[k].required ? <span className="warn-text">Missing</span> : <span className="muted">Not stated</span>)}
    {editable && <button className="link small edit" aria-label={`${show.length ? "Change" : "Add"} ${FACTS[k].label.toLowerCase()}`} onClick={() => setEdit({ key: k, location })}>{show.length ? "Change" : "Add"}</button>}
  </>;
}
function FactGrid({ keys, ...c }: CellProps & { keys: FactKey[] }) {
  return <dl className="facts">{keys.filter((k) => FACTS[k].required || c.facts.some((f) => f.key === k)).map((k) => <div key={k}><dt>{FACTS[k].label}</dt><dd><Detail k={k} location={0} {...c} />{c.editor(k, 0)}</dd></div>)}</dl>;
}
/** The schedule of values, laid out the way underwriters already read one: a column for each building. */
function SovTable({ locations, place, ...c }: CellProps & { locations: number[]; place: (l: number) => string }) {
  const keys = FACT_KEYS.filter((k) => FACTS[k].perLocation && (FACTS[k].required || c.facts.some((f) => f.key === k)));
  if (!locations.length) return null;
  return <div className="scroll"><table className="sov-table"><thead><tr><th scope="col">{FILE.sov}</th>{locations.map((l) => <th key={l} scope="col">{cap(place(l))}</th>)}</tr></thead>
    <tbody>{keys.map((k) => { const open = locations.map((l) => c.editor(k, l)).find(Boolean); return <Fragment key={k}><tr><th scope="row">{FACTS[k].label}</th>{locations.map((l) => <td key={l}><Detail k={k} location={l} {...c} /></td>)}</tr>{open && <tr><td colSpan={locations.length + 1}>{open}</td></tr>}</Fragment>; })}</tbody></table></div>;
}
function Passage({ p, f }: { p: CaseProps; f: Fact }) {
  const d = p.docs.find((x) => x.ref === f.doc), x = passage(d?.lines, f, isSheet(d?.filename ?? ""));
  return <span className="passage">{x.before}<mark>{x.hit}</mark>{x.after}</span>;
}

const short_ = (v: string) => v.split(/[,.;]/)[0];
function NextStep({ p, busy, act, read, openCount }: { p: CaseProps; busy: boolean; act: (fn: () => Promise<Result>, then?: () => void) => void; read: (reread: boolean) => void; openCount: number }) {
  const rec = p.result?.recommendation, ready = p.run?.status === "done" && !p.run.stale && !!rec;
  const [subject, setSubject] = useState(rec?.broker_email.subject ?? ""), [body, setBody] = useState(rec?.broker_email.body ?? "");
  const draft = useRef(rec?.broker_email.body);
  useEffect(() => { if (rec && rec.broker_email.body !== draft.current) { draft.current = rec.broker_email.body; setSubject(rec.broker_email.subject); setBody(rec.broker_email.body); } }, [rec]);
  const [choice, setChoice] = useState<Decision | null>(null), [reason, setReason] = useState(""), [writing, setWriting] = useState(false), [fileError, setFileError] = useState("");
  const canDecide = p.can.decide && ready, blocked = p.can.blocked, senior = p.role === "senior";
  useEffect(() => {
    if (!canDecide) return;
    const on = (e: KeyboardEvent) => {
      const d = ({ q: "quote", d: "decline", r: "refer" } as Record<string, Decision>)[e.key.toLowerCase()];
      if (!d || typing(e) || blocked[d] || (d === "refer" && senior)) return;
      e.preventDefault(); setChoice(d); document.getElementById("decision")?.scrollIntoView({ block: "center", behavior: "smooth" }); document.getElementById("why")?.focus({ preventScroll: true });
    };
    addEventListener("keydown", on); return () => removeEventListener("keydown", on);
  }, [canDecide, blocked, senior]);
  const goesWith = (p.result?.checks ?? []).filter((c) => c.result !== "pass" && c.id !== "G-01");
  const status = p.s.status, first = p.s.contact.split(" ")[0];
  const failed = p.run?.status === "failed";
  const showEmail = p.can.prepare && status !== "broker" && status !== "referred" && ((rec?.questions.length ?? 0) > 0 || writing || p.unreadable.length > 0);
  const bar = canDecide ? { id: "decision", text: DECIDE.bar(openCount), action: DECIDE.barAction }
    : p.can.prepare && status === "broker" ? { id: "reply", text: BROKER.barWaiting(first), action: BROKER.barReply }
    : ready && showEmail && rec!.action === "ask_broker" ? { id: "ask-broker", text: BROKER.bar(rec!.questions.length, first), action: BROKER.barAction }
    : ready && p.can.prepare && status === "review" ? { id: "pass-on", text: PASS.bar(openCount), action: PASS.barAction } : null;
  return (
    <>
      {bar && <NextBar {...bar} />}
      {status === "broker" && <section className="panel" id="reply"><h2>{BROKER.waiting(first)}</h2>{p.asked && <><p className="muted">{BROKER.asked(p.asked.by, p.asked.at)}</p><details><summary>{BROKER.read}</summary><p className="pre">{p.asked.body}</p></details></>}
        {p.can.prepare && <><form className="stack" action={(f) => { const big = tooBig(f); setFileError(big); if (!big) act(() => replyAction(p.s.id, f), () => read(true)); }}><label className="field"><span>{BROKER.reply}</span><textarea name="body" rows={4} maxLength={8000} /></label><label className="field"><span>{BROKER.files}</span><input type="file" name="files" multiple accept=".pdf,.xlsx,.csv,.txt,.eml" /></label>{fileError && <p className="error">{fileError}</p>}<div className="actions"><button className="btn primary" disabled={busy}>{BROKER.addReply}</button>{p.sampleReply && <button type="button" className="btn" disabled={busy} onClick={() => act(() => sampleReplyAction(p.s.id), () => read(true))}>{BROKER.sample}</button>}</div></form></>}
      </section>}

      {showEmail && (ready || failed) && <section className="panel" id="ask-broker"><h2>{BROKER.title(first, rec?.questions.length ?? 0)}</h2><p className="muted">{BROKER.note}</p>
        {!!rec?.questions.length && <ul className="reasons">{rec!.questions.map((x, i) => <li key={i}>{x.question} <span className="muted">{x.why}{x.blocks_decision ? ` ${BROKER.needed}` : ""}</span></li>)}</ul>}
        <label className="field"><span>{BROKER.subject}</span><input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} /></label>
        <label className="field"><span>{BROKER.message}</span><textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} maxLength={6000} /></label>
        <div className="actions"><button className={`btn ${rec?.action === "ask_broker" ? "primary" : ""}`} disabled={busy} onClick={() => act(() => askBrokerAction(p.s.id, subject, body))}>{BROKER.send(first)}</button><span className="small muted">{BROKER.demo}</span></div>
      </section>}
      {p.can.prepare && (ready || failed) && !showEmail && status !== "broker" && status !== "referred" && <p><button className="link" onClick={() => setWriting(true)}>{BROKER.write(first)}</button></p>}

      {p.can.prepare && ready && (status === "review" || status === "broker") && <section className="panel" id="pass-on"><h2>{PASS.title}</h2><p className="muted">{PASS.note(openCount)}</p><details open={rec!.action !== "ask_broker"}><summary>{PASS.fields}</summary>
        <dl className="facts">{Object.entries(p.entry).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{longDate(v) || <span className="warn-text">Missing</span>}</dd></div>)}</dl></details>
        <button className={`btn ${rec!.action !== "ask_broker" ? "primary" : ""}`} disabled={busy} onClick={() => act(() => passOnAction(p.s.id))}>{PASS.action}</button></section>}

      {p.can.decide && ready && <section className="panel" id="decision"><h2>{DECIDE.title}</h2>
        <fieldset className="choices"><legend className="sr">Choose one</legend>{(["quote", "decline", "refer"] as Decision[]).filter((d) => !(d === "refer" && p.role === "senior")).map((d) => { const no = p.can.blocked[d]; return <label key={d} className={`choice ${no ? "off" : ""}`}><input type="radio" name="decision" disabled={!!no} checked={choice === d} onChange={() => setChoice(d)} /><span><strong>{ACTION_LABEL[d]}</strong>{!no && <kbd>{d[0].toUpperCase()}</kbd>}<span className="small muted">{no ?? DECIDE.hint[d]}</span></span></label>; })}</fieldset>
        {choice === "refer" && goesWith.length > 0 && <div className="goes"><p className="label">{DECIDE.goes}</p><ul className="reasons">{goesWith.map((c, i) => <li key={i}>{c.title}: {inPlaces(c.detail, p.result!.facts)}</li>)}</ul></div>}
        <label className="field"><span>{choice && choice !== rec!.action ? DECIDE.differs : DECIDE.why}</span><textarea id="why" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} placeholder={DECIDE.placeholder} /></label>
        <button className="btn primary" disabled={busy || !choice || reason.trim().length < 15} onClick={() => act(() => decideAction(p.s.id, choice!, reason, p.run!.version))}>{choice ? DECIDE.go[choice](p.s.insured) : DECIDE.pick}</button>
      </section>}
    </>
  );
}

function Reopen({ busy, go }: { busy: boolean; go: (why: string) => void }) {
  const [on, setOn] = useState(false), [why, setWhy] = useState("");
  if (!on) return <p><button className="link" onClick={() => setOn(true)}>{FILE.reopen}</button></p>;
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); go(why); }}><label className="field"><span>{FILE.reopenWhy}</span><textarea autoFocus required minLength={15} maxLength={2000} rows={3} value={why} onChange={(e) => setWhy(e.target.value)} /></label><div className="actions"><button className="btn" disabled={busy || why.trim().length < 15}>{FILE.reopen}</button><span className="small muted">{FILE.reopenNote}</span></div></form>;
}

function Viewer({ p, target, setTarget }: { p: CaseProps; target: Target; setTarget: (t: Target | null) => void }) {
  const at = useRef<HTMLElement>(null), line = "line" in target ? target.line : 0, box = useRef<HTMLElement>(null);
  useEffect(() => { at.current?.scrollIntoView({ block: "center", behavior: "smooth" }); if (!at.current) box.current?.scrollTo({ top: 0 }); }, [target]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") setTarget(null); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [setTarget]);
  const doc = "doc" in target ? p.docs.find((d) => d.ref === target.doc) : undefined, rec = "record" in target ? p.records.find((r) => r.ref === target.record) : undefined;
  return (
    <aside className="viewer" ref={box} aria-label="Source">
      <header><strong>{doc ? docName(doc.filename) : (rec?.title ?? "Source")}</strong><button className="link" onClick={() => setTarget(null)}>Close</button></header>
      {doc && <><div className="tabs">{p.docs.map((d) => <button key={d.id} aria-pressed={d.ref === doc.ref} onClick={() => setTarget({ doc: d.ref, line: 0, at: Date.now() })}>{docName(d.filename)}</button>)}</div>
        {!doc.lines.length ? <p className="recbody">{FILE.noText}</p> : isSheet(doc.filename) ? <Sheet lines={doc.lines} on={line} mark={at} /> : <ol className="lines">{doc.lines.map((l) => <li key={l.n} ref={l.n === line ? at as React.RefObject<HTMLLIElement> : undefined} className={l.n === line ? "on" : ""}><span className="n">{l.n}</span><span>{l.text}</span></li>)}</ol>}</>}
      {rec && <div className="recbody"><p className="muted small">{rec.kind === "guideline" ? "From the appetite guide" : rec.kind === "hazard" ? "From the hazard service" : "From the policy system"} · {rec.ref}</p><p>{rec.body}</p></div>}
    </aside>
  );
}

/** A spreadsheet shown as one, turned on its side when it is wide so that every cell keeps its heading. */
function Sheet({ lines, on, mark }: { lines: DocLine[]; on: number; mark: React.RefObject<HTMLElement | null> }) {
  return <div className="sheet">{sheetTables(lines).map((t, i) => t.heading && t.heading.length > 5
    ? t.rows.map((row) => <dl key={row.n} ref={row.n === on ? mark as React.RefObject<HTMLDListElement> : undefined} className={row.n === on ? "on" : ""}><p className="label">Line {row.n}</p>{t.heading!.map((h, j) => <div key={h}><dt>{h}</dt><dd>{nice(row.cells[j] ?? "") || <span className="warn-text">Blank</span>}</dd></div>)}</dl>)
    : <table key={i}>{t.heading && <thead><tr><th>Line</th>{t.heading.map((h) => <th key={h}>{h}</th>)}</tr></thead>}<tbody>{t.rows.map((row) => <tr key={row.n} ref={row.n === on ? mark as React.RefObject<HTMLTableRowElement> : undefined} className={row.n === on ? "on" : ""}><td className="muted">{row.n}</td>{row.cells.map((c, j) => <td key={j}>{nice(c)}</td>)}</tr>)}</tbody></table>)}</div>;
}
/** Always in reach: the one thing to do next on this file. It steps aside once that part of the page is on screen. */
function NextBar({ id, text, action }: { id: string; text: string; action: string }) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = document.getElementById(id); if (!el) return;
    const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "0px 0px -80px 0px" }); o.observe(el); return () => o.disconnect();
  }, [id]);
  return <div className={`next-bar ${near ? "away" : ""}`} aria-hidden={near}><p>{text}</p><button className="btn primary" tabIndex={near ? -1 : 0} onClick={() => document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "smooth" })}>{action}</button></div>;
}
