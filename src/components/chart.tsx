/** The two graphs on Home. Plain markup and CSS: at rest each week is one soft column, and on hover or keyboard focus it splits into its two parts. */
import Link from "next/link";
import { count } from "@/lib/format";

type Col = { h: string; tot: string; top: string | number; now?: boolean; parts: [number, "nv" | "or" | "ov"][]; rows: [string, string | number, string][] };
function Plot({ cols, max, grid, unit, target, label }: { cols: Col[]; max: number; grid: number[]; unit: string; target?: number; label: string }) {
  const sum = (c: Col) => c.parts.reduce((a, p) => a + p[0], 0), ticks = [0, 3, 5, 7];
  return <div className="plot" role="group" aria-label={label}>
    <div className="pa">{grid.map((g) => <span key={g} className="gl" style={{ bottom: `${(g / max) * 100}%` }}><small>{g}{unit}</small></span>)}
      <div className="pb">{target ? <span className="tg" style={{ bottom: `${(target / max) * 100}%` }} /> : null}
        {cols.map((c, i) => <i key={c.h} tabIndex={0} role="img" aria-label={`${c.h}: ${c.tot}.${c.rows.length ? ` ${c.rows.map((r) => `${r[0]} ${r[1]}`).join(", ")}` : ""}`} className={`${i < cols.length / 3 ? "el" : i > cols.length * 0.6 ? "er" : ""} ${c.now ? "cur" : ""}`}>
          <small style={{ bottom: `${(Math.max(sum(c), target ?? 0) / max) * 100}%` }}>{c.top}</small>
          <span className="st_" style={{ height: `${(sum(c) / max) * 100}%` }}>{c.parts.filter((p) => p[0]).map((p) => <u key={p[1]} className={p[1]} style={{ flex: p[0] * 100 }} />)}</span>
          <span className="tip"><span className="th"><b>{c.h}</b><b>{c.tot}</b></span>{c.rows.map((r) => <span key={r[0]}><em style={{ background: `var(--${r[2]})` }} />{r[0]}<b>{r[1]}</b></span>)}</span>
        </i>)}
      </div>
    </div>
    <div className="px">{ticks.map((i) => <span key={i} style={{ left: `${((i + 0.5) / cols.length) * 100}%` }}>{i === 7 ? "Now" : cols[i].h.replace("Week of ", "")}</span>)}</div>
  </div>;
}
const weeks = (now: Date) => { const monday = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * 86_400_000); return [7, 6, 5, 4, 3, 2, 1, 0].map((n) => (n ? "Week of " + new Date(monday.getTime() - n * 7 * 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "This week")); };
const days = (x: number) => `${x} ${x === 1 ? "day" : "days"}`;

/** Sample history: the seven weeks before the product was opened. This week is worked out from the stored records. */
const WAITED = [3, 3.1, 2.7, 2.2, 1.8, 1.4, 1.1], AGREED = [[12, 1], [11, 2], [13, 1], [10, 2], [12, 0], [11, 1], [9, 1]];

export function WaitChart({ average, now, more }: { average: number | null; now: Date; more: React.ReactNode }) {
  const w = weeks(now), cols = [...WAITED, average === null ? 0 : +average.toFixed(1)].map((x, i): Col => ({ h: w[i], now: i === 7, top: i === 7 && average === null ? "" : x.toFixed(1), tot: i === 7 && average === null ? "No first answers yet" : `${x.toFixed(1)} days`, parts: [[Math.max(0, x - 1), "ov"], [Math.min(1, x), "nv"]], rows: i === 7 && average === null ? [] : [["Up to target", Math.min(1, x).toFixed(1), "nv"], ...(x > 1 ? [["Over target", (x - 1).toFixed(1), "or"] as Col["rows"][0]] : [])] }));
  return <section className="gc"><header><h2>How long brokers wait</h2>{more}</header>
    <div className="figs"><span>First answer this week<b>{average === null ? "None yet" : days(+average.toFixed(1))}</b></span><span className="tk">Target<b>Same day</b></span></div>
    <Plot target={1} cols={cols} max={3.6} grid={[0, 1, 2, 3]} unit="d" label="Average working days to a first answer, by week" /><footer>Earlier weeks are sample history</footer></section>;
}
export function AgreeChart({ ok, against, now }: { ok: number; against: number; now: Date }) {
  const w = weeks(now), cols = [...AGREED, [ok, against]].map(([a, b], i): Col => ({ h: w[i], now: i === 7, top: a + b, tot: a + b ? `${a + b} decided` : "None decided yet", parts: [[b, "or"], [a, "nv"]], rows: a + b ? [["Matched", a, "nv"], ["Went against", b, "or"]] : [] }));
  return <section className="gc"><header><h2>People and the agents</h2><Link className="lk" href="/records?show=againstweek">See which</Link></header>
    <div className="figs"><span>Matched this week<b>{ok} of {ok + against}</b></span><span>Went against<b>{against}</b></span></div>
    <Plot cols={cols} max={17} grid={[0, 5, 10, 15]} unit="" label={`Decisions by week. This week ${count(ok + against, "decision")}`} />
    <footer className="lg"><em style={{ "--c": "linear-gradient(90deg, var(--foam) 50%, var(--nv) 50%)" } as React.CSSProperties}>Matched</em><em style={{ "--c": "var(--or)" } as React.CSSProperties}>Went against</em><span style={{ marginLeft: "auto" }}>Earlier weeks are sample history</span></footer></section>;
}
/** Which open submission has which kind of problem. A darker square means more of them. */
export function HeatChart({ rows, kinds }: { rows: { name: string; href: string; cells: number[] }[]; kinds: readonly string[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.cells)), all = rows.reduce((a, r) => a + r.cells.reduce((x, y) => x + y, 0), 0);
  return !all ? null : <section className="heat"><div className="hh rule"><h2>What the agents caught</h2><span className="mut sm">{count(all, "thing")} in {count(rows.length, "open submission")}</span></div>
    <div className="hm"><div className="hg">{rows.map((r) => <Link key={r.name} href={r.href} aria-label={`${r.name}: ${kinds.map((k, i) => `${k} ${r.cells[i]}`).join(", ")}`}><span>{r.name}</span>{r.cells.map((n, i) => <i key={kinds[i]} title={`${kinds[i]}: ${n}`} style={{ background: `color-mix(in srgb, var(--nv) ${Math.round((n / max) * 100)}%, #eaf4f7)`, color: n / max > 0.85 ? "#fff" : undefined }}>{n || ""}</i>)}</Link>)}
      <div className="hx" aria-hidden="true"><span />{kinds.map((k) => <span key={k}>{k}</span>)}</div></div>
      <div className="hk" aria-hidden="true"><i /><span><b>{max}</b><b>0</b></span></div></div></section>;
}
