"use client";
/** One submission beside its documents. Every value leads to the line it was read from, and a person can correct any of them. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { askBrokerAction, decideAction, passOnAction, reopenAction, replyAction, useSampleReplyAction, sendAction, setAmountAction, setFactAction, switchAction, takeBackAction, goOnAction, undoFactAction, type Result } from "@/app/actions";
import { AGENT, CHECK } from "@/lib/copy";
import { FACTS, FACT_KEYS, type AgentName, type Decision, type DocLine, type Entered, type Fact, type FactKey, type RecordHit, type Role, type RunResult } from "@/lib/domain";
import { DONE, cap, count, dollars, monthDay } from "@/lib/format";
import { locations as sites, longDate, nice, placeName, sheetTables } from "@/lib/schedule";
import type { GuideRow, Row } from "@/lib/view";
import { say, startRead, ReadLive } from "./desk";
import { Ai, Ic } from "./icons";

type Doc = { id: string; ref: string; filename: string; name: string; lines: DocLine[] };
type Mail = { who: string; at: string; subject: string; body: string; files: { ref: string; name: string }[] };
export type FileProps = {
  row: Row; me: { id: string; name: string; role: Role }; start: { tab: "overview" | "emails" | "record"; src?: string; send?: boolean }; docs: Doc[];
  run: { version: number; status: "running" | "done" | "failed"; stage: string | null; stale: boolean; error: string | null; note: string | null } | null; noKey: boolean; goOn: boolean; again: boolean; live: boolean; saved: string | null; result: RunResult | null; records: RecordHit[];
  conflicts: { key: FactKey; location: number; facts: Fact[] }[]; missing: { key: FactKey; location: number }[]; guide: GuideRow[]; totals: { value: number; incurred: number; premium: number; years: number }; changes: string[]; twins: { id: string; broker: string }[];
  blocked: Record<Decision, string | null>; mail: Mail[]; log: { at: string; who: string; what: string; why: string; before: string }[]; referral: { by: string; reason: string } | null; sampleReply: boolean;
  /** A reply is on the file that no agent has read. */ unread: boolean; /** The sample reply can be used here. */ swap: boolean; /** Why the agents cannot be used at all for now. */ out: string | null;
  decided: { by: string; reason: string; act: Decision } | null; reopen: boolean; send: { fields: Record<string, string> } | null; sent: { ref: string; by: string; at: string } | null;
};
type Edit = { at: "strip" | "table" | "all"; key?: FactKey; location: number; item?: string; label: string; value: string };
type Hit = { doc: string; line: number; quote: string };
const PEOPLE = { u1: "Maya Ellison", u2: "Rob Castellan", u3: "Ingrid Vale" } as const;
const REC = { policy: "Our policy record", submission: "Our submission record", broker: "Our broker record", hazard: "Hazard service", guideline: "Appetite guide" };
const pretty = (f: Fact) => { const t = FACTS[f.key].type; return t === "money" && f.norm ? dollars(Number(f.norm)) : t === "date" && f.norm ? longDate(f.norm) : f.key === "area_sqft" && f.norm ? `${Number(f.norm).toLocaleString("en-US")} sq ft` : t === "sprinkler" && f.norm && f.value.length > 40 ? cap(f.norm) : f.value; };
const small = (v: string) => v.split(/[,.;]/)[0];

export function FileView(p: FileProps) {
  const { row, result: r, run, me } = p, router = useRouter(), id = row.id, facts = r?.facts ?? [], rec = run?.status === "done" ? r?.recommendation : null, first = row.first;
  const latest = p.docs.at(-1), begin = p.start.src ? find(p.start.src) : undefined;
  const [tab, setTab] = useState(p.start.tab), [doc, setDoc] = useState(begin?.doc ?? (row.replied && latest?.lines.length ? latest.ref : p.conflicts[0]?.facts[0]?.doc ?? p.docs[1]?.ref ?? "D0")), [hit, setHit] = useState<Hit | null>(begin ?? null), [zoom, setZoom] = useState(1);
  const [edit, setEdit] = useState<Edit | null>(null), [draft, setDraft] = useState<{ subject: string; body: string } | null>(null), [why, setWhy] = useState(""), [note, setNote] = useState(""), [sending, setSending] = useState(!!p.start.send && !!p.send && !p.sent), [again, setAgain] = useState(false), [reading, setReading] = useState(false), [stuck, setStuck] = useState(""), [busy, go] = useTransition();
  const paper = useRef<HTMLDivElement>(null), tabs = useRef<HTMLDivElement>(null), left = useRef<HTMLDivElement>(null);
  useEffect(() => { paper.current?.querySelector(".hl")?.scrollIntoView({ block: "center" }); if (!hit?.line) paper.current?.scrollTo({ top: 0 }); const on = tabs.current?.querySelector<HTMLElement>(".on"), box = tabs.current; if (on && box) box.scrollLeft = on.offsetLeft - box.offsetLeft - (box.clientWidth - on.offsetWidth) / 2; }, [hit, doc]);
  // When a reply has been read, show it.
  const seen = useRef(p.docs.length);
  useEffect(() => { if (p.docs.length > seen.current && latest) { setDoc(latest.ref); setHit(null); } seen.current = p.docs.length; }, [p.docs.length, latest]);

  const mine = row.holder === me.id, open = !p.decided, running = run?.status === "running" || (!run && !p.noKey) || reading, failed = !reading && (run?.status === "failed" || p.noKey), settled = run?.status === "done" && !running, canEdit = open && mine && settled;
  const act = (fn: () => Promise<Result>, then?: () => void) => go(async () => { const x = await fn(); if (x.error) say(x.error); else then?.(); });
  const read = async (reread = false, saved = false) => { setReading(true); setTimeout(() => router.refresh(), 600); const bad = await startRead(id, reread, saved); setReading(false); setStuck(bad ?? ""); router.refresh(); if (bad) say(bad); return bad; };
  const place = (l: number) => (l ? placeName(facts, l) : "");
  const label = (k: FactKey, l: number) => (l ? `${FACTS[k].label} at ${place(l)}` : FACTS[k].label);

  /* Where things came from */
  function find(x: string): Hit | undefined {
    if (/^[PSHBG]-/.test(x)) return { doc: x, line: 0, quote: "" };
    const at = /^(D\d+):(\d+)$/.exec(x); if (at) return { doc: at[1], line: Number(at[2]), quote: "" };
    const i = [...(p.result?.facts ?? []).filter((f) => !f.enteredBy), ...(p.result?.losses ?? []), ...(p.result?.premiums ?? []), ...(p.result?.notes ?? [])].find((y) => y.id === x);
    return i && { doc: i.doc, line: i.line, quote: i.quote };
  }
  const show = (h: Hit) => { setDoc(h.doc); setHit({ ...h }); };
  const nameOf = (ref: string) => p.docs.find((d) => d.ref === ref)?.name ?? REC[p.records.find((x) => x.ref === ref)?.kind ?? "policy"];
  /** Points and checks are followed down to the documents beneath them. */
  const roots = (ids: string[], depth = 0): string[] => ids.flatMap((x) => { const inner = depth < 3 ? (r?.findings.find((f) => f.id === x) ?? r?.risk.factors.find((f) => f.id === x))?.sources : undefined; return inner ? roots(inner, depth + 1) : find(x) && (p.docs.some((d) => d.ref === find(x)!.doc) || p.records.some((q) => q.ref === x)) ? [x] : []; });
  const Src = ({ ids }: { ids: string[] }) => { const once = new Map<string, Hit>(); for (const x of roots(ids)) { const h = find(x)!; if (!once.has(h.doc)) once.set(h.doc, h); } return <>{[...once.values()].slice(0, 5).map((h, i) => <Fragment key={h.doc}>{i > 0 && ", "}<button className="src" onClick={() => show(h)}>{nameOf(h.doc)}</button></Fragment>)}</>; };

  /* Correcting a value */
  const Fix = ({ e }: { e: Edit }) => canEdit ? <button className="fix" aria-label={`Change ${e.label}`} title={`Change ${e.label}`} onClick={() => setEdit(e)}><Ic n="pencil" s={13} /></button> : null;
  const Was = ({ by, was }: { by: Entered; was?: string }) => <span className="was" style={{ display: "block" }}>{(was ?? by.previous) && <s>{was ?? by.previous}</s>}Changed by {by.name.split(" ")[0]}</span>;
  const saveEdit = (value: string, reason: string) => { const e = edit!; act(() => (e.item ? setAmountAction(id, e.item, value, reason) : setFactAction(id, e.key!, e.location, value, reason)), () => { setEdit(null); say(`${cap(e.label)} was changed. The agents are checking again.`); void read(); }); };
  const undo = (f: Fact) => act(() => undoFactAction(id, f.key, f.location), () => { say("Taken back. The documents’ own value is used again."); void read(); });
  const editor = (at: Edit["at"]) => edit?.at === at && <Editor first={first} key={edit.label + (edit.item ?? "")} e={edit} busy={busy} save={saveEdit} cancel={() => setEdit(null)} />;
  const valuesOf = (k: FactKey, l: number) => { const all = facts.filter((f) => f.key === k && f.location === l && f.value.trim()), by = all.find((f) => f.enteredBy), docs = all.filter((f) => !f.enteredBy); return { by, docs, clash: !by && FACTS[k].type !== "text" && new Set(docs.filter((f) => f.verified).map((f) => f.norm).filter(Boolean)).size > 1, best: by ?? docs.find((f) => f.verified) ?? docs[0] }; };
  /** One value, as a link to its line. A changed value keeps the old one beside it. */
  const Value = ({ k, l, at, fmt = pretty }: { k: FactKey; l: number; at: Edit["at"]; fmt?: (f: Fact) => string }) => {
    const v = valuesOf(k, l), e: Edit = { at, key: k, location: l, label: label(k, l).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()), value: v.best?.value ?? "" };
    if (!v.best) return <>{FACTS[k].required ? <span className="red">Missing</span> : <span className="mut">Not stated</span>}<Fix e={e} /></>;
    if (v.clash) return <><button onClick={() => show(v.docs[0])}>Documents disagree</button><Fix e={e} /></>;
    return <>{v.by ? <span title={v.by.enteredBy!.reason}>{fmt(v.by)}<Was by={v.by.enteredBy!} was={v.docs[0] ? fmt(v.docs[0]) : undefined} /></span> : <button onClick={() => show(v.best!)}>{fmt(v.best)}</button>}{!v.by && !v.best.verified && <span className="red sm" title={v.best.problem} style={{ display: "block" }}>Not found in the document</span>}<Fix e={e} /></>;
  };

  /** Puts the sample reply on the file and has it read. A saved read stands in when Gemini cannot be used. */
  const useSample = () => act(() => useSampleReplyAction(id), () => { setStuck(""); say("The sample reply is on the file. The agents are reading it."); setTab("overview"); void read(); });

  /* Overview */
  const locs = sites(facts), start = valuesOf("effective_date", 0).best, asks = row.asks && mine, handled = p.conflicts.length > 0 && row.replied;
  const chosen = facts.filter((f) => f.enteredBy && valuesOf(f.key, f.location).docs.length > 1), findings = r?.findings ?? [];
  const passed = p.guide.filter((g) => g.result === "pass").length;
  const overview = <>
    {(running || failed) && <section><h2>{running ? "The agents are reading" : "The agents stopped"}</h2><Agents p={p} running={running} Src={Src} show={show} />{failed && mine && <div className="act" style={{ marginTop: 10 }}><button className="btn k" onClick={() => void read()} disabled={reading}>Try again</button><span className="mut sm">Your files are stored, and finished steps are not repeated.</span></div>}</section>}
    {r && facts.length > 0 && <>
      <div className="fl">
        <div>{<span>Insured value</span>}{p.totals.value ? <button className="v" onClick={() => { const f = facts.find((x) => x.key === "building_value" && !x.enteredBy); if (f) show(f); }}><Ai />{dollars(p.totals.value)}</button> : <span className="red" style={{ fontSize: "var(--t)" }}>Not supplied</span>}</div>
        <div><span>Cover starts</span>{start ? <button className="v" onClick={() => !start.enteredBy && show(start)}><Ai />{start.norm ? monthDay(start.norm) : start.value}</button> : <span className="red" style={{ fontSize: "var(--t)" }}>Missing</span>}<Fix e={{ at: "strip", key: "effective_date", location: 0, label: "the date cover starts", value: start?.norm ?? "" }} /></div>
        <div><span>Claims{p.totals.years ? `, ${count(p.totals.years, "year")}` : ""}</span>{r.losses.length ? <button className="v" onClick={() => show(r.losses[0])}><Ai />{r.losses.length}, for {dollars(p.totals.incurred)}</button> : p.totals.years ? <button className="v" onClick={() => show(r.premiums[0])}><Ai />None</button> : <span className="red" style={{ fontSize: "var(--t)" }}>Not supplied</span>}</div>
        <div><span>Broker</span><span className="v">{row.contact}</span></div>
      </div>{editor("strip")}
      {p.conflicts.map((c) => <Settle key={c.key + c.location} c={c} what={c.location ? `${place(c.location)}’s ${FACTS[c.key].label.toLowerCase()}` : FACTS[c.key].label.toLowerCase()} first={first} pick={canEdit && row.replied} busy={busy} Src={Src} ask={asks ? () => setTab("emails") : undefined}
        save={(v, reason) => act(() => setFactAction(id, c.key, c.location, v, reason), () => { say(`Recorded as ${small(v).toLowerCase()}. The agents are checking again.`); void read(); })} />)}
      {chosen.map((f) => { const others = valuesOf(f.key, f.location).docs; return <div className="set ok" key={f.id}><h2>{f.location ? `${cap(place(f.location))}’s ${FACTS[f.key].label.toLowerCase()}` : FACTS[f.key].label}: {small(pretty(f))}</h2><p>{f.enteredBy!.name} settled this. “{f.enteredBy!.reason}” {others.map((o, i) => <Fragment key={o.id}>{i ? ", " : "The documents say: "}{small(o.value)} (<button className="src" onClick={() => show(o)}>{nameOf(o.doc)}</button>)</Fragment>)}. All of it stays on the record.</p>{canEdit && row.status === "review" && <div className="act"><button className="lk" onClick={() => undo(f)} disabled={busy}>Change the answer</button></div>}</div>; })}
      {p.twins.map((t) => <div className="set" key={t.id}><h2>{t.broker} sent this business too</h2><p>No terms go out until a broker of record letter settles who represents the client. <Link className="src" href={`/submissions/${t.id}`}>Open the other file</Link></p></div>)}
      {(findings.length > 0 || p.changes.length > 0 || p.again) && <div><div className="hh"><h2><Ai flush />What the agents found</h2>{p.again && <ReadLive id={id} read={() => read(true)} />}</div>{r.saved && <p className="mut sm">Saved from a real Gemini run on {longDate(r.saved.readAt.slice(0, 10))}. Read it again live to watch the agents work.</p>}{p.changes.length > 0 && <div className="fd"><b>Changed since the last read</b><span>{p.changes.join(" ")}</span></div>}{findings.map((f) => <div className="fd" key={f.id}><b>{f.title}</b><span>{f.detail}</span><span className="sm"><Src ids={f.sources} /></span></div>)}</div>}
      {locs.length > 0 && <div><h2>{locs.length > 1 ? "Buildings" : "Building"}</h2><table className="bt"><tbody><tr><th />{locs.map((l) => <th key={l}>{cap(place(l))}</th>)}</tr>
        {([["Built", "year_built"], ["Construction", "construction"], ["Floor area", "area_sqft"], ["Roof", "roof_year"], ["Sprinklers", "sprinklers"]] as [string, FactKey][]).map(([t, k]) => <tr key={k}><th>{t}</th>{locs.map((l) => { const v = valuesOf(k, l); return <td key={l} className={`num ${!v.best || v.clash || (k === "sprinklers" && v.best.norm !== "full") ? "bad" : ""}`}><Value k={k} l={l} at="table" fmt={k === "sprinklers" ? (f) => small(f.value) : pretty} /></td>; })}</tr>)}
        <tr><th>Insured value</th>{locs.map((l) => <td className="num" key={l}>{dollars((["building_value", "contents_value", "bi_value"] as FactKey[]).reduce((n, k) => n + (Number(valuesOf(k, l).best?.norm) || 0), 0))}</td>)}</tr></tbody></table><div style={{ marginTop: edit?.at === "table" ? 10 : 0 }}>{editor("table")}</div></div>}
      {p.guide.length > 0 && <div><h2>Our appetite guide <span className="tag n">{passed} pass{passed < p.guide.length ? `, ${p.guide.length - passed} to look at` : ""}</span></h2><table className="ck"><tbody>{p.guide.map((g) => <tr key={g.id}><td className="mut" style={{ width: 150 }}>{g.title}</td><td>{g.text} <span className="sm"><Src ids={g.sources.slice(0, 8)} /></span></td><td><span className={`tag ${CHECK[g.result].tone}`}>{CHECK[g.result].word}</span></td></tr>)}</tbody></table></div>}
      {!!rec?.conditions.length && <div><h2>If it is quoted</h2>{rec.conditions.map((c) => <p key={c}>{c}</p>)}</div>}
      <details className="more" open={edit?.at === "all" || undefined}><summary>Everything the agents read <span className="tag n">{count(facts.length + r.losses.length + r.premiums.length, "value")}</span></summary>{editor("all")}
        {FACT_KEYS.filter((k) => !FACTS[k].perLocation).map((k) => <div className="vl" key={k}><span>{FACTS[k].label}</span><span><Value k={k} l={0} at="all" /></span><Where f={valuesOf(k, 0)} show={show} name={nameOf} /></div>)}
        {locs.flatMap((l) => FACT_KEYS.filter((k) => FACTS[k].perLocation).map((k) => <div className="vl" key={k + l}><span>{FACTS[k].label}, {place(l)}</span><span><Value k={k} l={l} at="all" /></span><Where f={valuesOf(k, l)} show={show} name={nameOf} /></div>))}
        {[...r.losses.map((x) => ({ x, t: `Claim, ${longDate(x.date)}`, n: x.incurred, more: `${x.description}, ` })), ...r.premiums.map((x) => ({ x, t: `Premium, ${x.period}`, n: x.amount, more: "" }))].map(({ x, t, n, more }) => <div className="vl" key={x.id}><span>{t}</span><span>{more}{dollars(n)}{x.enteredBy && <Was by={x.enteredBy} was={dollars(Number(x.enteredBy.previous))} />}<Fix e={{ at: "all", item: x.id, location: 0, label: t.replace(/^C/, "the c").replace(/^P/, "the p"), value: String(n) }} /></span><button className="src sm" onClick={() => show(x)}>{nameOf(x.doc)}, line {x.line}</button></div>)}
      </details>
      {settled && <details className="more"><summary>What each agent did</summary><p style={{ marginBottom: 6 }}><Link className="src" href={`/intelligence?id=${id}`}>Follow it step by step on Intelligence</Link></p><Agents p={p} running={false} Src={Src} show={show} /></details>}
    </>}
  </>;

  /* Emails */
  const letter = draft ?? { subject: rec?.broker_email.subject ?? "", body: rec?.broker_email.body ?? "" };
  const emails = <>
    {p.mail.map((m, i) => <div className="mail" key={i}><header><b>{m.who}</b><span className="mut sm">{m.at}</span></header>{m.subject && <b>{m.subject}</b>}{m.body && <p>{m.body}</p>}{m.files.length > 0 && <div className="sm">{m.files.map((f, j) => <Fragment key={f.ref}>{j > 0 && ", "}<button className="src" onClick={() => { setDoc(f.ref); setHit(null); }}>{f.name}</button></Fragment>)}</div>}</div>)}
    {asks ? <div className="mail"><header><b><Ai />Draft to {row.contact}</b><span className="mut sm">Edit anything before you send it</span></header><input aria-label="Subject" value={letter.subject} maxLength={200} onChange={(e) => setDraft({ ...letter, subject: e.target.value })} /><textarea aria-label="Message" value={letter.body} maxLength={6000} onChange={(e) => setDraft({ ...letter, body: e.target.value })} /></div> : row.asks && <p className="mut">A draft to {row.contact} is waiting for Maya to check it.</p>}
    {row.status === "broker" && (p.sampleReply ? <p className="mut pulse">{first}’s reply arrives in a few seconds.</p> : me.role !== "compliance" && <Reply first={first} busy={busy} out={p.out} sample={p.swap ? useSample : undefined} save={(f) => act(() => replyAction(id, f), () => { say("The reply is stored. The agents are reading it."); setTab("overview"); void read(); })} />)}
  </>;

  /* The next step */
  const decide = (d: Decision) => { if (why.trim().length < 15) { setNote("Write a short reason first. It goes on the record with your name."); document.getElementById("why")?.focus(); return; }
    act(() => decideAction(id, d, why, run!.version), () => { setWhy(""); setNote(""); say(d === "refer" ? `${row.insured} is with Ingrid.` : `${DONE[d]}. The record is complete.`, d === "refer" ? ["Continue as Ingrid", () => void switchAction("u3", `/submissions/${id}`)] : ["See it as Samuel", () => void switchAction("u4", `/records/${id}`)]); }); };
  /** The dark button is the step the agents suggest, when it is open. */
  const main = (d: Decision) => `btn ${rec?.action === d && !p.blocked[d] ? "k" : ""}`;
  const Line = ({ children, end }: { children: React.ReactNode; end?: React.ReactNode }) => <div className="act"><span style={{ flex: 1 }}>{children}</span>{end}</div>;
  const other = row.holder && row.holder !== "broker" ? row.holder : null, suggestion = rec ? { quote: "quote", decline: "decline", refer: "refer to Ingrid Vale", ask_broker: `ask ${first}` }[rec.action] : "";
  const useSaved = p.saved && <button className="btn" disabled={reading} onClick={() => void read(false, true)}>Use the saved run from {p.saved}</button>;
  const swap = p.swap && p.unread && <button className="btn k" disabled={busy || reading} onClick={useSample}>Use the sample reply</button>;
  const without = p.goOn && <button className="btn" disabled={busy || reading} onClick={() => act(() => goOnAction(id), () => { setStuck(""); say("The guide was applied again, without the agents."); })}>Go on without the agents</button>;
  const foot = p.decided ? <><Line end={<>{p.send && !p.sent && <button className="btn k" onClick={() => setSending(true)}>Check and send to policy system</button>}<Link className={`btn ${p.send && !p.sent ? "" : "k"}`} href={`/records/${id}`}>Open the record</Link></>}><b>{DONE[p.decided.act]} by {p.decided.by}.</b> “{p.decided.reason}”</Line>
      <div className="act"><span className="mut sm" style={{ flex: 1 }}>{p.sent ? `Sent to the policy system as ${p.sent.ref} by ${p.sent.by}, ${p.sent.at}. Simulated.` : p.send ? "Not in the policy system yet." : ""}</span>{p.reopen && !again && <button className="lk sm" onClick={() => setAgain(true)}>Reopen it</button>}</div>
      {again && <div className="act"><textarea aria-label="Why reopen it" placeholder="Why reopen it? The first decision stays on the record." value={why} onChange={(e) => setWhy(e.target.value)} autoFocus /><button className="btn" disabled={busy || why.trim().length < 15} onClick={() => act(() => reopenAction(id, why), () => { setAgain(false); setWhy(""); })}>Reopen</button><button className="lk" onClick={() => setAgain(false)}>Cancel</button></div>}</>
    : p.noKey ? <Line end={mine && <>{useSaved}<button className="btn k" onClick={() => void read()} disabled={reading}>Try again</button></>}><b>Your files are stored, but not read yet.</b> The agents need a Gemini key on the server.</Line>
    : running ? <Line end={<Link className="btn" href="/">Back to Home</Link>}><b>The agents are working on it.</b> You can leave this page, and they carry on.</Line>
    : failed ? <Line end={mine && <>{useSaved || swap || without}<button className="btn k" onClick={() => void read()}>Try again</button></>}><b>The agents stopped.</b> {run?.error}</Line>
    : row.status === "broker" ? <Line end={p.sampleReply ? <Link className="btn" href="/">Back to Home</Link> : <button className="btn k" onClick={() => setTab("emails")}>Add the reply</button>}><b>{me.role === "assistant" ? "Your" : "Maya’s"} email went to {row.contact}.</b> {p.sampleReply ? "The agents read the reply as soon as it arrives." : "Add the reply here when it comes, and the agents will read it."}</Line>
    : !mine && other ? <Line end={<>{me.role === "assistant" && other === "u2" && <button className="lk" disabled={busy} onClick={() => act(() => takeBackAction(id), () => say("It is back with you."))}>Take it back</button>}<button className="btn" onClick={() => void switchAction(other, `/submissions/${id}`)}>Continue as {PEOPLE[other].split(" ")[0]}</button></>}><b>With {PEOPLE[other]}.</b> {me.role === "compliance" ? "You can read everything here, but not change it." : "Only they can move it on."}</Line>
    : run?.stale && p.unread && (stuck || p.out) ? <Line end={<>{swap}<button className={p.swap ? "btn" : "btn k"} onClick={() => void read()}>Try again</button></>}><b>{first}’s reply is kept, but it hasn’t been read.</b> {stuck || p.out}{p.swap ? " You can go on with the sample reply, which has a saved read. Yours stays on the record." : ""}</Line>
    : run?.stale ? <Line end={<>{stuck && without}<button className="btn k" onClick={() => void read()}>Check again</button></>}><b>Something changed since the agents last looked.</b> {stuck || "The suggestion is out of date."}</Line>
    : me.role === "assistant" ? asks ? tab === "emails" ? <Line end={<button className="btn k" disabled={busy} onClick={() => act(() => askBrokerAction(id, letter.subject, letter.body), () => { setDraft(null); say(`Sent to ${row.contact}. This is a demo, so no email really left.`); })}>Approve and send to {first}</button>}><span className="mut sm">This is a demo, so no email really leaves it.</span></Line>
          : <Line end={<><button className="lk" disabled={busy} onClick={pass}>Pass on as it is</button><button className="btn k" onClick={() => { setTab("emails"); left.current?.scrollTo({ top: 0 }); }}>Check the email</button></>}><Ai /><b>Agents suggest asking {first}.</b> {row.gap.n ? `${row.gap.title}.` : rec?.headline}</Line>
        : <Line end={<button className="btn k" disabled={busy || handled} onClick={pass}>Pass to Rob Castellan</button>}>{handled ? <><b>{p.conflicts.length === 1 ? "One answer" : `${p.conflicts.length} answers`} to settle first.</b> Choose which document is right.</> : <><b>{row.gap.n ? "Something is still missing." : "Everything is here."}</b> The agents suggest: {suggestion}.{r?.unchecked ? " They have not looked at the last change." : ""}</>}</Line>
    : <>{p.referral && <div><b>{p.referral.by.split(" ")[0]} referred this to you.</b> “{p.referral.reason}”</div>}<div className="act"><Ai flush /><span style={{ flex: 1 }}>{p.referral && rec?.action === "refer" ? <><b>It turns on this:</b> {p.guide.filter((g) => g.result === "refer").slice(0, 3).map((g) => g.text).join(" ") || row.why}{rec.conditions[0] ? ` If you quote, the agents suggest this condition: ${rec.conditions[0]}` : rec.counterpoints[0] ? ` On the other side: ${rec.counterpoints[0].text}` : ""}</> : <><b>Agents suggest: {suggestion}.</b> {row.why}</>}{rec?.adjusted ? ` The agent first said ${rec.adjusted.from.replace("_", " ")}, and our guide does not allow that.` : ""}{r?.unchecked ? " The agents have not looked at the last change." : ""}</span></div>
      <div className="act"><textarea id="why" aria-label="Your reason" placeholder="Your reason, for the record" value={why} maxLength={2000} onChange={(e) => { setWhy(e.target.value); setNote(""); }} /><button className={main("quote")} disabled={busy || !!p.blocked.quote} onClick={() => decide("quote")}>Quote</button><button className={main("decline")} disabled={busy || !!p.blocked.decline} onClick={() => decide("decline")}>Decline</button>{me.role === "underwriter" && <button className={main("refer")} disabled={busy || !!p.blocked.refer} onClick={() => decide("refer")}>Refer to Ingrid Vale</button>}</div>
      <div className="act"><span className={note ? "red sm" : "mut sm"} style={{ flex: 1 }} role="status">{note || (p.blocked.quote ? `You can’t quote this one. ${p.blocked.quote}` : "Write a reason, then choose. Your name and reason go on the record.")}</span><button className="lk sm" onClick={() => { setWhy(rec?.reasons.map((x) => x.text).slice(0, 2).join(" ") ?? ""); document.getElementById("why")?.focus(); }}>Start from the agents’ reason</button></div></>;
  function pass() { act(() => passOnAction(id), () => say(`${row.insured} is with Rob.`, ["Continue as Rob", () => void switchAction("u2", `/submissions/${id}`)])); }

  const state = p.decided ? DONE[p.decided.act].toLowerCase() : running ? "being read" : failed ? "reading stopped" : row.holder === "broker" ? "waiting for the broker" : mine ? (me.role === "assistant" ? "needs you" : "for your decision") : `with ${other ? PEOPLE[other].split(" ")[0] : ""}`;
  const d = p.docs.find((x) => x.ref === doc), record = d ? undefined : p.records.find((x) => x.ref === doc);
  return <div className="two"><section className="l"><div className="hd"><div><span className="mut"><Link className="src" style={{ color: "inherit" }} href="/">Home</Link> / <Link className="src" style={{ color: "inherit" }} href="/submissions">Submissions</Link>, {state}</span><h1>{row.insured}</h1></div><span className={`${row.late ? "red" : "mut"} sm`}>{open && row.holder !== "broker" ? `${row.broker} has waited ${row.waited}` : ""}</span></div>
      <div className="tabs" role="tablist">{([["overview", "Overview", 0], ["emails", "Emails", p.mail.length + (row.asks ? 1 : 0)], ["record", "Record", p.log.length]] as const).map(([t, n, c]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => { setTab(t); left.current?.scrollTo({ top: 0 }); }}>{n}{c > 0 && <span>{c}</span>}</button>)}</div>
      <div className="b" ref={left} id="main">{tab === "emails" ? emails : tab === "record" ? <div>{p.log.map((e, i) => <div className="tm" key={i}><span className="mut sm">{e.at}</span><span><b>{e.who}</b><br />{e.what}{e.before && <span className="mut"> (was {e.before})</span>}{e.why && <><br /><span className="mut">“{e.why}”</span></>}</span></div>)}</div> : overview}</div><div className="foot">{foot}</div></section>
    <section className="rt" style={{ "--z": zoom } as React.CSSProperties}><div className="tabs" ref={tabs}>{record && <button className="on">{REC[record.kind]}</button>}{p.docs.map((x) => <button key={x.ref} className={x.ref === doc ? "on" : ""} onClick={() => { setDoc(x.ref); setHit(null); }}>{x.name}</button>)}</div>
      <div className="pp" ref={paper}><div className="paper">{record ? <><h3>{REC[record.kind]}, {record.ref}</h3><p className="hl">{record.title}</p>{record.body.split(/(?<=\.) /).map((t, i) => <p key={i}>{t}</p>)}</> : d && <Paper d={d} hit={hit?.doc === d.ref ? hit : null} facts={facts} losses={r ? [...r.losses, ...r.premiums, ...r.notes] : []} bad={p.conflicts.flatMap((c) => c.facts)} place={place} />}</div>
        <span className="mut sm">{record ? (record.kind === "guideline" ? "From Tarnfield’s guide, written for the sample." : "Looked up by the agents in a stand-in for Tarnfield’s systems.") : <>Tinted lines are the ones the agents used. {d && <a className="src" href={`/api/documents/${d.id}`}>Download the original</a>}</>}</span></div>
      <div className="zm"><button aria-label="Larger text" onClick={() => setZoom((z) => Math.min(1.6, z + 0.15))}><Ic n="zoom-in" /></button><button aria-label="Smaller text" onClick={() => setZoom((z) => Math.max(0.85, z - 0.15))}><Ic n="zoom-out" /></button></div></section>
    {sending && p.send && <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && setSending(false)}><div className="dlg wide" role="dialog" aria-label="Check and send to policy system"><div className="hh"><h2>Check and send to policy system</h2><span className="sim">Simulated</span></div><p className="mut">Tarnfield’s policy system isn’t connected. This is exactly what would be sent, so nobody has to type it again.</p><div>{Object.entries(p.send.fields).map(([k, v]) => <div className="kv" key={k}><span>{k}</span><span>{v ? longDate(v) : <span className="red">Missing</span>}</span></div>)}</div><div className="act" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={() => setSending(false)}>Cancel</button><button className="btn k" disabled={busy} onClick={() => act(() => sendAction(id), () => { setSending(false); say("Sent, as a simulation.", ["See it in Policy system", () => router.push("/policy")]); })}>Send, simulated</button></div></div></div>}
  </div>;
}

const Where = ({ f, show, name }: { f: { docs: Fact[] }; show: (h: Hit) => void; name: (ref: string) => string }) => f.docs[0] ? <button className="src sm" onClick={() => show(f.docs[0])}>{name(f.docs[0].doc)}, line {f.docs[0].line}</button> : <span />;

/** Each agent, how far it got, and what it found so far. */
function Agents({ p, running, Src, show }: { p: FileProps; running: boolean; Src: (x: { ids: string[] }) => React.ReactNode; show: (h: Hit) => void }) {
  const r = p.result, order: AgentName[] = ["intake", "verification", "risk", "triage"], at = p.run?.status === "done" ? 4 : order.indexOf((p.run?.stage as AgentName) ?? "intake"), took = (n: AgentName) => r?.stages.findLast((s) => s.name === n);
  const read = (r?.facts ?? []).filter((f) => !f.enteredBy), sure = read.filter((f) => f.verified).length, keys: FactKey[] = ["insured_name", "effective_date", "sprinklers", "building_value"];
  const got: Record<string, React.ReactNode> = {
    intake: read.length > 0 && <>Found {count(read.length, "value")} in {count(p.docs.length, "document")}. {sure === read.length ? "Every one was matched to its line." : `${count(read.length - sure, "value")} could not be matched to a line, and ${read.length - sure === 1 ? "is" : "are"} marked.`}<span className="got">{keys.flatMap((k) => read.find((f) => f.key === k) ?? []).map((f) => <span key={f.id}>{FACTS[f.key].label}: <button className="pass" onClick={() => show(f)}>{f.quote.slice(0, 90)}</button></span>)}</span></>,
    verification: <>Looked up {count(r?.records.length ?? 0, "record")} of our own{r?.findings.length ? "" : ", and found nothing of concern"}.<span className="got">{r?.findings.map((f) => <span key={f.id}>{f.title}. {f.unsupported ? <span className="red">No source given. Check it yourself.</span> : <Src ids={f.sources} />}</span>)}</span></>,
    risk: <>{r?.risk.summary}<span className="got">{r?.risk.factors.slice(0, 5).map((f) => <span key={f.id}>{f.effect === "raises" ? "Raises" : "Lowers"} the risk: {f.title.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}. <Src ids={f.sources} /></span>)}</span></>,
    triage: r?.recommendation && <>{r.recommendation.headline}<span className="got">{r.recommendation.reasons.map((x, i) => <span key={i}>{x.text} {x.unsupported ? <span className="red">No source given. Check it yourself.</span> : <Src ids={x.sources} />}</span>)}</span></>,
  };
  return <div className="agl" aria-live="polite">{order.flatMap((n, i) => {
    const done = i < at && !p.noKey, now = i === at && running, bad = i === at && !running, s = took(n), row = <div key={n}><span className={done ? "ok" : bad ? "bad" : now ? "nowi pulse" : "wait"}><Ic n={done ? "circle-check" : bad ? "circle-alert" : now ? "loader" : "circle"} s={15} /></span><span className={done || now || bad ? "" : "wait"}><b>{AGENT[n].name}</b><br /><span className="mut sm">{AGENT[n].does}</span></span>
      <span className={done || bad ? "" : "mut"}>{done ? got[n] : bad ? <span className="red">{p.noKey ? "There is no Gemini key yet, so nothing has been read." : p.run?.error}</span> : now ? (p.run?.note ?? (n === "intake" ? `Reading ${count(p.docs.length, "document")}, line by line.` : "Working on it.")) : "Waiting its turn."}</span><span className="mut sm">{done && s ? (s.model === "sample results" ? "Sample result" : r?.saved ? `Saved, ${Math.max(1, Math.round(s.ms / 1000))} s` : `${Math.max(1, Math.round(s.ms / 1000))} s`) : ""}</span></div>;
    const rules = n === "intake" && <div key="rules"><span className={r?.checks.length ? "ok" : "wait"}><Ic n={r?.checks.length ? "circle-check" : "circle"} s={15} /></span><span className={r?.checks.length ? "" : "wait"}><b>Appetite guide</b><br /><span className="mut sm">Applied by code, not by an agent</span></span><span className={r?.checks.length ? "" : "mut"}>{r?.checks.length ? `${p.guide.filter((g) => g.result === "pass").length} of ${p.guide.length} rules pass.` : "Waiting its turn."}</span><span /></div>;
    return rules ? [row, rules] : [row];
  })}</div>;
}

function Editor({ e, first, busy, save, cancel }: { e: Edit; first: string; busy: boolean; save: (v: string, why: string) => void; cancel: () => void }) {
  const t = e.key ? FACTS[e.key].type : "money", opts = { yesno: ["Yes", "No"], sprinkler: ["Full", "Partial", "None"] }[t as string], [v, setV] = useState(opts ? (opts.find((o) => e.value.toLowerCase().startsWith(o.toLowerCase())) ?? "") : e.value), [why, setWhy] = useState(""), box = useRef<HTMLFormElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest" }); }, []);
  return <form className="edit" ref={box} onSubmit={(x) => { x.preventDefault(); save(v, why); }}><b>Change {e.label}</b><div className="two2"><label>Right value{opts ? <select autoFocus required value={v} onChange={(x) => setV(x.target.value)}><option value="" disabled>Choose</option>{opts.map((o) => <option key={o}>{o}</option>)}</select> : <input autoFocus required value={v} onChange={(x) => setV(x.target.value)} type={t === "date" ? "date" : "text"} maxLength={300} />}</label><label>How do you know?<input required minLength={5} maxLength={500} value={why} onChange={(x) => setWhy(x.target.value)} placeholder={`${first} confirmed it by phone`} /></label></div>
    <div className="act"><button className="btn k" disabled={busy}>Save and check again</button><button type="button" className="btn" onClick={cancel}>Cancel</button><span className="mut sm">The old value, your name and your reason stay on the record.</span></div></form>;
}

function Settle({ c, what, first, pick, busy, Src, ask, save }: { c: FileProps["conflicts"][number]; what: string; first: string; pick: boolean; busy: boolean; Src: (x: { ids: string[] }) => React.ReactNode; ask?: () => void; save: (v: string, why: string) => void }) {
  const [v, setV] = useState(""), [why, setWhy] = useState(""), by = new Map<string, Fact[]>();
  for (const f of c.facts) by.set(f.norm, [...(by.get(f.norm) ?? []), f]);
  // A level is one word. If the document says it in a sentence, the sentence stands beside it.
  const head = (n: string, f: Fact) => (FACTS[c.key].type === "sprinkler" && n ? cap(n) : small(f.value)), said = (n: string, fs: Fact[]) => { const x = fs.find((f) => f.value.split(/\s+/).length > 3 && f.value !== head(n, f)); return x && <span className="mut sm" style={{ display: "block" }}>“{x.value.replace(/[.\s]+$/, "")}”</span>; };
  return <div className="set"><h2>{pick ? `${first} replied. Which answer is right for ${what}?` : `The documents disagree about ${what}`}</h2>{[...by].map(([n, fs]) => pick ? <label className="opt" key={n}><input type="radio" name={c.key + c.location} checked={v === n} onChange={() => setV(n)} /><b>{head(n, fs[0])}</b><span>{fs.map((f, i) => <Fragment key={f.id}>{i > 0 && ", "}<Src ids={[f.id]} /></Fragment>)}{said(n, fs)}</span></label> : <div className="opt x" key={n}><b>{head(n, fs[0])}</b><span>{fs.map((f, i) => <Fragment key={f.id}>{i > 0 && ", "}<Src ids={[f.id]} /></Fragment>)}{said(n, fs)}</span></div>)}
    {pick ? <><input type="text" aria-label="Why this answer" placeholder="Why this one? It goes on the record." value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} /><div className="act"><button className="btn k" disabled={busy || !v || why.trim().length < 5} onClick={() => save(cap(v), why)}>Use this answer</button><span className="mut sm">Click a document’s name to see the line.</span></div></> : ask && <div className="act"><button className="btn k" onClick={ask}>Check the email to {first}</button></div>}</div>;
}
function Reply({ first, busy, out, sample, save }: { first: string; busy: boolean; out: string | null; sample?: () => void; save: (f: FormData) => void }) {
  return <form className="mail" data-reply onSubmit={(e) => { e.preventDefault(); save(new FormData(e.currentTarget)); }}><b>Add {first}’s reply</b><textarea name="body" aria-label="Reply" maxLength={8000} placeholder="Paste the email here" style={{ height: 110 }} /><input type="file" name="files" multiple accept=".pdf,.xlsx,.csv,.txt,.eml" aria-label="Files" />{out && <p className="mut sm">{out} A reply in your own words is kept on the file and read once the agents are back.{sample ? " The sample reply has a saved read, so it works now." : ""}</p>}<div className="act"><button className="btn k" disabled={busy}>Add and read it</button>{sample && <button type="button" className="btn" disabled={busy} onClick={sample}>Use the sample reply</button>}</div></form>;
}

/** The document as it arrived. A schedule of buildings is turned on its side, so that every cell keeps its heading. */
function Paper({ d, hit, facts, losses, bad, place }: { d: Doc; hit: Hit | null; facts: Fact[]; losses: { doc: string; line: number }[]; bad: Fact[]; place: (l: number) => string }) {
  const eq = (a: string, b: string) => { const n = (s: string) => s.toLowerCase().replace(/[$,\s]/g, ""); return !!a && n(a) === n(b); }, here = facts.filter((f) => f.doc === d.ref && !f.enteredBy), used = new Set([...here, ...losses.filter((l) => l.doc === d.ref)].map((x) => x.line)), wrong = bad.filter((f) => f.doc === d.ref);
  const line = (n: number) => `${used.has(n) ? "u" : ""} ${wrong.some((f) => f.line === n) ? "hr" : ""} ${hit?.line === n ? "hl" : ""}`, title = <h3>{/^Broker's /.test(d.filename) ? d.name : d.filename}</h3>;
  if (!d.lines.length) return <>{title}<p>No text could be read from this file. Ask the broker for a new copy.</p></>;
  if (!/\.(csv|xlsx)$/i.test(d.filename)) return <>{title}{d.lines.map((l) => <p key={l.n} className={line(l.n)}>{l.text}</p>)}</>;
  return <>{title}{sheetTables(d.lines).map((t, i) => {
    if (t.heading && t.heading.length > 5) { const cell = (row: { n: number; cells: string[] }, j: number) => { const c = row.cells[j] ?? "", on = hit?.line === row.n && (row.cells.some((x) => eq(x, hit.quote)) ? eq(c, hit.quote) : true); return `${here.some((f) => f.line === row.n && eq(f.quote, c)) ? "u" : ""} ${wrong.some((f) => f.line === row.n && eq(f.quote, c)) ? "hr" : ""} ${on ? "hl" : ""}`; };
      return <table key={i}><tbody><tr><th />{t.rows.map((row) => { const l = here.find((f) => f.line === row.n && f.location)?.location; return <th key={row.n}><b>{l ? cap(place(l)) : `Line ${row.n}`}</b></th>; })}</tr>{t.heading.slice(1).map((h, j) => <tr key={h}><td className="mut">{h}</td>{t.rows.map((row) => <td key={row.n} className={cell(row, j + 1)}>{nice(row.cells[j + 1] ?? "") || <span className="red">blank</span>}</td>)}</tr>)}</tbody></table>; }
    return <table key={i}><tbody>{t.heading && <tr>{t.heading.map((h) => <td className="mut" key={h}>{h}</td>)}</tr>}{t.rows.map((row) => <tr key={row.n} className={line(row.n)}>{row.cells.map((c, j) => <td key={j}>{nice(c)}</td>)}</tr>)}</tbody></table>;
  })}</>;
}
