import { PROTECTION, plural, short, type Building } from "@/lib/schedule";

/** Each building drawn to the share of value it carries, and marked with how it is protected. */
export function ScheduleStrip({ buildings, labels = false }: { buildings: Building[]; labels?: boolean }) {
  const total = buildings.reduce((n, b) => n + b.value, 0);
  if (!buildings.length || !total) return null;
  const caption = `${plural(buildings.length, "building")}, ${short(total)}`;
  if (!labels) return <span className="strip-wrap"><span className="strip" aria-hidden>{buildings.map((b) => <i key={b.location} className={b.protection} style={{ flexGrow: Math.max(b.value, total * 0.06) }} title={`${b.place}: ${short(b.value)}, ${PROTECTION[b.protection].toLowerCase()}`} />)}</span><span className="strip-cap">{caption}</span></span>;
  return (
    <ul className="plots" aria-label={`Schedule of locations: ${caption}`}>
      {buildings.map((b) => <li key={b.location} style={{ flexGrow: Math.max(b.value, total * 0.18) }}><i className={b.protection} aria-hidden /><strong>{b.place.charAt(0).toUpperCase() + b.place.slice(1)}</strong><span className="light">{short(b.value)}</span><span className={`small ${b.protection === "full" ? "muted" : "warn-text"}`}>{PROTECTION[b.protection]}</span></li>)}
    </ul>
  );
}
