import Link from "next/link";
import { TODAY } from "@/lib/copy";

export type Waiting = { id: string; name: string; days: number; said: string; mine: boolean };
const DAYS = 3, WIDTH = 17; // a label takes up about this share of the line

/** Every broker still waiting for a first reply, placed by working days. It is also the queue: choosing a name puts that file on top. */
export function WaitLine({ files, current }: { files: Waiting[]; current?: string }) {
  const at = (d: number) => Math.min(d / DAYS, 1) * 100, ends: number[] = [];
  const placed = [...files].sort((a, b) => a.days - b.days).map((f) => {
    const x = at(f.days), left = x > 100 - WIDTH, from = left ? x - WIDTH : x;
    let lane = ends.findIndex((e) => e <= from); if (lane < 0) lane = ends.length;
    ends[lane] = from + WIDTH; return { ...f, x, lane, left };
  });
  if (!placed.length) return null;
  return (
    <section className="wait" aria-label={TODAY.line}>
      <p className="label">{TODAY.line}</p>
      <ol style={{ height: ends.length * 34 + 6 }}>
        {placed.map((f) => (
          <li key={f.id} className={`${f.days > 2 ? "hot" : f.days > 1 ? "warm" : ""} ${f.mine ? "" : "theirs"} ${f.left ? "flip" : ""}`} style={{ left: `${f.x}%`, bottom: 0, height: (f.lane + 1) * 34 }}>
            {f.mine ? <Link href={`/?file=${f.id}`} scroll={false} aria-current={f.id === current ? "true" : undefined} title={f.said}>{f.name}</Link> : <span title={`${f.said}. ${TODAY.elsewhere}.`}>{f.name}</span>}
          </li>
        ))}
      </ol>
      <div className="axis" aria-hidden><i /><i /><i /></div>
      <div className="ticks" aria-hidden><span>{TODAY.now}</span><span>{TODAY.target}</span><span>{TODAY.over}</span><span>{TODAY.past}</span></div>
    </section>
  );
}
