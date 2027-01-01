/** Small pieces used on several pages. */
import { span } from "@/lib/format";

const TINT = ["#c4dcd4", "#d3e3e4", "#dbe9e4", "#c9dde0", "#b9d5cb", "#dce6e8", "#cfe3dc", "#c2d9dc"];
export const Av = ({ name, i = 4 }: { name: string; i?: number }) => <span className="av" style={{ background: TINT[i % 8] }}>{name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span>;
export function WaitBar({ days }: { days: number }) {
  const d = days >= 2 ? Math.round(days) : days, title = `Waiting ${span(days)}. Our target is a first answer the same day.`;
  return <span className="bar4" role="img" aria-label={title} title={title} style={{ display: "inline-flex", width: 54, marginLeft: 8, verticalAlign: "middle" }}>{[0, 1, 2].map((i) => <i key={i}><u style={{ width: `${Math.max(0, Math.min(1, d - i)) * 100}%`, background: `var(--${days > 1 ? "or" : "nv"})` }} /></i>)}</span>;
}
