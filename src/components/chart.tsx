/** The two graphs on Home and Reports. Both are moved through week by week. */
import Link from "next/link";
import { count } from "@/lib/format";
import { Scrub, type Week } from "./scrub";

const weeks = (now: Date) => { const monday = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * 86_400_000); return [7, 6, 5, 4, 3, 2, 1, 0].map((n) => (n ? "Week of " + new Date(monday.getTime() - n * 7 * 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "This week")); };
const days = (x: number) => `${x} ${x === 1 ? "day" : "days"}`;

/** Sample history: the seven weeks before the product was opened. This week is worked out from the stored records. */
const WAITED = [3, 3.1, 2.7, 2.2, 1.8, 1.4, 1.1], AGREED = [[12, 1], [11, 2], [13, 1], [10, 2], [12, 0], [11, 1], [9, 1]];

export function WaitChart({ average, now, more }: { average: number | null; now: Date; more: React.ReactNode }) {
  const w = weeks(now), list = [...WAITED, average === null ? null : +average.toFixed(1)].map((x, i): Week => ({ h: w[i], v: x, figs: [[i === 7 ? "First answer this week" : "First answer", x === null ? "None yet" : days(x)], x !== null && x > 1 ? ["Over target", days(+(x - 1).toFixed(1)), true] : ["Target", "Same day"]] }));
  return <section className="gc"><header><h2>How long brokers wait</h2>{more}</header>
    <Scrub weeks={list} target={1} max={3.6} grid={[0, 1, 2, 3]} unit="d" label="Average working days to a first answer, by week" /><footer>Earlier weeks are sample history</footer></section>;
}
export function AgreeChart({ ok, against, now }: { ok: number; against: number; now: Date }) {
  const w = weeks(now), list = [...AGREED, [ok, against]].map(([a, b], i): Week => ({ h: w[i], v: a + b, low: b, figs: [[i === 7 ? "Matched this week" : "Matched", `${a} of ${a + b}`], ["Went against", String(b), b > 0]] }));
  return <section className="gc"><header><h2>People and the agents</h2><Link className="lk" href="/records?show=againstweek">See which</Link></header>
    <Scrub weeks={list} max={17} grid={[0, 5, 10, 15]} unit="" label={`Decisions by week. This week ${count(ok + against, "decision")}`} />
    <footer className="lg"><em style={{ "--c": "#7fb4bd" } as React.CSSProperties}>Decided</em><em style={{ "--c": "var(--or)" } as React.CSSProperties}>Went against</em><span style={{ marginLeft: "auto" }}>Earlier weeks are sample history</span></footer></section>;
}
