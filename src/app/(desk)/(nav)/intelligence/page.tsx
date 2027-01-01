import Link from "next/link";
import { AskBar } from "@/components/ask";
import { ReadLive } from "@/components/desk";
import { Av } from "@/components/bits";
import { Ai, Ic, type IconName } from "@/components/icons";
import { Follow, PathView } from "@/components/path-view";
import { requireUser } from "@/lib/auth";
import { ideasFor } from "@/lib/agents/from-figures";
import { questionsSoFar } from "@/lib/agents/intelligence";
import { AGENT } from "@/lib/copy";
import { getDesk, getFigures, time } from "@/lib/desk";
import { MAY_PREPARE, type AgentName } from "@/lib/domain";
import type { ReadKind } from "@/lib/figures";
import { sampleMode } from "@/lib/gemini";
import { catchOf, pathOf } from "@/lib/path";
import { getDocs, getRun } from "@/lib/submissions";
import { DONE, cap, count, suggests } from "@/lib/view";

export const metadata = { title: "Intelligence" };
const KIND: Record<ReadKind, string> = { live: "Live", saved: "Saved from a real run", sample: "Written sample" };
const short = (d: string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

const CANT: [IconName, string, string][] = [
  ["user-round", "Decide", "No agent can quote, decline or refer. Only Rob, Helen and Ingrid can, and they have to write a reason."],
  ["mail", "Write to a broker", "Triage drafts the email. A person reads it, changes it and sends it."],
  ["book-open", "Go around the guide", "Code applies the appetite guide. If Triage suggests something the guide doesn’t allow, the suggestion is corrected and the file says so."],
  ["scroll-text", "Make up a source", "Code checks every quote against the document. Anything that doesn’t match is marked for a person to check."],
];
/** A square for each thing, and what the colours mean. */
function Split({ parts, of }: { parts: [n: number, word: string, tone?: "warm" | "pale"][]; of?: string }) {
  const some = parts.filter((p) => p[0] > 0);
  return <div className="split"><div aria-hidden="true">{some.flatMap(([n, w, t]) => Array.from({ length: n }, (_, i) => <i key={w + i} className={t ?? ""} />))}</div><p className="sm">{of && <b>{of}</b>}{some.map(([n, w, t]) => <span key={w} className={t ?? ""}>{n} {w}</span>)}</p></div>;
}

export default async function Intelligence({ searchParams }: { searchParams: Promise<{ id?: string; step?: string }> }) {
  const user = await requireUser(), ask = await searchParams, { subs, rows } = await getDesk(), F = await getFigures(), T = F.team, W = F.work, asked = await questionsSoFar();
  // What is being read now comes first, then what stopped, then the one with most to look at.
  const files = subs.filter((s) => s.docs > 0 || s.run_status), pickable = [...rows].filter((r) => files.some((s) => s.id === r.id));
  const running = files.find((s) => s.run_status === "running"), id = pickable.find((r) => r.id === ask.id)?.id ?? running?.id ?? files.find((s) => s.run_status === "failed")?.id ?? F.points(F.open)[0]?.r.id ?? pickable[0]?.id;
  const s = files.find((x) => x.id === id), row = rows.find((r) => r.id === id), [docs, run] = s ? await Promise.all([getDocs(s.id), getRun(s.id)]) : [[], undefined];
  const steps = s && row ? pathOf(s, row, docs, run?.note ?? null, !s.run_status && sampleMode() && !s.sample) : [], read = F.reads.find((x) => x.r.id === id), start = steps.find((x) => x.key === ask.step)?.key;
  const avg = (n: number | null) => (n === null ? "No live reads yet" : time(n)), model = (m: string[]) => m.join(", ") || "";
  const changes = T.intake.changed.length + T.intake.added.length + T.intake.confirmed.length, differs = F.decided.filter((d) => d.decided.differs).length;
  const factors = F.reads.flatMap((x) => x.result.risk.factors), up = factors.filter((f) => f.effect === "raises").length, raised = F.reads.flatMap((x) => x.result.findings), info = raised.filter((f) => f.severity === "info").length, agreed = F.decided.length - differs, slow = Math.max(1, ...F.reads.map((x) => x.secs ?? 0));
  // Each agent has one large figure, a square for each thing behind it, and a line on what people did with it.
  const found = s && row ? catchOf(s, row, docs, steps) : null;
  type Part = [n: number, word: string, tone?: "warm" | "pale"];
  const team: { k: AgentName; fig: number | string; unit: string; parts: Part[]; of?: string; people: React.ReactNode; took: string; models: string }[] = [
    { k: "intake", fig: T.intake.values, unit: `values from ${count(W.documents, "document")}`, parts: [[T.intake.matched, "matched to a line"], [T.intake.values - T.intake.matched, "not matched", "warm"]], people: changes ? `People changed ${count(T.intake.changed.length, "value")}, added ${T.intake.added.length}${T.intake.confirmed.length ? `, confirmed ${T.intake.confirmed.length}` : ""}` : "No changes yet", took: avg(T.intake.secs), models: model(T.intake.models) },
    { k: "verification", fig: T.verification.findings, unit: `${T.verification.findings === 1 ? "point" : "points"} raised from ${count(T.verification.records, "record")}`, parts: [[raised.length - info, "to look at", "warm"], [info, "for information", "pale"]], people: "People weigh this when they decide", took: avg(T.verification.secs), models: model(T.verification.models) },
    { k: "risk", fig: T.risk.factors, unit: "factors weighed", parts: [[up, up === 1 ? "raises the risk" : "raise the risk"], [factors.length - up, factors.length - up === 1 ? "lowers it" : "lower it", "pale"]], people: "People weigh this when they decide", took: avg(T.risk.secs), models: model(T.risk.models) },
    { k: "triage", fig: T.triage.suggestions, unit: `${T.triage.suggestions === 1 ? "suggestion" : "suggestions"}${T.triage.overruled ? `, ${T.triage.overruled} corrected by the guide` : ""}`, parts: [[agreed, "matched it", "pale"], [differs, "went against it", "warm"]], of: F.decided.length ? `${cap(count(F.decided.length, "decision"))} by people` : undefined, people: F.decided.length ? <Link className="src" href="/records?show=against">{differs} of {count(F.decided.length, "decision")} went against it</Link> : "No decisions yet", took: avg(T.triage.secs), models: model(T.triage.models) },
    { k: "intelligence", fig: asked.asked, unit: asked.asked === 1 ? "question asked" : "questions asked", parts: [[asked.answered, "answered"], [asked.asked - asked.answered, "not answered", "pale"]], people: "It can’t change anything", took: "", models: "" },
  ];
  return <main className="pg intel" id="main"><div className="in"><h1>Intelligence</h1><p className="mut">Five agents prepare each submission. A person makes every quote, decline and refer decision.</p>
    <AskBar ideas={ideasFor(F)} />
    <section><div className="hh"><h2>{!row ? "How a submission is prepared" : row.reading === "running" ? `Preparing ${row.insured === "Name not read yet" ? "a new submission" : row.insured}` : row.reading === "failed" ? `${row.insured}: the agents stopped` : row.reading ? `How ${row.insured} will be prepared` : `How ${row.insured} was prepared`}</h2><span className="act">{id && row && s && !row.decided && s.run_status === "done" && !sampleMode() && MAY_PREPARE.includes(user.role) && <ReadLive key={id} id={id} />}{id && <Follow id={id} options={pickable.map((r) => [r.id, `${r.insured}${r.reading === "running" ? ", being read now" : r.reading === "failed" ? ", stopped" : r.decided ? ", decided" : ""}`])} />}</span></div>
      {row && s ? <><p className="mut meta">{[...new Set([row.kind, row.broker]), ...(read ? [read.secs !== null ? `${KIND[read.kind]}, ${time(read.secs)}` : "Written sample results, not a Gemini read"] : [])].join(". ")}{running && running.id !== id && <>. <Link className="src" href={`/intelligence?id=${running.id}`} scroll={false}>{running.insured || "A new submission"} is being read now</Link></>}</p>
        {found && <div className="catch"><div><span className="mut sm">What the agents caught</span><h3>{found.title}</h3>{found.note && <p className="mut">{found.note}</p>}</div>{found.sides.map((x) => <Link key={x.label} href={x.href}>{x.value && <b>{x.value}</b>}{x.line && <span className="bl">{x.line}</span>}<span className="src sm">{x.label}</span></Link>)}</div>}
        <PathView key={s.id} id={s.id} steps={steps} start={start} retry={MAY_PREPARE.includes(user.role)} /></> : <p className="empty">Nothing has arrived yet. Add a submission, and follow it here as the agents read it.</p>}</section>
    <section><div className="hh"><h2>What the five agents have done</h2><span className="mut sm">{count(W.done.length, "submission")} read{W.average !== null ? `, about ${time(W.average)} each` : ""}</span></div>
      <div className="team">{team.map((t) => <article key={t.k}><header><b><Ai />{AGENT[t.k].name}</b><span className="sm num">{t.took}</span></header><p className="mut sm">{AGENT[t.k].does}</p>{t.fig ? <><p className="fig num">{t.fig}<span>{t.unit}</span></p><Split parts={t.parts} of={t.of} /></> : <p className="idle">{t.k === "intelligence" ? "Ask it who has waited longest, or why a submission was declined. Each answer links to its source." : `No ${t.unit} yet`}</p>}<footer>{t.people}{t.models && <span className="mut sm">{t.models}</span>}</footer></article>)}
        <article><header><b><Ic n="book-open" s={13} />Appetite guide</b><span className="sm">At once</span></header><p className="mut sm">Applied by code between Intake and Verification</p><p className="fig num">{T.guide.applied}<span>checks</span></p><Split parts={[[T.guide.applied - T.guide.flagged, "passed", "pale"], [T.guide.flagged, "to look at", "warm"]]} /><footer><span>People write the rules, in the <Link className="src" href="/guide">guide</Link></span></footer></article></div></section>
    <section><div className="hh"><h2>Recent reads</h2><span className="mut sm">{W.live ? "Times are from the agents’ own runs" : "Sample results have no time, because Gemini did not read them"}</span></div>
      {F.reads.length ? <table className="tb rd"><thead><tr><th>Submission</th><th>Time taken</th><th>To look at</th><th>Suggested</th><th>A person decided</th></tr></thead><tbody>{F.reads.map((x) => <tr key={x.r.id} className={x.r.id === id ? "on" : ""}><td><Link className="nm" href={`/intelligence?id=${x.r.id}`}>{x.r.insured}</Link><span className="mut sm">{KIND[x.kind]}, {short(x.at)}</span></td><td className="num">{x.secs === null ? <span className="mut">None</span> : <span className="dur">{time(x.secs)}<i><u style={{ width: `${Math.max(4, (x.secs / slow) * 100)}%` }} /></i></span>}</td><td>{x.points ? <span className="pts5"><span aria-hidden="true">{Array.from({ length: Math.min(x.points, 8) }, (_, i) => <i key={i} />)}</span>{count(x.points, "thing")}</span> : <span className="mut">Nothing</span>}</td><td><span className="tag n">{cap(suggests(x.result.recommendation?.action ?? null, x.r.first))}</span></td><td>{x.r.decided ? <Link className="src" href={`/records/${x.r.id}`}>{DONE[x.r.decided.act]}{x.r.decided.differs ? ", against the agents" : ""}</Link> : <span className="whom"><Av name={x.r.holderName} /><span className="mut">Not yet. With {x.r.holderName}</span></span>}</td></tr>)}</tbody></table> : <p className="empty">No submission has been read yet.</p>}</section>
    <section><h2>What the agents can’t do</h2>
      <div className="cant">{CANT.map(([i, t, d]) => <article key={t}><span className="no"><Ic n={i} s={18} /><i><Ic n="x" s={11} /></i></span><b>{t}</b><p>{d}</p></article>)}</div></section></div></main>;
}
