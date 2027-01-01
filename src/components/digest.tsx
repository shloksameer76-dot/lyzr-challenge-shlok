"use client";
/** What the agents did since this person last looked: the documents they read, what they caught in them, and what is now ready for this person. */
import Link from "next/link";
import { useState } from "react";
import { Glyph, Ic, type GlyphName } from "./icons";

export type Did = { id: string; name: string; href: string; docs: number; /** Values read from the documents. */ values: number; caught: number; /** What it left for this person, if anything. */ end?: string; then?: string };
export type Stage = { icon: GlyphName; n: number; label: string; sub: string; href: string; /** What one of them is, after the number. */ unit?: string };
export type News = { who: string; text: string; href: string };
const H = 236, A = 0, N = 31, C = 55, E = 80;
const bend = (x0: number, y0: number, x1: number, y1: number) => { const m = (x0 + x1) / 2; return `C${m} ${y0} ${m} ${y1} ${x1} ${y1}`; };
const spread = (n: number, pad = 6) => (i: number) => (n === 1 ? H / 2 : pad + (i * (H - pad * 2)) / (n - 1));

const Head = ({ s }: { s: Stage }) => <Link href={s.href} className="dh"><Glyph n={s.icon} /><b>{s.n}</b><span>{s.label}<small>{s.sub}</small></span></Link>;
const note = (d: Did) => `${d.name}: ${d.docs} ${d.docs === 1 ? "document" : "documents"} read, ${d.caught ? `${d.caught} ${d.caught === 1 ? "thing" : "things"} caught` : "nothing caught"}${d.then ? `. ${d.then}` : ""}`;

/** One line for every document, drawn through its submission to each thing caught in it, and on to what is ready. */
function Threads({ did, stages, ends }: { did: Did[]; stages: Stage[]; ends: string }) {
  const [on, setOn] = useState<string | null>(null), all = [...did].sort((a, b) => Number(!!b.end) - Number(!!a.end) || b.caught - a.caught), docs = all.reduce((a, d) => a + d.docs, 0), caught = all.reduce((a, d) => a + d.caught, 0), out = all.filter((d) => d.end);
  const gap = 1.6, da = spread(docs + gap * (all.length - 1), 2), ca = spread(Math.max(caught, 1)), ea = (i: number) => (H / out.length) * (i + 0.5);
  let a = 0, c = 0; const drawn = all.map((d) => { const from = Array.from({ length: d.docs }, (_, i) => da(a + i)), to = Array.from({ length: d.caught }, (_, i) => ca(c + i)); a += d.docs + gap; c += d.caught; const mid = from.reduce((x, y) => x + y, 0) / from.length; return { d, from, to, mid, end: d.end ? ea(out.indexOf(d)) : null }; });
  const picked = all.find((d) => d.id === on), watch = (id: string) => ({ onPointerEnter: () => setOn(id), onPointerLeave: () => setOn(null), onFocus: () => setOn(id), onBlur: () => setOn(null) }), dim = (id: string) => (on && on !== id ? "dim" : "");
  return <div className="dg"><div className="dhs">{stages.map((s, i) => <span key={s.label} style={{ left: `${[A, C, E][i]}%` }}><Head s={s} /></span>)}</div>
    <div className="dt" style={{ height: H }}><svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="dga" gradientUnits="userSpaceOnUse" x1="0" x2={E} y1="0" y2="0"><stop offset="0" stopColor="#93c5cf" /><stop offset=".36" stopColor="#12757f" /><stop offset=".7" stopColor="#12757f" /><stop offset="1" stopColor="#0f6a74" /></linearGradient><linearGradient id="dgb" gradientUnits="userSpaceOnUse" x1="0" x2={C + 14} y1="0" y2="0"><stop offset="0" stopColor="#93c5cf" /><stop offset=".42" stopColor="#5aa7b3" /><stop offset=".8" stopColor="#5aa7b3" stopOpacity=".7" /><stop offset="1" stopColor="#5aa7b3" stopOpacity="0" /></linearGradient><linearGradient id="dgc" gradientUnits="userSpaceOnUse" x1="0" x2={N + 16} y1="0" y2="0"><stop offset="0" stopColor="#93c5cf" /><stop offset=".66" stopColor="#5aa7b3" /><stop offset="1" stopColor="#5aa7b3" stopOpacity="0" /></linearGradient></defs>
        <g className="draw">{drawn.map(({ d, from, to, mid, end }) => <g key={d.id} className={`th ${dim(d.id)} ${on === d.id ? "up" : ""}`} stroke={`url(#${end !== null ? "dga" : to.length ? "dgb" : "dgc"})`}>
          {from.map((y, i) => <path key={`f${i}`} d={`M0 ${y}${bend(0, y, N, mid)}`} />)}
          {to.map((y, i) => <path key={`t${i}`} d={`M${N} ${mid}${bend(N, mid, C, y)}${end === null ? `L${C + 14} ${y}` : bend(C, y, E, end)}`} />)}
          {!to.length && <path d={`M${N} ${mid}${end === null ? `L${N + 16} ${mid}` : bend(N, mid, E, end)}`} />}</g>)}</g></svg>
      {drawn.map(({ d, to, mid }) => <span key={d.id} className={dim(d.id)}>{to.map((y, i) => <i key={i} className={d.end ? "dq" : "dq q"} style={{ left: `${C}%`, top: y }} />)}<Link href={d.href} className="nd" aria-label={note(d)} style={{ left: `${N}%`, top: mid }} {...watch(d.id)}><i /></Link></span>)}
      {drawn.map(({ d, end }) => end !== null && <Link key={d.id} href={d.href} className={`en ${dim(d.id)}`} style={{ left: `${E}%`, top: end }} {...watch(d.id)}><i />{d.end}</Link>)}
      {/* The whole band of a submission answers to the pointer, not only its dot. */}
      {drawn.map(({ d, from }) => <span key={d.id} className="bd" style={{ top: from[0] - 3, height: from[from.length - 1] - from[0] + 6, width: `${N - 2}%` }} {...{ onPointerEnter: () => setOn(d.id), onPointerLeave: () => setOn(null) }} />)}</div>
    <p className="dn" role="status">{picked ? note(picked) : ends}</p></div>;
}
const LINES = 120;
/** One shape that narrows from everything the agents read to the few things that need this person. Its height at each figure is the figure. */
function Taper({ did, stages }: { did: Did[]; stages: Stage[] }) {
  const [on, setOn] = useState<number | null>(null), top = Math.max(...stages.map((s) => s.n), 1), X = [0, 40, 74, 100], at = [0, 1, 2, 2].map((i) => Math.max(stages[i].n / top, 0.03) * 100), y = (v: number) => 100 - v;
  const line = `M0 ${y(at[0])}${[1, 2, 3].map((i) => bend(X[i - 1], y(at[i - 1]), X[i], y(at[i]))).join("")}`, caught = [...did].filter((d) => d.caught).sort((a, b) => b.caught - a.caught), ends = did.filter((d) => d.end);
  const say = [`${did.length} submissions: ${did.slice(0, 4).map((d) => d.name.split(" ")[0]).join(", ")}${did.length > 4 ? ` and ${did.length - 4} more` : ""}`, caught.slice(0, 2).map((d) => `${d.name.split(" ")[0]} ${d.caught}`).join(", ") + (caught.length > 2 ? ` and ${caught.length - 2} more` : ""), ends.map((d) => d.end).join(", ")];
  return <div className="tp">{stages.map((s, i) => <Link key={s.label} href={s.href} className={`tc ${on !== null && on !== i ? "off" : ""}`} style={{ left: `${X[i]}%`, width: `${X[i + 1] - X[i]}%` }} onPointerEnter={() => setOn(i)} onPointerLeave={() => setOn(null)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}><Glyph n={s.icon} /><b>{s.n}</b><span>{s.label}<small>{on === i ? say[i] : s.sub}</small></span></Link>)}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="tpa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#12757f" stopOpacity=".34" /><stop offset="1" stopColor="#12757f" stopOpacity="0" /></linearGradient><linearGradient id="tpl" gradientUnits="userSpaceOnUse" x1="0" x2="100" y1="0" y2="0"><stop offset="0" stopColor="#93c5cf" /><stop offset=".55" stopColor="#12757f" /></linearGradient><clipPath id="tpc"><path d={`${line}V100H0Z`} /></clipPath></defs>
      <g className="draw"><path d={`${line}V100H0Z`} fill="url(#tpa)" /><g clipPath="url(#tpc)">{Array.from({ length: LINES + 1 }, (_, k) => { const x = (k / LINES) * 100; return <path key={k} d={`M${x} 0V100`} className={`dl ${on !== null && x >= X[on] && x <= X[on + 1] ? "on" : ""}`} />; })}</g><path d={line} className="sl" stroke="url(#tpl)" /></g></svg></div>;
}
/** Three figures, each over a small chart with one bar for every submission. */
function Trio({ did, stages }: { did: Did[]; stages: Stage[] }) {
  const [on, setOn] = useState<string | null>(null), all = [...did].sort((a, b) => b.caught - a.caught || b.docs - a.docs), n = (d: Did, i: number) => [d.docs, d.caught, d.end ? 1 : 0][i], d0 = all.find((d) => d.id === on);
  return <div className="tr">{stages.map((s, i) => { const max = Math.max(...all.map((d) => n(d, i)), 1); return <div key={s.label}><Link href={s.href} className="dh"><Glyph n={s.icon} /><b>{d0 ? n(d0, i) : s.n}</b><span>{s.label}<small>{d0 ? d0.name : s.sub}</small></span></Link>
    <div className="tb_">{all.map((d) => <Link key={d.id} href={d.href} tabIndex={i ? -1 : 0} aria-hidden={i > 0 || undefined} aria-label={note(d)} className={on === d.id ? "on" : ""} onPointerEnter={() => setOn(d.id)} onPointerLeave={() => setOn(null)} onFocus={() => setOn(d.id)} onBlur={() => setOn(null)}><i style={{ height: n(d, i) ? `${(n(d, i) / max) * (i === 2 ? 60 : 100)}%` : 2 }} className={n(d, i) ? "" : "z"} /></Link>)}</div></div>; })}</div>;
}
/** Many small squares become a few large ones: a square for each value read, each thing caught, and each thing now ready. Pointing at one lights up its submission in all three. */
function Few({ did, stages, every, mine }: { did: Did[]; stages: Stage[]; every: string; mine: string }) {
  const [on, setOn] = useState<string | null>(null), all = [...did].sort((a, b) => Number(!!b.end) - Number(!!a.end) || b.caught - a.caught), d = all.find((x) => x.id === on), values = all.reduce((a, x) => a + x.values, 0), ends = all.filter((x) => x.end);
  const cols = [{ t: "Read", r: every, n: d ? d.values : values, u: d ? `values in ${d.docs} ${d.docs === 1 ? "document" : "documents"}` : `values in ${stages[0].n} documents`, href: stages[0].href, each: (x: Did) => x.values },
    { t: "Caught", r: stages[1].sub, n: d ? d.caught : stages[1].n, u: (d ? d.caught : stages[1].n) === 1 ? "thing to look at" : "things to look at", href: stages[1].href, each: (x: Did) => x.caught }];
  const c = (x: Did) => `${x.end ? "yo" : ""} ${on ? (on === x.id ? "on" : "off") : ""}`, over = (e: React.SyntheticEvent) => setOn((e.target as HTMLElement).closest<HTMLElement>("[data-s]")?.dataset.s ?? null);
  return <div className="fw" onPointerOver={over} onPointerLeave={() => setOn(null)} onFocus={over} onBlur={() => setOn(null)}>
    {cols.map((k, i) => <div key={k.t}><div className="ft"><b>{k.t}</b><span>{k.r}</span></div><Link href={k.href} className="fv_"><b>{k.n}</b><span>{k.u}</span></Link>
      <div className={`fq q${i}`} aria-hidden="true">{all.flatMap((x) => Array.from({ length: k.each(x) }, (_, j) => <i key={x.id + j} data-s={x.id} className={c(x)} />))}</div></div>)}
    <div><div className="ft"><b>{stages[2].label}</b><span>{stages[2].sub}</span></div><Link href={stages[2].href} className="fv_"><b>{d ? (d.end ? 1 : 0) : stages[2].n}</b><span>{stages[2].unit}</span></Link>
      <div className="fq q2" style={{ "--n": Math.max(ends.length, 3) } as React.CSSProperties}>{ends.map((x) => <Link key={x.id} href={x.href} data-s={x.id} className={c(x)} aria-label={note(x)}><b>{x.name.split(" ")[0]}</b>{x.end !== x.name && <span>{x.end}</span>}</Link>)}</div></div>
    <p className="fk_" role="status">{d ? <b>{note(d)}</b> : <><i className="yo" />{mine}<i />With others</>}</p></div>;
}
/** The same three figures as one sentence, each a link. */
function Says({ stages, tail }: { stages: Stage[]; tail: string }) {
  const [a, b, c] = stages, W = ({ s, t }: { s: Stage; t: string }) => <Link href={s.href}><Glyph n={s.icon} />{s.n} {t}</Link>;
  return <p className="sy">The agents read <W s={a} t={a.n === 1 ? "document" : "documents"} />, caught <W s={b} t={b.n === 1 ? "thing" : "things"} /> and left <W s={c} t={tail} />.</p>;
}
export function Digest({ look, news, tail, every, mine, ...p }: { look: string; tail: string; every: string; mine: string; did: Did[]; stages: Stage[]; ends: string; news: News[] }) {
  return <>{look === "1" ? <Threads {...p} /> : look === "G" ? <Few did={p.did} stages={p.stages} every={every} mine={mine} /> : look === "E" ? <Trio {...p} /> : look === "F" ? <Says stages={p.stages} tail={tail} /> : <Taper {...p} />}
    {news.length > 0 && <ul className="dw">{news.map((x) => <li key={x.text}><Link href={x.href}><span className="av">{x.who.split(" ").map((w) => w[0]).join("")}</span><span>{x.text}</span><Ic n="arrow-right" s={14} /></Link></li>)}</ul>}</>;
}
