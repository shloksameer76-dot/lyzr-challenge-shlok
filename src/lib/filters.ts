/** The lists people can open, and who is on them. The numbers on Home, Reports and Intelligence link here, so they are counted from the same tests. */
import type { Role } from "./domain";
import type { Row } from "./view";

export type Me = { id: string; name: string; role: Role };
export type Filter = [title: string, test: (r: Row, me: Me) => boolean];
export const WEEK = 7 * 86_400_000;
export const thisWeek = (iso: string | null | undefined, now = Date.now()) => !!iso && now - Date.parse(iso) < WEEK;
export const withUnderwriter = (r: Row) => r.holder === "u2" || r.holder === "u3" || r.holder === "u5";
export const OPEN: Record<string, Filter> = {
  "": ["All open", () => true], over: ["Waiting over a day", (r) => r.late], missing: ["Missing information", (r) => r.asks || r.settle || r.status === "broker"], ready: ["Ready to pass on", (r) => r.status === "review" && !r.asks && !r.settle && !r.stale && !r.reading], uw: ["With an underwriter", withUnderwriter],
  emails: ["Emails to approve", (r) => r.asks], maya: ["With Maya", (r) => r.holder === "u1"], rob: ["With Rob", (r) => r.holder === "u2"], helen: ["With Helen", (r) => r.holder === "u5"], ingrid: ["With Ingrid", (r) => r.holder === "u3"], brokers: ["With brokers", (r) => r.holder === "broker"], mine: ["Needs you", (r, me) => r.holder === me.id], minelate: ["Yours, waiting over a day", (r, me) => r.holder === me.id && r.late],
};
export const SHUT: Record<string, Filter> = {
  decided: ["Decided", () => true], week: ["Decided this week", (r) => thisWeek(r.decided!.at)], against: ["Went against the agents", (r) => r.decided!.differs], againstweek: ["Went against the agents this week", (r) => r.decided!.differs && thisWeek(r.decided!.at)], bymine: ["You decided this week", (r, me) => r.decided!.by === me.name && thisWeek(r.decided!.at)], noreason: ["Missing a reason", (r) => !r.decided!.reason], changed: ["Changed after signing", () => false], read: ["Records to read", (r) => !r.decided!.read && (r.decided!.differs || r.decided!.act === "decline")],
};
/** The submissions on one list. */
export const listed = (rows: Row[], key: string, me: Me) => { const shut = SHUT[key], [, test] = shut ?? OPEN[key] ?? OPEN[""]; return rows.filter((r) => !!r.decided === !!shut && test(r, me)); };
