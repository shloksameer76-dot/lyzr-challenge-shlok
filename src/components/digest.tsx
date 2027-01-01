"use client";
/** What the agents did since this person last looked: the documents they read, what they caught in them, and what is now ready for this person. */
import Link from "next/link";
import { useState } from "react";
import { Duo, Ic, type DuoName } from "./icons";

export type Did = { id: string; name: string; href: string; docs: number; caught: number; /** What it left for this person, if anything. */ end?: string };
export type Stage = { icon: DuoName; n: number; label: string; sub: string; href: string };
export type News = { who: string; text: string; href: string };
const H = 236, A = 0, N = 31, C = 55, E = 80;
const bend = (x0: number, y0: number, x1: number, y1: number) => { const m = (x0 + x1) / 2; return `C${m} ${y0} ${m} ${y1} ${x1} ${y1}`; };
const spread = (n: number, pad = 6) => (i: number) => (n === 1 ? H / 2 : pad + (i * (H - pad * 2)) / (n - 1));

const Head = ({ s }: { s: Stage }) => <Link href={s.href} className="dh"><Duo n={s.icon} s={26} /><b>{s.n}</b><span>{s.label}<small>{s.sub}</small></span></Link>;
const note = (d: Did) => `${d.name}: ${d.docs} ${d.docs === 1 ? "document" : "documents"} read, ${d.caught ? `${d.caught} ${d.caught === 1 ? "thing" : "things"} caught` : "nothing caught"}${d.end ? `. ${d.end}` : ""}`;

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
/** Three figures to choose from, and the submissions behind the one chosen. */
function Columns({ did, stages }: { did: Did[]; stages: Stage[] }) {
  const [at, setAt] = useState(0), n = (d: Did, i: number) => [d.docs, d.caught, d.end ? 1 : 0][i], all = [...did].sort((a, b) => b.caught - a.caught);
  return <div className="dc"><div>{stages.map((s, i) => <button key={s.label} type="button" aria-pressed={i === at} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)}><Duo n={s.icon} s={26} /><b>{s.n}</b><span>{s.label}<small>{s.sub}</small></span></button>)}</div>
    <div className="dp">{all.map((d) => <Link key={d.id} href={d.href} aria-label={note(d)}><b>{n(d, at) || ""}</b><span>{Array.from({ length: 7 }, (_, j) => <i key={j} className={j < n(d, at) ? "y" : ""} style={{ transitionDelay: `${j * 25}ms` }} />)}</span><small>{d.name.split(" ")[0]}</small></Link>)}</div></div>;
}
const Open = ({ stages }: { stages: Stage[] }) => <div className="do">{stages.map((s) => <Link key={s.label} href={s.href}><span className="di"><Duo n={s.icon} s={84} /></span><b>{s.n}</b><span>{s.label}</span><small>{s.sub}</small></Link>)}</div>;
export function Digest({ look, news, ...p }: { look: string; did: Did[]; stages: Stage[]; ends: string; news: News[] }) {
  return <>{look === "2" ? <Columns {...p} /> : look === "3" ? <Open stages={p.stages} /> : <Threads {...p} />}
    {news.length > 0 && <ul className="dw">{news.map((x) => <li key={x.text}><Link href={x.href}><span className="av">{x.who.split(" ").map((w) => w[0]).join("")}</span><span>{x.text}</span><Ic n="arrow-right" s={14} /></Link></li>)}</ul>}</>;
}
