import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { Ai, Brand } from "@/components/icons";
import { MarkRead } from "@/components/mark-read";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth";
import { CHECK, NAME } from "@/lib/copy";
import { ACTION_LABEL, FACTS, FACT_KEYS, type Decision, type RunResult } from "@/lib/domain";
import { DONE, cap, dollars, suggests } from "@/lib/format";
import { when } from "@/lib/priority";
import { inPlaces, longDate, placeName } from "@/lib/schedule";
import { EARLIER_SAMPLE, FINISHED, getDocs, getRecord, getSubmission } from "@/lib/submissions";
import { docWords, evenTitles } from "@/lib/words";
import { guideRows, tabName } from "@/lib/view";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) { return { title: `Record, ${(await getSubmission((await params).id))?.insured ?? ""}` }; }
const Kv = ({ k, children }: { k: React.ReactNode; children: React.ReactNode }) => <div className="kv"><span>{k}</span><span>{children}</span></div>;

/** The whole record of one submission. Everything on it comes from the stored entries, not from the file as it is now. */
export default async function Record({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(), { id } = await params, s = await getSubmission(id);
  if (!s) notFound();
  const [{ events, check }, docs] = await Promise.all([getRecord(id), getDocs(id)]), log = events.map((e) => ({ ...e, p: JSON.parse(e.payload) })), all = log.filter((e) => e.type === "decided"), d = all.at(-1), first = s.contact.split(" ")[0], earlier = s.sample === EARLIER_SAMPLE;
  if (!d) return <main className="pg" id="main"><div className="in"><h1>No decision yet</h1><p><Link className="lk" href={`/submissions/${id}`}>Open the submission</Link></p></div></main>;
  const act = d.p.decision as Decision, r = evenTitles(d.p.seen?.result as RunResult | undefined), name = (ref: string) => tabName(docs.find((x) => x.ref === ref)?.filename ?? ref, first), read = log.some((e) => e.type === "record_read" && e.idx > d.idx), sent = log.findLast((e) => e.type === "sent_to_policy_system" && e.idx > d.idx);
  const changed = log.filter((e) => e.type === "detail_changed" || e.type === "detail_undone"), what = (e: (typeof log)[number]) => e.p.label ?? (e.p.key ? FACTS[e.p.key as keyof typeof FACTS].label + (e.p.location && r ? `, ${placeName(r.facts, e.p.location)}` : "") : "A value");
  /** What a person changed after the agents last read the file. */
  const seen = log.findLast((e) => e.idx < d.idx && /^(saved_run_used|read_carried_over|agent_finished)$/.test(e.type)), late = r?.unchecked ? changed.filter((e) => e.type === "detail_changed" && !e.p.confirmed && e.idx < d.idx && e.idx > (seen?.idx ?? 0)) : [];
  /** The questions in an email to the broker. One without numbered questions is shown whole. */
  const questions = (body: string) => { const n = body.split("\n").filter((x) => /^\d+\. /.test(x)); return n.length ? n : [body]; };
  const src = (f: { id: string; doc: string; line: number }) => <Link className="src sm" style={{ marginLeft: 8 }} href={`/submissions/${id}?src=${f.id}`}>{name(f.doc)}, line {f.line}</Link>;
  return <main className="pg" id="main"><div className="in"><div className="brand onprint"><Brand /></div><span className="mut"><Link className="src" style={{ color: "inherit" }} href="/records">Decision records</Link></span>
    <div className="hh"><h1>{s.insured}</h1><span className="noprint" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>{!earlier && <a className="btn" href={`/api/records/${id}`}>Download data</a>}<PrintButton />{user.role === "compliance" && s.status !== "referred" && s.status !== "escalated" && s.status !== "underwriter" && (read ? <span className="tag g" style={{ height: 36 }}>Read by you</span> : <MarkRead id={id} />)}</span></div>
    <p style={{ fontSize: "var(--h)", lineHeight: "26px" }}>{DONE[act]} by {d.actor}, {when(d.at)}. {act === d.p.recommended ? "The agents suggested the same." : d.p.differs ? `The agents suggested: ${suggests(d.p.recommended, first)}${late.length ? `, before ${late[0].actor.split(" ")[0]} changed ${what(late[0]).toLowerCase()}` : ""}.` : "The agents suggested a referral, and an underwriter referred it."}</p>
    {s.sample === FINISHED && <p className="mut" style={{ marginTop: 10 }}>This is a sample record. The business and its documents are made up. The agents’ reads are real, saved {r?.saved ? `on ${longDate(r.saved.readAt.slice(0, 10))}` : "earlier"}. The steps by Maya and Rob were written for the sample.</p>}
    <section><h2>The decision</h2><Kv k="Who decided">{d.actor}, {d.role}</Kv><Kv k="Why">“{d.p.reason}”</Kv>{all.slice(0, -1).map((e) => <Kv key={e.idx} k="Before that">{e.actor}: {e.p.decision === "refer" ? "referred it" : DONE[e.p.decision as Decision].toLowerCase()}. “{e.p.reason}”</Kv>)}
      <Kv k={<><Ai />What the agents suggested</>}>{r?.recommendation ? `${r.recommendation.headline.toLowerCase().startsWith(d.p.recommended.split("_")[0]) ? "" : `${ACTION_LABEL[d.p.recommended as Decision]}. `}${r.recommendation.headline} ${r.recommendation.summary}` : ACTION_LABEL[d.p.recommended as Decision]}{late.length > 0 && <><br /><b>This came before {late.map((e) => `${e.actor.split(" ")[0]} changed ${what(e).toLowerCase()}`).join(" and ")}, {when(late[0].at)}.</b> The agents have not read that change. {d.actor.split(" ")[0]} decided with it in front of them.</>}</Kv>{!!r?.recommendation?.conditions.length && <Kv k="Suggested conditions">{r.recommendation.conditions.map((c) => <Fragment key={c}>{c}<br /></Fragment>)}</Kv>}
      {!earlier && <Kv k="Policy system">{sent ? `${sent.p.ref}, sent by ${sent.actor}, ${when(sent.at)}. Simulated: no real system is connected.` : "Not sent yet"}</Kv>}</section>
    {changed.length > 0 && <section><h2>{changed.every((e) => e.p.confirmed) ? "Confirmed by a person" : changed.some((e) => e.p.confirmed) ? "Changed or confirmed by a person" : "Changed by a person"}</h2>{changed.map((e) => <Kv key={e.idx} k={cap(what(e)).replace(/\d{4}-\d\d-\d\d$/, longDate)}><b>{e.p.after ? longDate(String(e.p.after)) : "Taken back"}</b>{e.p.confirmed ? "" : e.p.before ? `, was ${longDate(String(e.p.before))}` : ", was missing"}. {e.type === "detail_undone" ? "Taken back" : e.p.confirmed ? "Confirmed" : "Changed"} by {e.actor}, {when(e.at)}.{e.p.reason && ` “${e.p.reason}”`}</Kv>)}</section>}
    {r ? <><section><h2>Information used</h2>{FACT_KEYS.flatMap((k) => r.facts.filter((f) => f.key === k)).map((f) => <Kv key={f.id} k={FACTS[f.key].label + (f.location ? `, ${placeName(r.facts, f.location)}` : "")}>{FACTS[f.key].type === "money" && f.norm ? dollars(Number(f.norm)) : f.key === "area_sqft" && f.norm ? Number(f.norm).toLocaleString("en-US") : longDate(f.value)} {f.enteredBy ? <span className="mut sm" style={{ marginLeft: 8 }}>Entered by {f.enteredBy.name}</span> : src(f)}</Kv>)}
        {r.losses.map((l) => <Kv key={l.id} k={`Claim, ${longDate(l.date)}`}>{l.description}, {dollars(l.incurred)} {src(l)}</Kv>)}</section>
      <section><h2>What the agents found</h2>{r.findings.length ? r.findings.map((f) => <Kv key={f.id} k={f.title}>{f.detail} {[...new Map(f.sources.flatMap((x) => [...r.facts.filter((y) => !y.enteredBy), ...r.losses, ...r.premiums, ...r.notes].filter((y) => y.id === x)).map((y) => [`${y.doc} ${y.line}`, y])).values()].map((y) => <Fragment key={y.id}>{src(y)}</Fragment>)}</Kv>) : <p className="mut">Nothing beyond the checks below.</p>}</section>
      <section><h2>Appetite checks</h2>{guideRows(r, (ref) => docWords(docs, ref, first)).map((g) => <Kv key={g.id} k={g.title}><span className={`tag ${g.result === "pass" ? "g" : "n"}`}>{CHECK[g.result].word}</span> {g.text}</Kv>)}<p className="mut sm" style={{ paddingTop: 10 }}>Checked against version {r.guidelineVersion} of the guide.</p></section>
      <section><h2>Documents</h2>{docs.map((x) => <Kv key={x.id} k={name(x.ref)}><a className="src" href={`/api/documents/${x.id}`}>{x.filename}</a><br /><span className="hash">Fingerprint {x.sha256}</span></Kv>)}</section></>
      : <p className="mut" style={{ marginTop: 28 }}>This is one of five short sample records from earlier in the week, so it has no documents behind it. Marrow Street Logistics has a full one.</p>}
    <section><h2>Everything that happened</h2>{log.map((e) => <div className="tm" key={e.idx}><span className="mut sm">{when(e.at)}</span><span><b>{e.role === "system" ? NAME : e.actor}</b>{d && e.idx > d.idx && <span className="mut sm"> · After the decision</span>}<br />{r ? inPlaces(e.summary, r.facts) : e.summary}{e.p.reason && <><br /><span className="mut">“{e.p.reason}”</span></>}{e.type === "broker_asked" && e.p.body && <><br /><span className="mut" style={{ whiteSpace: "pre-line" }}>{questions(String(e.p.body)).join("\n")}</span></>}{e.p.run && <><br /><span className="mut sm">{e.p.run.model}, instructions {e.p.run.promptHash}</span></>}</span></div>)}
      <p className={`${check.ok ? "mut" : "red"} sm`} style={{ paddingTop: 10 }}>{check.ok ? `All ${events.length} entries are linked to the one before, and none has been changed.` : `Entry ${check.brokenAt} was changed after it was signed.`}</p></section></div></main>;
}
