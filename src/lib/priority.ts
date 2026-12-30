/** Decides what comes first on Today. The order is worked out here, in code, and the page always says why. */
import { WHY } from "./copy";
import type { ListRow } from "./submissions";
import type { Role, Status } from "./domain";
import { bestFact } from "./guidelines";

/** Assumption: Tarnfield wants a first response within one working day. Today it takes three on average. */
export const TARGET_DAYS = 1, BEFORE_DAYS = 3;
const DAY = 86_400_000;

/** Days between two moments, leaving out Saturdays and Sundays. */
export function workingDays(from: Date, to: Date): number {
  let ms = 0;
  for (let t = from.getTime(); t < to.getTime(); ) {
    const next = Math.min(to.getTime(), Math.floor(t / DAY) * DAY + DAY), d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) ms += next - t;
    t = next;
  }
  return ms / DAY;
}
export function urgency(s: ListRow, now = new Date()) {
  const waited = workingDays(new Date(s.received_at), now), facts = s.result?.facts ?? [];
  const rivals = bestFact(facts, "competing_insurers")?.norm === "yes";
  const starts = s.effective_date ? Math.ceil((Date.parse(s.effective_date) - now.getTime()) / DAY) : undefined;
  const action = s.result?.recommendation?.action;
  const why: string[] = [];
  let score = s.first_response_at ? 0 : waited * 3;
  if (!s.first_response_at && waited > TARGET_DAYS) why.push(WHY.late);
  if (rivals) { score += 3; why.push(WHY.rivals); }
  if (starts !== undefined && starts <= 30) { score += starts <= 21 ? 4 : 2; why.push(WHY.starts(starts)); }
  if (action === "quote") score += 2;
  if (action === "decline") score -= 3;
  return { score, why, late: !s.first_response_at && waited > TARGET_DAYS };
}
export function ago(d: Date | string, now = new Date()) {
  const m = Math.max(0, Math.round((now.getTime() - new Date(d).getTime()) / 60_000));
  if (m < 60) return m < 2 ? "just now" : `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(h / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}
export const day = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
export const when = (d: Date | string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short" });

/** The files this person can finish now, most urgent first. Everything on Today, and "next file", follows this one list. */
export function queueFor(user: { role: Role }, all: ListRow[]) {
  const wanted: Status[] = { assistant: ["review"], underwriter: ["underwriter"], senior: ["referred"], compliance: [] }[user.role] as Status[];
  return all.filter((s) => (wanted.includes(s.status) && s.run_status !== "running") || (user.role === "assistant" && s.status === "new" && s.run_status === "failed")).sort((a, b) => urgency(b).score - urgency(a).score);
}
/** How long the broker has gone without a reply. Undefined once they have had one. */
export const waiting = (s: { received_at: Date; first_response_at: Date | null }) => (s.first_response_at ? undefined : ago(s.received_at).replace(" ago", ""));
