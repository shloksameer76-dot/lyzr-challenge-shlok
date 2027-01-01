"use client";
/** One submission followed through the agents. The steps run from left to right in working order, and the chosen step is open below them, with a picture of what it found. */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Item, Source, Step } from "@/lib/path";
import { cap } from "@/lib/format";
import { say, startRead } from "./desk";
import { Ai, Ic } from "./icons";

export function PathView({ id, steps, start, retry }: { id: string; steps: Step[]; start?: string; retry: boolean }) {
  const path = usePathname(), router = useRouter(), rail = useRef<HTMLDivElement>(null), [chosen, setChosen] = useState(start), [busy, setBusy] = useState(false);
  // Until someone picks a step, a read in progress is followed as it moves.
  const moving = steps.find((s) => s.state === "now")?.key, watched = useRef(false);
  // The address keeps the submission too, so the page stays on it when the read ends.
  useEffect(() => { if (!moving) return; watched.current = true; if (!new URLSearchParams(location.search).get("id")) history.replaceState(null, "", `${path}?id=${id}`); }, [moving, id, path]);
  const auto = moving ?? steps.find((s) => s.state === "failed")?.key ?? (watched.current ? "triage" : "intake"), at = steps.findIndex((s) => s.key === (chosen ?? auto)), step = steps[Math.max(0, at)], next = steps[at + 1];
  const pick = (k: string, focus = false) => { setChosen(k); history.replaceState(null, "", `${path}?id=${id}&step=${k}`); if (focus) rail.current?.querySelector<HTMLElement>(`[data-k=${k}]`)?.focus(); };
  const keys = (e: React.KeyboardEvent) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0, to = steps[at + d]; if (d) e.preventDefault(); if (d && to) pick(to.key, true); };
  const again = async () => { setBusy(true); setTimeout(() => router.refresh(), 600); const bad = await startRead(id); setBusy(false); router.refresh(); if (bad) say(bad); };
  return <div className="path"><div className="rail" role="tablist" aria-orientation="horizontal" aria-label="Steps" ref={rail} onKeyDown={keys}>
      {steps.map((s) => <button key={s.key} data-k={s.key} role="tab" id={`tab-${s.key}`} aria-selected={s === step} aria-controls="step" tabIndex={s === step ? 0 : -1} className={`${s.state} ${s === step ? "on" : ""}`} onClick={() => pick(s.key)}>
        <span className="node"><Node s={s} /></span>{s.kind === "code" && <span className="tag n">Code</span>}<b>{s.name}</b><span className="fig num">{s.fig || "–"}</span><span className={`ln ${s.state === "failed" ? "red" : ""}`}>{s.key === "triage" && s.fig ? "Its suggestion" : s.fig && s.key !== "risk" && s.line.startsWith(`${s.fig} `) ? cap(s.line.slice(s.fig.length + 1)) : s.line}</span></button>)}</div>
    <Took steps={steps} />
    <div className="step" role="tabpanel" id="step" aria-labelledby={`tab-${step.key}`} key={step.key}>
      <header><div><h3>{step.name}</h3><p className="mut">{step.does}</p></div>{step.facts.length > 0 && <dl>{step.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}</header>
      {step.state === "now" && <p className="pulse say" role="status">{step.line}. What it finds appears here when it finishes.</p>}
      {step.state === "failed" && <div className="say" role="alert"><p><span className="red">It stopped here.</span> {step.error}</p>{retry ? <button className="btn k" disabled={busy} onClick={again}>{busy ? "Trying again" : "Try again"}</button> : <p className="mut">Maya or an underwriter can start it again.</p>}</div>}
      {step.state === "wait" && step.kind !== "person" && <p className="mut say">{step.line === "Waiting for a Gemini key" ? "The agents need a Gemini key on the server before they can read this. The files are stored." : "It starts when the step before it has finished."}</p>}
      {step.people.length > 0 && <section className="hand"><h4>What people changed</h4>{step.people.map((x) => <p key={x}>{x}</p>)}</section>}
      {step.found.length > 0 && <div className="seen"><Picture step={step} /><div>{step.found.map(([title, items]) => <Group key={title} title={title} items={items} />)}</div></div>}
      {step.key === "person" && step.state !== "done" && <p className="say">No agent can quote, decline or refer. They have no way to do it.</p>}
      <footer>{step.hands ? <p><span className="mut">Handed on</span> {step.hands}</p> : <span />}
        {step.kind === "person" ? <Link className="btn k" href={step.state === "done" ? `/records/${id}` : `/submissions/${id}`}>{step.state === "done" ? "Open the record" : "Open the file"}</Link> : next && <button className="btn" onClick={() => pick(next.key)}>Next: {next.name}<Ic n="arrow-right" s={14} /></button>}</footer></div></div>;
}
function Node({ s }: { s: Step }) {
  if (s.state === "now") return <Ic n="loader" s={14} />;
  if (s.state === "failed") return <Ic n="circle-alert" s={14} />;
  if (s.kind === "mail") return <Ic n="mail" s={14} />;
  if (s.kind === "person") return <Ic n="user-round" s={14} />;
  if (s.kind === "code") return <Ic n="book-open" s={14} />;
  return <Ai flush />;
}
/** How the time was shared between the agents, to scale. */
function Took({ steps }: { steps: Step[] }) {
  const t = steps.filter((s) => parseInt(s.took)).map((s) => ({ k: s.key, name: s.name, took: s.took, n: parseInt(s.took) }));
  return t.length < 2 ? null : <div className="took"><div aria-hidden="true">{t.map((x) => <i key={x.k} className={x.k} style={{ flexGrow: x.n }} />)}</div><p className="sm">{t.map((x) => <span key={x.k} className={x.k}><b>{x.took}</b> {x.name}</span>)}</p></div>;
}
/** The step as a picture: one dot for each thing it found, grouped by where it came from or what it means. */
function Picture({ step }: { step: Step }) {
  const all = step.found.flatMap(([title, items]) => items.map((x) => ({ x, title }))), by = new Map<string, Item[]>(), put = (k: string, x: Item) => by.set(k, [...(by.get(k) ?? []), x]);
  if (step.key === "email") { const n = (x: Item) => parseInt((x.note ?? "").replace(/,/g, "")) || 0, max = Math.max(1, ...all.map(({ x }) => n(x))); return <figure className="pic"><figcaption>Lines in each document</figcaption>{all.map(({ x }, i) => <div key={i} className="len"><span>{x.text}<b className="num">{n(x)}</b></span><i><u style={{ width: `${(n(x) / max) * 100}%` }} /></i></div>)}</figure>; }
  if (step.key === "intake") for (const { x } of all) put(x.sources[0]?.label.replace(/, line \d+$/, "") ?? "Not matched to a line", x);
  else if (step.key === "guide" || step.key === "risk") for (const { x, title } of all) { if (title !== "In short") put(title, x); }
  else if (step.key === "verification") for (const { x, title } of all) put(title === "Records it looked up" ? "Records looked up" : (x.tag?.[1] ?? title), x);
  else if (step.key === "triage") for (const { x, title } of all) { const k = ({ Why: "Reasons for it", "What speaks against it": "Reasons against it", "To ask the broker": "Questions for the broker" } as Record<string, string>)[title]; if (k) put(k, x); }
  if (!by.size) return null;
  const warm = (k: string) => ["Needs a look", "Not matched to a line", "Serious", "Look at this"].includes(k), pale = (k: string) => ["Lowers the risk", "Records looked up", "For information", "Reasons against it"].includes(k);
  return <figure className="pic"><figcaption>{step.key === "intake" ? "Where it read each one" : step.key === "guide" ? "Every rule, checked" : step.key === "risk" ? "What moves the risk" : step.key === "triage" ? "Behind the suggestion" : "What it checked and raised"}</figcaption>{[...by].map(([k, xs]) => <div key={k} className="dots"><span>{k}<b className="num">{xs.length}</b></span><span aria-hidden="true">{xs.map((x, i) => <i key={i} title={x.text} className={warm(k) ? "warm" : pale(k) ? "pale" : ""} />)}</span></div>)}</figure>;
}
const FEW = 6, LEAD = ["In short", "What it suggests", "The decision", "So far"], TILES = ["What it found", "Check these", "Claims"];
function Group({ title, items }: { title: string; items: Item[] }) {
  const [all, setAll] = useState(false), few = all ? items : items.slice(0, FEW);
  const lead = LEAD.includes(title), tiles = TILES.includes(title);
  return <section className={lead ? "lead1" : ""}><h4>{title}{items.length > 1 && <span className="mut"> {items.length}</span>}</h4><div className={lead ? "" : `pts ${tiles ? "three" : ""}`}>{few.map((x, i) => <Point key={i} x={x} split={tiles} />)}</div>{items.length > FEW && <button className="lk sm" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}</section>;
}
function Point({ x, split }: { x: Item; split: boolean }) {
  const [open, setOpen] = useState<Source | null>(null), cut = split ? x.text.indexOf(": ") : -1;
  return <div className={`pt ${open ? "open" : ""}`}><div className="ptl"><span>{cut > 0 ? <><span className="mut sm lb">{x.text.slice(0, cut)}</span><span className="vv">{x.text.slice(cut + 2)}</span></> : <span className="tt">{x.text}</span>}{x.tag && <> <span className={`tag ${x.tag[0]}`}>{x.tag[1]}</span></>}{x.note && <span className="mut nt">{x.note}</span>}</span>
      {x.sources.length > 0 && <span className="ss">{x.sources.map((s) => <button key={s.label} className="src sm" aria-expanded={open?.label === s.label} onClick={() => setOpen(open?.label === s.label ? null : s)}>{s.label}</button>)}</span>}</div>
    {open && <div className="peek">{open.lines.length ? open.lines.map((l) => <p key={l.n} className={l.hit ? "hl" : ""}><span>{l.n}</span>{l.text || " "}</p>) : <p className="rec">{open.body}</p>}<Link className="lk sm" href={open.href}>Open it in the file</Link></div>}</div>;
}
/** Chooses whose path to follow. */
export function Follow({ id, options }: { id: string; options: [string, string][] }) {
  const router = useRouter(), path = usePathname();
  return <label className="ch pickr"><span className="mut">Following</span><select value={id} onChange={(e) => router.push(`${path}?id=${e.target.value}`, { scroll: false })} aria-label="Choose a submission to follow">{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;
}
