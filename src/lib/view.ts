/** Turns a stored submission into the lines people read. Everything here is worked out from the file, so it is the same for a sample and for a submission added a minute ago. */
import { WHY } from "./copy";
import { FACTS, USERS, isClosed, type Action, type Check, type Decision, type Fact, type FactKey, type RunResult, type Status, type User } from "./domain";
import { LIMITS, bestFact, conflictsIn, lossSummary, missingFacts, totalGap, totalInsuredValue, unmatchedFacts, valueDisputed } from "./guidelines";
import { daysWaiting, urgency, workingDays } from "./priority";
import { locations, placeName } from "./schedule";
import type { ListRow } from "./submissions";
import { cap, count, list, money, span } from "./format";
export * from "./format";

const [MAYA, ROB, HELEN, INGRID] = USERS;
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** Who holds a file. The demo has one person in each role. */
export const holder = (s: Pick<ListRow, "status">): User | "broker" | null => isClosed(s.status) ? null : s.status === "broker" ? "broker" : s.status === "underwriter" ? ROB : s.status === "referred" ? HELEN : s.status === "escalated" ? INGRID : MAYA;

/** "Printing plant, 3 sites in OH", from what was read. */
function kindOf(s: ListRow): string {
  if (!s.result) return s.subject.length < 40 && s.docs === 0 ? s.subject : s.broker;
  const facts = s.result.facts, trade = bestFact(facts, "occupancy")?.value.split(/[,;(]/)[0].trim(), locs = locations(facts);
  const parts = locs.map((l) => { const a = bestFact(facts, "address", l)?.value.split(",").map((x) => x.trim()) ?? []; return { city: a[1], state: a[2]?.slice(0, 2) }; }).filter((x) => x.city);
  const cities = [...new Set(parts.map((x) => x.city))], states = [...new Set(parts.map((x) => x.state).filter(Boolean))];
  const where = cities.length === 1 ? (locs.length > 1 ? `${locs.length} sites, ` : "") + `${cities[0]} ${states[0] ?? ""}`.trim() : locs.length > 1 ? `${locs.length} sites in ${states.length <= 2 ? states.join(" and ") || "the US" : `${states.length} states`}` : "";
  return [trade, where].filter(Boolean).join(", ") || s.broker;
}

const at = (facts: Fact[], l: number) => (l ? ` at ${placeName(facts, l)}` : "");
/** Why the checks point where they do, in one line. The numbers come from the rules, not from an agent. */
export function whyLine(r: RunResult, twin?: string): string {
  const bad = r.checks.filter((c) => c.result !== "pass"), has = (id: string, res = "refer") => bad.some((c) => c.id === id && c.result === res);
  if (has("G-05", "decline")) return "The site is in a high-risk flood zone.";
  if (twin) return `${twin} sent the same business.`;
  const serious = r.findings.find((f) => f.severity === "serious");
  if (serious) return `${serious.title.replace(/\.$/, "")}.`;
  const ls = lossSummary(r.losses, r.premiums), sites = (id: string) => [...new Set(bad.filter((c) => c.id === id).map((c) => /location (\d+)/.exec(c.detail)?.[1]).filter(Boolean))].map((l) => placeName(r.facts, Number(l)));
  const p: string[] = totalGap(r.facts) ? ["the values don’t add up to the stated total"] : [];
  if (has("G-02")) p.push(`over the ${money(LIMITS.underwriterTiv).replace(".0", "")} limit`);
  if (has("G-06")) p.push(`claims are ${Math.round(ls.ratio! * 100)}% of premium, and our limit is ${LIMITS.lossRatio * 100}%`);
  if (has("G-03")) { const c = bad.find((x) => x.id === "G-03")!, n = /with no sprinkler/.test(c.detail) ? "has no sprinklers" : "is only part sprinklered"; p.push(`${sites("G-03")[0] ?? "the building"} ${n}`); }
  if (has("G-04")) p.push(`the roof${at(r.facts, Number(/location (\d+)/.exec(bad.find((x) => x.id === "G-04")!.detail)?.[1] ?? 0))} is over ${LIMITS.roofAge} years old`);
  if (has("G-08")) p.push("ammonia is above our limit");
  if (has("G-09")) p.push("the panels are combustible");
  if (has("G-10")) p.push("an earlier policy was cancelled");
  if (has("G-11")) p.push("dust or spray protection isn’t confirmed");
  if (p.length) return cap(list(p.slice(0, 3))) + ".";
  if (bad.length) return bad.every((c) => c.result === "unmatched") ? "Some values have to be checked against the documents first." : "Something is still missing.";
  return "Complete, and inside our appetite.";
}
const NOUN: Partial<Record<FactKey, string>> = { loss_run_valued: "claims history", prior_cancellation: "whether a policy was cancelled", year_built: "year built", roof_year: "roof year", area_sqft: "floor area", effective_date: "start date", insured_name: "legal name", business_description: "what they do", coverage_requested: "the cover wanted" };
export const noun = (k: FactKey) => NOUN[k] ?? FACTS[k].label.toLowerCase();

export type Gap = { n: number; settle: number; /** Values read but not matched to a line, for one of us to check. */ check: number; /** The title names something the broker has not sent. */ missing: boolean; title: string; note: string };
/** What stands between this file and an underwriter. */
export function gapsOf(r: RunResult): Gap {
  const facts = r.facts, miss = missingFacts(facts), conf = conflictsIn(facts), where = [...new Set(miss.map((m) => m.location))];
  const g07 = r.checks.find((c) => c.id === "G-07" && c.result === "missing"), ls = lossSummary(r.losses, r.premiums), short = g07 && !miss.some((m) => m.key === "loss_run_valued") ? (ls.years < LIMITS.lossYears ? `${count(LIMITS.lossYears - ls.years, "more year")} of claims history` : "a newer claims history") : "";
  const missing = [...(short ? [short] : []), ...where.map((l) => { const m = miss.filter((x) => x.location === l).map((x) => noun(x.key)); return (m.length > 3 ? `${count(m.length, "detail")}` : list(m)) + at(facts, l); })];
  const unread = r.unreadable ?? [], conflict = conf.map((c) => `${FACTS[c.key].label.toLowerCase()}${at(facts, c.location)}`), serious = r.findings.find((f) => f.severity === "serious");
  // An amount in the claims history is checked in the same way as any other value.
  const check = unmatchedFacts(facts).length + [...r.losses, ...r.premiums].filter((x) => !x.verified && !x.enteredBy).length, toCheck = `${count(check, "value")} to check against the documents`, checks = check ? ` ${toCheck}.` : "";
  const sums = totalGap(facts) ? ["The insured value doesn’t add up"] : [], n = missing.length + conflict.length + unread.length + check + sums.length, lead = !sums.length && !conflict.length && !unread.length && missing.length > 0;
  const titles = [...sums, ...conflict.map((c) => `The documents disagree about ${c}`), ...unread.map((u) => `${u} can’t be read`), ...missing.map(cap)];
  // Every detail can be there and a question still be open, for example who represents the client.
  if (!titles.length && !check && r.recommendation?.action === "ask_broker") return { n, settle: 0, check, missing: false, title: (serious?.title ?? r.recommendation.questions.find((q) => q.blocks_decision)?.question ?? r.recommendation.headline).replace(/\.$/, ""), note: "Every detail is here, but this has to be answered first." };
  if (!titles.length && check) return { n, settle: 0, check, missing: false, title: toCheck, note: `The agents read ${check === 1 ? "it" : "them"}, but the line could not be found.` };
  if (!titles.length) return { n, settle: 0, check, missing: false, title: "Nothing", note: serious ? `${serious.title.replace(/\.$/, "")}.` : "" };
  return { n, settle: conf.length, check, missing: lead, title: titles[0], note: (titles.length > 1 ? `Also missing: ${list([...missing.slice(sums.length || conflict.length || unread.length ? 0 : 1)]) || titles[1]}.` : serious ? `${serious.title.replace(/\.$/, "")}.` : "") + checks };
}
/** The same, as one or two sentences for Home. */
function gapLine(r: RunResult, replied: boolean, first: string): string {
  const g = gapsOf(r), serious = r.findings.find((f) => f.severity === "serious"), extra = serious ? ` ${serious.title.replace(/\.$/, "")}.` : "";
  if (g.settle && replied) return `${first} replied. ${g.title}, so choose the right answer.`;
  if (!g.n && r.recommendation?.action === "ask_broker") return `${replied ? `${first} replied. ` : ""}${g.title}. ${g.note}`;
  if (!g.n) return `${replied ? `${first} replied. ` : ""}Nothing is missing${replied ? " now" : ""}.${extra}`;
  const miss = !g.missing ? `${g.title}. ${g.note}` : `Missing: ${lower(g.title)}${g.note.startsWith("Also missing: ") ? `, ${g.note.slice(14).replace(/\.$/, "")}` : ""}.`;
  return miss.trim() + (g.note.includes(extra.trim()) ? "" : extra);
}

export type Row = {
  id: string; insured: string; kind: string; broker: string; contact: string; first: string; status: Status; holder: "u1" | "u2" | "u3" | "u5" | "broker" | null; holderName: string; /** Who referred it, while it waits for the person it was referred to. */ referredBy: string | null;
  value: number; /** The documents disagree about the insured value. */ unsure: boolean; limit: boolean; days: number; late: boolean; waited: string; starts: string | null; firstAnswer: number | null; answeredAt: string | null;
  /** null once it has been read */
  reading: "running" | "failed" | "waiting" | null; error: string | null; stale: boolean;
  act: Action | null; why: string; line: string; gap: Gap; step: string; tab: "overview" | "emails"; asks: boolean; settle: boolean; replied: boolean; nudged: boolean; reasons: string[];
  decided: { /** Working days from the broker's email to this decision. */ took: number; act: Decision; suggested: Action; by: string; reason: string; at: string; differs: boolean; read: boolean; on: string; earlier: boolean } | null; docs: number;
};
export function toRow(s: ListRow, all: ListRow[], now = new Date()): Row {
  const r = s.result, h = holder(s), first = s.contact.split(" ")[0], done = s.run_status === "done", rec = r?.recommendation, replied = !!s.replied_at;
  const days = daysWaiting(s, now), late = !!h && h !== "broker" && days > 1, d = s.last_decision, twin = r && done ? twinOf(s, all) : undefined;
  const value = d?.value ?? (r ? totalInsuredValue(r.facts).total : 0), gap = r && done ? gapsOf(r) : { n: 0, settle: 0, check: 0, missing: false, title: "", note: "" };
  const settle = !!gap.settle && replied && !!s.result, asks = s.status === "review" && done && !s.stale && !settle && rec?.action === "ask_broker";
  const reading = done ? null : s.run_status === "running" ? "running" : s.run_status === "failed" ? "failed" : isClosed(s.status) ? null : "waiting";
  const u = urgency(s, now), reasons = [...(u.rivals ? [WHY.rivals] : []), ...(u.starts !== undefined && u.starts <= 30 ? [WHY.starts(u.starts)] : [])];
  return {
    id: s.id, insured: s.insured || "Name not read yet", kind: kindOf(s), referredBy: s.status === "referred" || s.status === "escalated" ? (d?.by ?? null) : null, broker: s.broker, contact: s.contact, first, status: s.status, holder: h === "broker" ? "broker" : ((h?.id as "u1") ?? null), holderName: h === "broker" ? s.contact : (h?.name ?? ""),
    value, unsure: !!r && valueDisputed(r.facts), limit: value > LIMITS.underwriterTiv, days, late, waited: span(days), starts: s.effective_date, firstAnswer: s.first_response_at ? workingDays(new Date(s.received_at), new Date(s.first_response_at)) : null, answeredAt: s.first_response_at ? new Date(s.first_response_at).toISOString() : null,
    reading, error: s.run_error, stale: !!s.stale, act: done ? (rec?.action ?? null) : null, why: r && done ? whyLine(r, twin) : "", line: r && done ? gapLine(r, replied, first) : reading === "failed" ? (/free limit/i.test(s.run_error ?? "") ? "The files are stored. They can be read when the agents’ free limit is back." : `The agents stopped. ${s.run_error ?? ""}`) : "The agents are reading it.",
    gap, settle, asks, replied, nudged: s.nudged, reasons, tab: asks ? "emails" : "overview", step: reading === "failed" ? "Try again" : reading ? "Open" : s.stale ? "Check again" : asks ? `Email ${s.contact}` : settle ? "Choose the answer" : gap.check ? "Check the values" : "Pass on", docs: s.docs,
    decided: d && isClosed(s.status) ? { took: workingDays(new Date(s.received_at), new Date(d.at)), act: d.decision, suggested: d.recommended, by: d.by, reason: d.reason, at: d.at, differs: d.differs, read: s.read_by_compliance, on: dayName(d.at, now), earlier: s.sample === "earlier" } : null,
  };
}
const dayName = (iso: string, now: Date) => { const f = (x: Date) => x.toLocaleDateString("en-US", { timeZone: "America/New_York" }), d = new Date(iso); return f(d) === f(now) ? "today" : now.getTime() - d.getTime() < 6 * 86_400_000 ? d.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/New_York" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }); };
const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\b(inc|llc|ltd|lp|co|company|corp)\b/g, "").replace(/\s+/g, " ").trim();
const twinOf = (s: ListRow, all: ListRow[]) => all.find((o) => o.id !== s.id && !isClosed(o.status) && o.broker !== s.broker && plain(o.insured) === plain(s.insured))?.broker;

/** A broker who has answered is not left waiting: a file with an answer to settle comes first, then the others that came back. */
const back = (r: Row) => (r.settle ? 0 : r.replied ? 1 : 2);
/** The files one person can act on now, most urgent first. */
export const needs = (user: User, rows: Row[]) => user.role === "compliance" ? rows.filter((r) => r.decided && !r.decided.read && (r.decided.differs || r.decided.act === "decline")) : rows.filter((r) => r.holder === user.id && (r.reading === null || r.reading === "failed")).sort((a, b) => (user.role === "assistant" ? back(a) - back(b) : 0));

const verb = (r: Row, role: User["role"]) => role === "compliance" ? `Read the record of ${r.insured}` : role !== "assistant" ? `Decide on ${r.insured}` : r.asks ? `Email ${r.first} about ${r.insured}` : r.settle ? `Choose the answer on ${r.insured}` : r.gap.check ? `Check the values on ${r.insured}` : r.stale ? `Check ${r.insured} again` : r.reading === "failed" ? `Try ${r.insured} again` : `Pass ${r.insured} to ${ROB.name.split(" ")[0]}`;
/** The one thing to do next, for the person who is signed in. Home starts with it and the strip on top names it, so the two always agree. With nothing left, it points to the next person who has work. */
export function nextStep(user: User, rows: Row[]): { who: string; path: string; text: string } {
  const [top] = needs(user, rows);
  if (top) return { who: user.id, path: user.role === "compliance" ? `/records/${top.id}` : `/submissions/${top.id}${user.role !== "assistant" ? "" : top.settle ? "?go=settle" : top.tab === "emails" ? "?tab=emails" : ""}`, text: verb(top, user.role) };
  const at = USERS.findIndex((u) => u.id === user.id), then = [...USERS.slice(at + 1), ...USERS.slice(0, at)].map((u) => ({ u, n: needs(u, rows).length })).find((x) => x.n);
  return then ? { who: then.u.id, path: "/", text: `Carry on as ${then.u.name.split(" ")[0]}, with ${then.n} ${then.u.role === "assistant" ? "to prepare" : then.u.role === "compliance" ? "to read" : "to decide"}` } : { who: user.id, path: "/", text: "Nothing is waiting for anyone" };
}

const RANK = ["pass", "unmatched", "missing", "refer", "conflict", "decline"];
export type GuideRow = { id: string; title: string; result: Check["result"]; text: string; sources: string[] };
/** One line for each rule, with the worst result first. Rules speak of "location 3". People speak of Akron. */
export function guideRows(r: RunResult, docName: (ref: string) => string): GuideRow[] {
  const by = new Map<string, Check[]>();
  for (const c of r.checks) by.set(c.id, [...(by.get(c.id) ?? []), c]);
  const places = (t: string) => t.replace(/\b(at )?location (\d+)\b/gi, (_, a, n) => `${a ?? ""}${placeName(r.facts, Number(n))}`).replace(/\bD\d+\b/g, docName);
  return [...by].map(([id, cs]) => {
    const worst = cs.reduce((a, b) => (RANK.indexOf(b.result) > RANK.indexOf(a.result) ? b : a)), bad = cs.filter((c) => c.result !== "pass");
    const all = { "G-03": "Every building meets the sprinkler rule.", "G-04": `Every roof is under ${LIMITS.roofAge} years old.`, "G-05": "Every site is low flood risk." }[id];
    return { id, title: worst.title, result: worst.result, text: places(!bad.length && cs.length > 1 && all ? all : (bad.length ? bad : [worst]).map((c) => c.detail).join(" ")), sources: worst.sources };
  }).sort((a, b) => RANK.indexOf(b.result) - RANK.indexOf(a.result));
}
