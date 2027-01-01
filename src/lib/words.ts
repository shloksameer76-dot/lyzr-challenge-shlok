/** The agents work with short codes: D2 for a document, G-03 for a rule, location 3 for a building. People read names, and so does the record. */
import type { Fact, Finding, Recommendation, RunResult } from "./domain";
import { cap, tabName } from "./format";
import { GUIDELINES } from "./guidelines";
import { placeName } from "./schedule";

type Names = { ref: string; filename: string }[];
const COMMON = /^(building letter|covering|site|company|loss|fire|roof|survey|broker|engineering|description|history|property|risk|statement|photo|letter|claims|application|GL)/i;
/** "the building list", "the application", "Nadia’s reply". */
export function docWords(docs: Names, ref: string, first: string) {
  const file = docs.find((d) => d.ref === ref)?.filename;
  if (!file) return "a document";
  const t = tabName(file, first, true);
  if (t === "Buildings") return "the building list";
  if (t === "Claims" || t === "Property claims" || t === "GL claims") return `the ${t === "Claims" ? "claims" : t.replace(/^P/, "p")} history`;
  if (t === "Email") return "the broker’s email";
  if (file === "Broker's reply") return t;
  return `the ${COMMON.test(t) && !/^GL/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t}`;
}
const rule = (id: string) => { const g = GUIDELINES.find((x) => x.id === id); return g ? `our ${g.title.toLowerCase()} rule` : id; };

const PAPER = "schedule of values|statement of values|building (?:list|schedule|details|letter)|application|loss runs?|(?:claims|loss) history|covering (?:note|letter|email)|cover(?:ing)? (?:note|letter)|supplement|survey|report|letter|email|e-mail|note|reply|photos?";
/** An agent often names a document and then gives its code. In words that would name it twice: "the application (the application)". */
function once(text: string, docs: Names, first: string): string {
  for (const w of new Set(docs.map((d) => docWords(docs, d.ref, first)))) {
    const core = w.replace(/^the /, ""), c = core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), same = `(?:the )?${c}`;
    text = text.replace(new RegExp(`\\b(${PAPER}|${c}) \\(${same}(, line \\d+)?\\)`, "gi"), "$1").replace(new RegExp(`\\b(${c}),? (?:in|from|of|on) ${same}(?![\\w’])`, "gi"), "$1").replace(new RegExp(`\\b(${c}),? ${same}(?![\\w’])`, "gi"), "$1");
  }
  return text;
}
/** "18400000 dollars" reads as "$18,400,000", and "42000 sq ft" as "42,000 sq ft". */
export const figures = (t: string) => { const nice = (n: string) => Number(n.replace(/,/g, "")).toLocaleString("en-US");
  return t.replace(/(?<![\d.,])\$?(\d{4,}|\d{1,3}(?:,\d{3})+)(?:\.0+)? (?:US )?dollars\b/gi, (_, n) => `$${nice(n)}`).replace(/\$(\d{4,})(?![\d.,]*\d)/g, (_, n) => `$${nice(n)}`).replace(/(?<![\d.,$#-])(\d{4,})(?= ?(?:sq\.? ?f|square f|lbs?\b|pounds))/gi, (_, n) => nice(n)); };
export function inWords(text: string, docs: Names, first: string, facts: Fact[]): string {
  if (!text) return text;
  const start = (at: number, all: string, t: string) => (at === 0 || /[.!?:]\s+$|\n$/.test(all.slice(0, at)) ? cap(t) : t);
  return once(figures(text)
    // Lists of ids in brackets add nothing, because the sources stand beside the text.
    .replace(/\s*[([](?:sources?:?\s*)?(?:[FLNXKR]\d+(?:\s*(?:,|and|&)\s*)?)+[)\]]/g, "")
    .replace(/\b(rule|guideline|guide|check|line of) (?=G-\d\d\b)/gi, "")
    .replace(/\bG-\d\d\b/g, (id, at, all) => start(at, all, rule(id)))
    .replace(/\b(document|doc\.?|file) (?=D\d+\b)/gi, "")
    .replace(/\bD(\d+)(?:\s*(?::|,?\s*line)\s*(\d+))?\b/g, (_, n, line, at, all) => start(at, all, docWords(docs, `D${n}`, first)) + (line ? `, line ${line}` : ""))
    .replace(/\blocations? (\d+)\b/gi, (_, n, at, all) => { const p = placeName(facts, Number(n)); return p.startsWith("location ") ? start(at, all, p) : p; }), docs, first);
}

const capitals = (t: string) => t.match(/\b[A-Z][A-Za-z’']+/g) ?? [];
/** "Liability Loss Pattern" reads as "Liability loss pattern". Names stay as they are, and so does a title that is a sentence already. */
export function sentence(title: string, names: Set<string>): string {
  const words = title.split(" "), long = words.slice(1).filter((w) => /^[A-Za-z]{4,}/.test(w));
  if (!long.length || long.some((w) => /^[a-z]/.test(w))) return title;
  return words.map((w, i) => { const core = w.replace(/[^A-Za-z’'-]/g, "").replace(/[’']s$/, ""); return i && /^[A-Z][a-z]/.test(core) && !names.has(core) ? w.replace(/[A-Z]/g, (c) => c.toLowerCase()) : w; }).join(" ");
}
/** The titles agents gave, in one style. It runs on what is stored too, so older reads look the same. */
export function evenTitles<T extends Partial<RunResult> | null | undefined>(r: T, facts: Fact[] = r?.facts ?? []): T {
  if (!r?.findings && !r?.risk) return r;
  const items = [...(r.findings ?? []), ...(r.risk?.factors ?? [])];
  // A word is a name when it stands in a name or address on the file, or with a capital in the middle of a sentence.
  const names = new Set([...facts.filter((f) => f.key === "insured_name" || f.key === "address").flatMap((f) => capitals(f.value)), ...(r.records ?? []).flatMap((x) => capitals(x.title)), ...items.flatMap((x) => [...x.detail.matchAll(/[a-z,] ((?:[A-Z][A-Za-z’']+[ ,]*)+)/g)].flatMap((m) => capitals(m[1]).map((w) => w.replace(/[’']s$/, ""))))]);
  for (const w of ["Company", "Building", "Street", "Road", "Avenue"]) names.delete(w);
  return { ...r, ...(r.findings && { findings: r.findings.map((f) => ({ ...f, title: sentence(f.title, names) })) }), ...(r.risk && { risk: { ...r.risk, factors: r.risk.factors.map((f) => ({ ...f, title: sentence(f.title, names) })) } }) };
}

/** Every sentence an agent wrote in one result, in words a person knows. */
export function plainResult<T extends Partial<RunResult>>(r: T, docs: Names, first: string, facts: Fact[]): T {
  const w = (t: string) => inWords(t, docs, first, facts), finding = (f: Finding): Finding => ({ ...f, title: w(f.title), detail: w(f.detail) });
  return evenTitles({ ...r,
    ...(r.findings && { findings: r.findings.map(finding) }),
    ...(r.risk && { risk: { summary: w(r.risk.summary), factors: r.risk.factors.map((f) => ({ ...f, title: w(f.title), detail: w(f.detail) })) } }),
    ...(r.recommendation && { recommendation: plainRec(r.recommendation, w) }) }, facts);
}
const plainRec = (x: Recommendation, w: (t: string) => string): Recommendation => ({ ...x, headline: w(x.headline), summary: w(x.summary), reasons: x.reasons.map((y) => ({ ...y, text: w(y.text) })), counterpoints: x.counterpoints.map((y) => ({ ...y, text: w(y.text) })), questions: x.questions.map((y) => ({ ...y, question: w(y.question), why: w(y.why) })), conditions: x.conditions.map(w), broker_email: { subject: w(x.broker_email.subject), body: w(x.broker_email.body) } });
