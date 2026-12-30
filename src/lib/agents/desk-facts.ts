/**
 * What the Intelligence agent is given before it answers. Waiting times, holders and totals are the ones on Home and Reports,
 * already worked out, so the agent never has to add up or compare anything itself.
 */
import type { Premium, RunResult } from "../domain";
import type { Figures } from "../figures";
import { DONE, dollars, money, span, suggests } from "../format";
import { LIMITS, bestFact, lossSummary, totalInsuredValue } from "../guidelines";
import { total } from "../figures";
import { searchPolicySystem } from "../../standins/policy-system";
import type { RecordHit } from "../domain";
import type { Row } from "../view";

const days = (n: number | null) => (n === null ? "none yet" : `${+n.toFixed(1)} ${+n.toFixed(1) === 1 ? "day" : "days"}`), starts = (r: Row, now: Date) => (r.starts ? `${r.starts}, in ${Math.ceil((Date.parse(r.starts) - now.getTime()) / 86_400_000)} days` : "not known");
/** The open submissions that wait for us, the longest first. */
export const queue = (F: Figures) => F.open.filter((r) => r.holder !== "broker").sort((a, b) => b.days - a.days);

export function deskFacts(F: Figures, me: { name: string; title: string }): string {
  const line = (r: Row) => `${r.id} ${r.insured}. Broker: ${r.broker}, ${r.contact}. ${r.holder === "broker" ? "With the broker: we asked and wait for them" : `With ${r.holderName}. The broker has waited ${r.waited}${r.late ? ", over the 1 day target" : ""}`}. Insured value ${r.value ? `${dollars(r.value)} (${money(r.value)})${r.limit ? ", over the $20m limit" : ""}` : "not read yet"}. Cover starts ${starts(r, F.now)}. ${r.act ? `Agents suggest: ${suggests(r.act, r.first)}. ${r.why} ${r.line}` : "Not read by the agents yet."}`;
  const sum = (name: string, rows: Row[]) => `${name}: ${rows.length}, ${money(total(rows))} insured`;
  return `<desk>
Worked out by CaseReady today, ${F.now.toISOString().slice(0, 10)}. Waiting is in working days. The person asking is ${me.name}, ${me.title}.
${sum("Open submissions", F.open)}. ${sum("Waiting over a day", F.late)}. ${sum("With brokers", F.held("broker"))}. ${sum("Over the $20m limit and open", F.open.filter((r) => r.limit))}.
${F.outcomes.map((o) => sum(o.label, o.rows)).join(". ")}.
Decided this week: ${F.week.length}. Went against the agents: ${F.against.length}. Average first response this week: ${days(F.average)}. Responses within 1 day: ${F.inTime.length} of ${F.answers.length}.
Emails sent to brokers: ${F.asked.length}, answered ${F.replied.length}. Policy system: ${F.policy.sent.length} sent, ${F.policy.waiting.length} waiting to be sent.

OPEN, the one that has waited longest first:
${queue(F).map((r, i) => `${i + 1}. ${line(r)}`).join("\n") || "none"}
OPEN, with a broker:
${F.held("broker").map(line).join("\n") || "none"}
CLOSED. These are decided, so nobody is waiting for us:
${F.decided.map((r) => `${r.id} ${r.insured}. Broker: ${r.broker}. ${DONE[r.decided.act]} by ${r.decided.by} on ${r.decided.at.slice(0, 10)}: "${r.decided.reason}" The agents suggested ${suggests(r.decided.suggested)}${r.decided.differs ? ", so this went against them" : ""}. Insured value ${dollars(r.value)} (${money(r.value)})${r.limit ? ", over the $20m limit" : ""}.`).join("\n") || "none"}
</desk>`;
}

const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\b(inc|llc|ltd|lp|co|company|corp|corporation|group|the)\b/g, "").replace(/\s+/g, " ").trim(), street = (x: string) => plain(x.split(",")[0]);
/** What Tarnfield itself holds on this business: the same name, or the same address. Neighbours are left out. */
export function ourRecords(name: string, x: RunResult | null | undefined): RecordHit[] {
  const names = [name, bestFact(x?.facts ?? [], "insured_name")?.value ?? ""].map(plain).filter(Boolean), places = [...new Set((x?.facts ?? []).filter((f) => f.key === "address").map((f) => f.value))], hits = [...names.map((n) => [n, ""]), ...places.map((p) => ["", p])].flatMap(([n, a]) => searchPolicySystem(n, a));
  return [...new Map(hits.filter((h) => names.includes(plain(h.title.split(",")[0])) || places.some((p) => h.body.toLowerCase().startsWith(p.split(",")[0].toLowerCase()) && street(p))).map((h) => [h.ref, h])).values()];
}
/** Claims and premiums from the broker's loss run, with whose they are. A loss run comes from the insurer that had the business, which is hardly ever us. */
export function lossRun(x: RunResult, ours: RecordHit[]) {
  const ls = lossSummary(x.losses, x.premiums), policy = ours.some((h) => h.kind === "policy");
  return {
    whose: policy ? "The loss run was sent by the broker and comes from the insurer that issued it. Compare it with our own policies in tarnfield_records before saying that any of it was ours." : "Another insurer's figures, sent by the broker. Tarnfield has no policy for this business on record, so Tarnfield never charged these premiums or paid these claims.",
    premiums_charged_by_that_insurer: x.premiums.map((p) => ({ period: p.period, amount: dollars(p.amount) })), claims_with_that_insurer: x.losses.map((l) => ({ id: l.id, date: l.date, what: l.description, amount: dollars(l.incurred) })),
    totals: { premium: dollars(ls.premium), claims: dollars(ls.incurred), claims_to_premium: ls.ratio === undefined ? "not known" : `${Math.round(ls.ratio * 100)}%, limit ${LIMITS.lossRatio * 100}%` }, insured_value: dollars(totalInsuredValue(x.facts).total),
  };
}

/** What the answer is checked against: the text the agent saw, and what it opened. */
export type Seen = { text: string; premiums: { insured: string; items: Premium[]; ours: boolean }[]; open: { insured: string }[]; closed: { insured: string }[]; longest?: { insured: string; waited: string } };
const numbers = (t: string) => t.replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(\.\d+)?/g) ?? [];
const short = (name: string) => name.split(" ").slice(0, 2).join(" ").toLowerCase();
/** What the answer says that its own evidence does not. The agent is told once, and if it stays wrong the answer is not shown. */
export function unfounded(question: string, answer: string, seen: Seen): string[] {
  const has = new Set(numbers(seen.text.replace(/T\d\d:\d\d[\d:.]*Z?/g, " ")).map(Number)), out: string[] = [], said = answer.split(/(?<=[.!?])\s+|\n/);
  const loose = [...new Set(numbers(answer).filter((n) => Number(n) >= 10 && !has.has(Number(n))))];
  if (loose.length) out.push(`These figures are in nothing you looked at: ${loose.join(", ")}. Use the figures exactly as given and do not work any out.`);
  for (const p of seen.premiums) if (!p.ours && p.items.some((x) => numbers(answer).map(Number).includes(x.amount)) && !/\b(another|other|different|previous|prior|earlier|then|current|existing) (insurer|carrier)|\b(not|never) (\w+ ){0,3}(insured|charged|ours|by us|tarnfield)|(tarnfield|we) (has |have )?(did ?n[o’']t|did not|never|no policy|have no|has no)/i.test(answer)) out.push(`The premiums for ${p.insured} are from another insurer's loss run. Tarnfield has never insured this business. Say so, and do not present them as ours.`);
  for (const c of seen.closed) if (said.some((s) => s.toLowerCase().includes(short(c.insured)) && /\bwait(s|ed|ing)?\b/i.test(s) && !/\b(not|no longer|nobody|before|until|already)\b|n[’']t\b/i.test(s))) out.push(`${c.insured} is decided and closed, so nobody is waiting on it.`);
  if (seen.longest && /longest/i.test(question) && /wait/i.test(question) && !/\b(rob|ingrid|maya|with|among|closed|decided|for (a|the) broker|reply)\b/i.test(question) && !answer.toLowerCase().includes(short(seen.longest.insured))) out.push(`The one that has waited longest is ${seen.longest.insured}, ${seen.longest.waited}.`);
  return out;
}
