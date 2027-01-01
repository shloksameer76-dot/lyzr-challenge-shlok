"use client";
/** A line chart to move through. Point at a week, drag across, or use the arrow keys, and the figures above follow. The part over the target is orange. */
import { useId, useState } from "react";

export type Week = { h: string; v: number | null; /** The lower, orange part, where the chart has two parts. */ low?: number; figs: [label: string, value: string, hot?: boolean][] };
/** A smooth line that never rises above or falls below the points it joins. */
function curve(p: [number, number][]) {
  const s = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0])), m = p.map((_, i) => (i === 0 ? s[0] : i === p.length - 1 ? s[i - 1] : s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i])));
  return p.map((q, i) => { if (!i) return `M${q[0]} ${q[1]}`; const o = p[i - 1], d = (q[0] - o[0]) / 3; return `C${o[0] + d} ${o[1] + m[i - 1] * d} ${q[0] - d} ${q[1] - m[i] * d} ${q[0]} ${q[1]}`; }).join("");
}
export function Scrub({ weeks, max, grid, unit, target, label }: { weeks: Week[]; max: number; grid: number[]; unit: string; target?: number; label: string }) {
  const last = weeks.length - 1, [at, setAt] = useState<number | null>(null), i = at ?? last, w = weeks[i], id = useId(), n = last;
  const x = (k: number) => (k / n) * 100, y = (v: number) => 100 - (v / max) * 100, pts = weeks.flatMap((q, k): [number, number][] => (q.v === null ? [] : [[x(k), y(q.v)]])), line = curve(pts), end = pts[pts.length - 1][0];
  const two = weeks.some((q) => q.low !== undefined), low = two ? curve(weeks.flatMap((q, k): [number, number][] => (q.v === null ? [] : [[x(k), y(q.low ?? 0)]]))) : "", cut = target ? y(target) : 0;
  const move = (e: React.PointerEvent<HTMLDivElement>) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(n, Math.round(((e.clientX - b.left) / b.width) * n)))); };
  const keys = (e: React.KeyboardEvent) => { const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n }[e.key]; if (to === undefined) return; e.preventDefault(); setAt(Math.max(0, Math.min(n, to))); };
  const dot = (v: number, warm: boolean) => <span className={`sd ${warm ? "hot" : ""}`} style={{ left: `${x(i)}%`, top: `${y(v)}%` }} />;
  return <><div className="figs" aria-hidden="true">{w.figs.map(([k, v, hot]) => <span key={k}>{k}<b className={hot ? "red" : ""}>{v}</b></span>)}</div>
    <div className="sc"><div className="sa" role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={weeks.length} aria-valuenow={i + 1} aria-valuetext={`${w.h}. ${w.figs.map((f) => `${f[0]}: ${f[1]}`).join(". ")}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}>
        {grid.map((g) => <span key={g} className="gl" style={{ bottom: `${(g / max) * 100}%` }}><small>{g}{unit}</small></span>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs>
          <linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#12757f" stopOpacity=".55" /><stop offset="1" stopColor="#93c5cf" stopOpacity=".08" /></linearGradient>
          <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={cut || 100}><stop offset="0" stopColor="#eb5934" stopOpacity=".6" /><stop offset="1" stopColor="#eb5934" stopOpacity={target ? ".1" : ".25"} /></linearGradient>
          <clipPath id={`${id}o`}><rect x="0" y="0" width="100" height={cut} /></clipPath><clipPath id={`${id}u`}><rect x="0" y={cut} width="100" height={100 - cut + 2} /></clipPath></defs>
          <g className="draw"><g clipPath={`url(#${id}u)`}><path d={`${line}L${end} 100L0 100Z`} fill={`url(#${id}a)`} /><path d={line} className="sl" /></g>
            {target && <g clipPath={`url(#${id}o)`}><path d={`${line}L${end} ${cut}L0 ${cut}Z`} fill={`url(#${id}b)`} /><path d={line} className="sl hot" /></g>}
            {two && <><path d={`${low}L${end} 100L0 100Z`} fill={`url(#${id}b)`} /><path d={low} className="sl hot" /></>}</g></svg>
        {target && <span className="sg" style={{ top: `${cut}%` }}><small>Target</small></span>}
        {at !== null && <span className="scx" style={{ left: `${x(i)}%` }} />}{w.v !== null && <>{dot(w.v, !!target && w.v > target)}{two && dot(w.low ?? 0, true)}</>}</div>
      <div className="st2" aria-hidden="true">{at !== null && at !== last ? <span style={{ left: `${x(i)}%` }} className={i === 0 ? "s0" : i >= n - 1 ? "s9" : ""}>{w.h}</span> : <><span className="s0" style={{ left: 0 }}>{weeks[0].h.replace("Week of ", "")}</span><span style={{ left: `${x(3)}%` }}>{weeks[3].h.replace("Week of ", "")}</span><span className="s9" style={{ left: "100%" }}>Now</span></>}</div></div></>;
}
