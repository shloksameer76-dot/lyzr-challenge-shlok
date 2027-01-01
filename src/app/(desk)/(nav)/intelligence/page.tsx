import Link from "next/link";
import { AskBar } from "@/components/ask";
import { ReadLive } from "@/components/desk";
import { Ai, Ic } from "@/components/icons";
import { Follow, PathView } from "@/components/path-view";
import { requireUser } from "@/lib/auth";
import { ideasFor } from "@/lib/agents/from-figures";
import { questionsSoFar } from "@/lib/agents/intelligence";
import { AGENT } from "@/lib/copy";
import { getDesk, getFigures, time } from "@/lib/desk";
import { MAY_PREPARE } from "@/lib/domain";
import type { ReadKind } from "@/lib/figures";
import { sampleMode } from "@/lib/gemini";
import { pathOf } from "@/lib/path";
import { getDocs, getRun } from "@/lib/submissions";
import { DONE, cap, count, suggests } from "@/lib/view";

export const metadata = { title: "Intelligence" };
const KIND: Record<ReadKind, string> = { live: "Live", saved: "Saved from a real run", sample: "Written sample" };
const short = (d: string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export default async function Intelligence({ searchParams }: { searchParams: Promise<{ id?: string; step?: string }> }) {
  const user = await requireUser(), ask = await searchParams, { subs, rows } = await getDesk(), F = await getFigures(), T = F.team, W = F.work, asked = await questionsSoFar();
  // What is being read now comes first, then what stopped, then the one with most to look at.
  const files = subs.filter((s) => s.docs > 0 || s.run_status), pickable = [...rows].filter((r) => files.some((s) => s.id === r.id));
  const running = files.find((s) => s.run_status === "running"), id = pickable.find((r) => r.id === ask.id)?.id ?? running?.id ?? files.find((s) => s.run_status === "failed")?.id ?? F.points(F.open)[0]?.r.id ?? pickable[0]?.id;
  const s = files.find((x) => x.id === id), row = rows.find((r) => r.id === id), [docs, run] = s ? await Promise.all([getDocs(s.id), getRun(s.id)]) : [[], undefined];
  const steps = s && row ? pathOf(s, row, docs, run?.note ?? null, !s.run_status && sampleMode() && !s.sample) : [], read = F.reads.find((x) => x.r.id === id), start = steps.find((x) => x.key === ask.step)?.key;
  const avg = (n: number | null) => (n === null ? "No live reads yet" : time(n)), model = (m: string[]) => m.join(", ") || "";
  const changes = T.intake.changed.length + T.intake.added.length + T.intake.confirmed.length, differs = F.decided.filter((d) => d.decided.differs).length;
  const team: [string, string, React.ReactNode, React.ReactNode, string, string][] = [
    ["intake", AGENT.intake.does, `${count(W.documents, "document")}, ${count(T.intake.values, "value")}, ${T.intake.matched === T.intake.values ? "each matched to its line" : `${T.intake.values - T.intake.matched} not matched to a line`}`, changes ? `${count(T.intake.changed.length, "value")} changed, ${T.intake.added.length} added${T.intake.confirmed.length ? `, ${T.intake.confirmed.length} confirmed` : ""}` : "No changes yet", avg(T.intake.secs), model(T.intake.models)],
    ["verification", AGENT.verification.does, `${count(T.verification.records, "record")} looked up, ${count(T.verification.findings, "point")} raised`, "People weigh this when they decide", avg(T.verification.secs), model(T.verification.models)],
    ["risk", AGENT.risk.does, `${count(T.risk.factors, "factor")} weighed`, "People weigh this when they decide", avg(T.risk.secs), model(T.risk.models)],
    ["triage", AGENT.triage.does, `${count(T.triage.suggestions, "suggestion")}${T.triage.overruled ? `, ${T.triage.overruled} corrected by the guide` : ""}`, F.decided.length ? <Link className="src" href="/records?show=against">{differs} of {count(F.decided.length, "decision")} went against it</Link> : "No decisions yet", avg(T.triage.secs), model(T.triage.models)],
    ["intelligence", AGENT.intelligence.does, asked.asked ? `${asked.answered} of ${count(asked.asked, "question")} answered` : "No questions yet", "It can’t change anything", "", ""],
  ];
  return <main className="pg intel" id="main"><div className="in"><h1>Intelligence</h1><p className="mut">Five agents prepare each submission. A person makes every quote, decline and refer decision.</p>
    <AskBar ideas={ideasFor(F)} />
    <section><div className="hh"><h2>{!row ? "How a submission is prepared" : row.reading === "running" ? `Preparing ${row.insured === "Name not read yet" ? "a new submission" : row.insured}` : row.reading === "failed" ? `${row.insured}: the agents stopped` : row.reading ? `How ${row.insured} will be prepared` : `How ${row.insured} was prepared`}</h2><span className="act">{id && row && s && !row.decided && s.run_status === "done" && !sampleMode() && MAY_PREPARE.includes(user.role) && <ReadLive key={id} id={id} />}{id && <Follow id={id} options={pickable.map((r) => [r.id, `${r.insured}${r.reading === "running" ? ", being read now" : r.reading === "failed" ? ", stopped" : r.decided ? ", decided" : ""}`])} />}</span></div>
      {row && s ? <><p className="mut meta">{[...new Set([row.kind, row.broker]), ...(read ? [read.secs !== null ? `${KIND[read.kind]}, ${time(read.secs)}` : "Written sample results, not a Gemini read"] : [])].join(". ")}{running && running.id !== id && <>. <Link className="src" href={`/intelligence?id=${running.id}`} scroll={false}>{running.insured || "A new submission"} is being read now</Link></>}</p>
        <PathView key={s.id} id={s.id} steps={steps} start={start} retry={MAY_PREPARE.includes(user.role)} /></> : <p className="empty">Nothing has arrived yet. Add a submission, and follow it here as the agents read it.</p>}</section>
    <section><div className="hh"><h2>What the five agents have done</h2><span className="mut sm">{count(W.done.length, "submission")} read{W.average !== null ? `, about ${time(W.average)} each` : ""}</span></div>
      <table className="tb"><thead><tr><th>Agent</th><th>Work so far</th><th>Where people changed it</th><th>Usual time</th></tr></thead><tbody>{team.map(([k, does, work, people, took, m]) => <tr key={k}><td><b><Ai />{AGENT[k as "intake"].name}</b><span className="mut sm">{does}</span></td><td>{work}</td><td>{people}</td><td>{took}<span className="mut sm">{m}</span></td></tr>)}
        <tr><td><b><Ic n="book-open" s={13} />Appetite guide</b><span className="mut sm">Applied by code between Intake and Verification</span></td><td>{T.guide.applied} checks, {T.guide.flagged} to look at</td><td>People write the rules, in the <Link className="src" href="/guide">guide</Link></td><td>At once</td></tr></tbody></table></section>
    <section><div className="hh"><h2>Recent reads</h2><span className="mut sm">{W.live ? "Times are from the agents’ own runs" : "Sample results have no time, because Gemini did not read them"}</span></div>
      {F.reads.length ? <table className="tb rd"><thead><tr><th>Submission</th><th>Time taken</th><th>To look at</th><th>Suggested</th><th>A person decided</th></tr></thead><tbody>{F.reads.map((x) => <tr key={x.r.id} className={x.r.id === id ? "on" : ""}><td><Link className="nm" href={`/intelligence?id=${x.r.id}`}>{x.r.insured}</Link><span className="mut sm">{KIND[x.kind]}, {short(x.at)}</span></td><td className="num">{x.secs === null ? <span className="mut">None</span> : time(x.secs)}</td><td>{x.points ? count(x.points, "thing") : <span className="mut">Nothing</span>}</td><td>{cap(suggests(x.result.recommendation?.action ?? null, x.r.first))}</td><td>{x.r.decided ? <Link className="src" href={`/records/${x.r.id}`}>{DONE[x.r.decided.act]}{x.r.decided.differs ? ", against the agents" : ""}</Link> : <span className="mut">Not yet. With {x.r.holderName}</span>}</td></tr>)}</tbody></table> : <p className="empty">No submission has been read yet.</p>}</section>
    <section><h2>What the agents can’t do</h2>
      <div className="kv"><span>Decide</span><span>No agent can quote, decline or refer. Only Rob, Helen and Ingrid can, and they have to write a reason.</span></div>
      <div className="kv"><span>Write to a broker</span><span>Triage drafts the email. A person reads it, changes it and sends it.</span></div>
      <div className="kv"><span>Go around the guide</span><span>Code applies the appetite guide. If Triage suggests something the guide doesn’t allow, the suggestion is corrected and the file says so.</span></div>
      <div className="kv"><span>Make up a source</span><span>Code checks every quote against the document. Anything that doesn’t match is marked for a person to check.</span></div></section></div></main>;
}
