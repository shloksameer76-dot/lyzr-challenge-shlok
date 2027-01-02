/**
 * The questions we suggest, answered by code from the same figures the pages show.
 * Gemini is asked first. This is only for when it is busy, too slow, used up for the day, or gives an answer that does not hold up, and the answer says so.
 */
import type { Figures } from "../figures";
import { DONE, count, list, money, worth, suggests } from "../format";
import type { Row } from "../view";
import { queue } from "./desk-facts";
import type { Answer, Source } from "./intelligence";

/** Asks for every open submission over the underwriter’s limit, whoever has it now. */
export const OVER = /^(which|what) (open )?submissions are (over|above) (the|our|rob[’']s|the underwriter[’']s) (\$10m )?limit(,? and why)?\??$/i;
const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1), stop = (t: string) => t.replace(/[.\s]+$/, "");
const src = (r: Row): Source => ({ ref: r.id, label: r.insured, href: r.decided ? `/records/${r.id}` : `/submissions/${r.id}` }), DESK: Source = { ref: "Desk", label: "Today’s figures", href: "/reports" };
const held = (r: Row) => `It is with ${r.holderName}`, now = (r: Row) => (r.reading ? "The agents have not finished reading it." : r.stale ? "Something changed, and it has to be checked again." : r.line);

/** The three questions under the bar on Intelligence, for what is on the desk today. */
export function ideasFor(F: Figures): string[] {
  const most = F.points(F.open)[0]?.r, past = F.against[0] ?? F.decided[0];
  return [...(most ? [`What is ${most.insured} still missing?`] : []), ...(F.late.length ? ["Who has waited longest, and why?"] : []), ...(past ? [`Why was ${past.insured} ${DONE[past.decided.act].toLowerCase()}?`] : []), "Which submissions are over the $10m limit?"].slice(0, 3);
}
export function fromFigures(question: string, F: Figures): Pick<Answer, "answer" | "sources"> | undefined {
  const t = question.trim(), named = <T extends Row>(rows: T[], name: string) => { const n = name.trim().toLowerCase(), hits = rows.filter((r) => r.insured.toLowerCase() === n || (n.length > 3 && r.insured.toLowerCase().split(" ")[0] === n)); return hits.length === 1 ? hits[0] : undefined; };
  if (/^(who|which submission) has (been )?wait(ed|ing) (the )?longest(, and why)?\??$/i.test(t)) {
    const r = queue(F)[0];
    return r ? { answer: `${r.insured} has waited longest: ${r.waited}. ${held(r)}. ${now(r)}`, sources: [src(r)] } : { answer: "Nobody is waiting for us right now.", sources: [DESK] };
  }
  if (OVER.test(t)) {
    const rows = F.open.filter((r) => r.limit);
    return { answer: rows.length ? `${count(rows.length, "open submission")} ${rows.length === 1 ? "is" : "are"} over the $10m limit, because of their insured value: ${list(rows.map((r) => `${r.insured} at ${worth(r)}, with ${r.holderName}`))}.` : "No open submission is over the $10m limit.", sources: rows.length ? rows.map(src) : [DESK] };
  }
  const miss = /^what is (.+?) (?:still )?missing\??$/i.exec(t), open = miss && named(F.open, miss[1]);
  if (open) {
    if (open.reading) return { answer: `The agents have not finished reading ${open.insured}, so that is not known yet.`, sources: [src(open)] };
    if (!open.gap.n && open.act !== "ask_broker") return { answer: `Nothing is missing from ${stop(open.insured)}. ${open.why}`.trim(), sources: [src(open)] };
    const asks = open.act === "ask_broker" ? F.reads.find((x) => x.r.id === open.id)?.result.recommendation?.questions.filter((q) => q.blocks_decision).map((q) => q.question) ?? [] : [], first = !open.gap.missing ? open.gap.title : `${open.insured} is missing ${lower(open.gap.title)}`;
    return { answer: `${stop(first)}. ${open.gap.note}${asks.length ? `\nThe agents suggest asking ${open.first}:\n${asks.map((q, i) => `${i + 1}. ${q}`).join("\n")}` : ""}`.trim(), sources: [src(open)] };
  }
  const why = /^why was (.+?) (?:quoted|approved(?: to quote)?|declined|referred(?: to .+)?)\??$/i.exec(t), done = why && named(F.decided, why[1]);
  if (done) return { answer: `${DONE[done.decided.act]} by ${done.decided.by}, ${done.decided.on}. The reason on the record: “${done.decided.reason}” The agents had suggested ${suggests(done.decided.suggested)}${done.decided.differs ? ", so this went against them" : ""}.`, sources: [src(done)] };
}
