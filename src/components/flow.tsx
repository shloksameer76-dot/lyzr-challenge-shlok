"use client";
/** A flow picture. Each item runs from left to right through the groups it belongs to, as thick as its value. Point at one to follow it. */
import Link from "next/link";
import { useId, useState } from "react";

export type FlowItem = { id: string; name: string; href: string; /** Thickness. */ n: number; tag: string; hot: boolean; to: [string, string]; note: string };
type Node = { key: string; top: number; h: number };
const H = 340, GAP = 14, X = [31.5, 64, 99] as const, SHADE = ["#12757f", "#3f97a3", "#6fb3be", "#8aa9c6", "#a9b6c9"];

export function Flow({ title, sub, heads, order, items, lead, hot }: { title: string; sub: string; heads: [string, string, string]; order: [string[], string[]]; items: FlowItem[]; /** What a group is called when it is pointed at, with its total. */ lead: Record<string, string>; hot: string }) {
  const [on, setOn] = useState<string | null>(null), id = useId();
  const rank = (i: 0 | 1, k: string) => { const r = order[i].indexOf(k); return r < 0 ? 99 : r; }, all = [...items].sort((a, b) => rank(0, a.to[0]) - rank(0, b.to[0]) || rank(1, a.to[1]) - rank(1, b.to[1]) || b.n - a.n);
  const sum = all.reduce((a, x) => a + x.n, 0), scale = (H - GAP * (all.length - 1)) / sum;
  // Every column is as tall as the items together, and is spread over the same height.
  const stack = (keys: string[], size: (k: string) => number): Node[] => { const used = keys.reduce((a, k) => a + size(k), 0) * scale, gap = keys.length > 1 ? Math.min(46, (H - used) / (keys.length - 1)) : 0; let top = (H - used - gap * (keys.length - 1)) / 2; return keys.map((key) => { const h = size(key) * scale, r = { key, top, h }; top += h + gap; return r; }); };
  const groups = (i: 0 | 1) => [...new Set(all.map((x) => x.to[i]))].sort((a, b) => rank(i, a) - rank(i, b)), of = (i: 0 | 1) => (k: string) => all.filter((x) => x.to[i] === k).reduce((a, x) => a + x.n, 0);
  const one = stack(all.map((x) => x.id), (k) => all.find((x) => x.id === k)!.n), two = stack(groups(0), of(0)), three = stack(groups(1), of(1));
  const at = { a: new Map<string, number>(), b: new Map<string, number>() };
  for (const g of two) { let t = g.top; for (const x of all.filter((y) => y.to[0] === g.key)) { at.a.set(x.id, t); t += x.n * scale; } }
  for (const g of three) { let t = g.top; for (const x of all.filter((y) => y.to[1] === g.key)) { at.b.set(x.id, t); t += x.n * scale; } }
  const lit = (x: FlowItem) => on === null || on === x.id || on === `0${x.to[0]}` || on === `1${x.to[1]}`, band = (x0: number, y0: number, x1: number, y1: number, h: number) => { const m = (x0 + x1) / 2; return `M${x0} ${y0}C${m} ${y0} ${m} ${y1} ${x1} ${y1}V${y1 + h}C${m} ${y1 + h} ${m} ${y0 + h} ${x0} ${y0 + h}Z`; };
  const note = on === null ? sub : all.find((x) => x.id === on)?.note ?? lead[on];
  const watch = (k: string) => ({ onPointerEnter: () => setOn(k), onPointerLeave: () => setOn(null), onFocus: () => setOn(k), onBlur: () => setOn(null) });
  return <section className="vf"><div className="hh"><h2>{title}</h2>{all.some((x) => x.hot) && <span className="mut sm vfk"><i />{hot}</span>}</div><p className="vfn" role="status">{note}</p>
    <div className="vfh mut sm" aria-hidden="true"><span>{heads[0]}</span><span style={{ left: `${X[1]}%` }}>{heads[1]}</span><span>{heads[2]}</span></div>
    <div className="vfl" style={{ height: H }}><svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none" aria-hidden="true"><defs>{two.map((g) => { const c = SHADE[Math.max(0, rank(0, g.key)) % SHADE.length]; return <linearGradient key={g.key} id={`${id}${rank(0, g.key)}`} gradientUnits="userSpaceOnUse" x1={X[0]} y1="0" x2={X[2]} y2="0"><stop offset="0" stopColor={c} stopOpacity=".62" /><stop offset=".5" stopColor={c} stopOpacity=".34" /><stop offset="1" stopColor={c} stopOpacity=".16" /></linearGradient>; })}</defs>
        <g className="draw">{all.map((x, i) => { const h = x.n * scale, a = at.a.get(x.id)!, b = at.b.get(x.id)!; return <g key={x.id} className={`vrb ${lit(x) ? "" : "dim"} ${on === x.id ? "up" : ""}`} fill={`url(#${id}${rank(0, x.to[0])})`} {...{ onPointerEnter: () => setOn(x.id), onPointerLeave: () => setOn(null) }}><path d={band(X[0], one[i].top, X[1], a, h)} /><path d={band(X[1] + 0.7, a, X[2], b, h)} /></g>; })}</g></svg>
      {all.map((x, i) => <Link key={x.id} href={x.href} className={`vfa ${lit(x) ? "" : "dim"}`} style={{ top: one[i].top + one[i].h / 2, width: `${X[0]}%` }} aria-label={x.note} {...watch(x.id)}><span>{x.name}</span><small>{x.tag}</small></Link>)}
      {all.map((x, i) => <i key={x.id} className={`vfb ${x.hot ? "hot" : ""} ${lit(x) ? "" : "dim"}`} style={{ left: `${X[0]}%`, top: one[i].top, height: one[i].h, marginLeft: -5 }} />)}
      {([[two, 0], [three, 1]] as const).map(([set, c]) => set.map((g) => <span key={c + g.key} className={on !== null && !all.some((x) => lit(x) && x.to[c] === g.key) ? "dim" : ""}><i className="vfb" style={{ left: `${X[c + 1]}%`, top: g.top, height: g.h, background: c ? undefined : SHADE[Math.max(0, rank(0, g.key)) % SHADE.length] }} /><button type="button" className={c ? "vfg vfe" : "vfg"} style={{ left: c ? undefined : `${X[1]}%`, right: c ? `${100 - X[2]}%` : undefined, top: g.top + g.h / 2 }} aria-label={lead[`${c}${g.key}`]} {...watch(`${c}${g.key}`)}>{g.key}</button></span>))}</div></section>;
}
