/** Small pieces used on several pages. */
import { span } from "@/lib/format";

const TINT = ["#d9dde3", "#dfe2e7", "#e3e6ea", "#d5dbe2", "#d3dae1", "#e0e3e8", "#dbe0e6", "#d6dce3"];
export const Av = ({ name, i = 4 }: { name: string; i?: number }) => <span className="av" style={{ background: TINT[i % 8] }}>{name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span>;
export function WaitBar({ days }: { days: number }) {
  const d = days >= 2 ? Math.round(days) : days, title = `Waiting ${span(days)}. Our target is a first answer the same day.`;
  return <span className="bar4" role="img" aria-label={title} title={title} style={{ display: "inline-flex", width: 54, marginLeft: 8, verticalAlign: "middle" }}>{[0, 1, 2].map((i) => <i key={i}><u style={{ width: `${Math.max(0, Math.min(1, d - i)) * 100}%`, background: `var(--${days > 1 ? "or" : "nv"})` }} /></i>)}</span>;
}
