/**
 * An agent often reads the right value and points to the wrong place: another document, another line, or words that are nearly the ones on the page.
 * Here code looks through every document of the submission for the line that does say it. The agent's value is never changed to fit. Either a line says it, or it stays unmatched.
 */
import { FACTS, FACT_KEYS, type Cite, type Doc, type Fact, type FactKey } from "./domain";
import { cleanNorm, findQuote, levelIn, sprinklerIn, verifyAmount, verifyFact } from "./documents";
import { isSheet, sheetTables } from "./schedule";

/** What a column heading or a form label says when it introduces this value. */
const HEAD: Record<FactKey, RegExp> = {
  insured_name: /applicant|insured$|insured name|legal name|business name/, business_description: /description|nature of business|what .* do/, occupancy: /occupancy|used? (for|of)/, effective_date: /effective|inception|start/, coverage_requested: /cover(age)?s?\b/,
  prior_cancellation: /cancel|non ?renew/, competing_insurers: /other (insurer|market)/, ammonia_lb: /ammonia/, insulated_panels: /panel/, dust_collection: /dust/, spray_booth: /booth|spray/, loss_run_valued: /valued|valuation|as of/,
  stated_total: /^total (insured|sum insured|values?)|^tiv\b/, address: /address/, construction: /^(type of )?construction( type| class)?$/, year_built: /built|construction (year|date)|year of construction/, area_sqft: /area|sq(uare)? ?f/, roof_year: /roof/, sprinklers: /sprinkler/, flood_zone: /flood/,
  building_value: /buildings? .*(value|limit|amount)|value of .*building|^buildings?$/, contents_value: /contents|stock|equipment/, bi_value: /income|interruption|^bi\b/,
};
const flat = (s: string) => s.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/['\u2019]/g, "").replace(/[^a-z0-9.]+/g, " ").replace(/\.(?!\d)/g, "").trim();
const numbers = (s: string) => (s.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").match(/\d+(\.\d+)?/g) ?? []).map(Number);
/** How much of the first text is in the second, by words. */
const overlap = (a: string, b: string) => { const x = flat(a).split(" ").filter(Boolean), y = new Set(flat(b).split(" ")); return x.length ? x.filter((w) => y.has(w)).length / x.length : 0; };
const wordsIn = (s: string) => flat(s).split(" ").filter(Boolean).length;

/** Agents name a document by its file, or put a line number in front of the words. */
export function tidy<T extends Cite>(c: T, docs: Doc[]): T {
  const quote = c.quote.replace(/^\s*\d+\s*\|\s*/, "").replace(/^\s*["“”](.*)["“”]\s*$/, "$1"), said = c.doc.trim().toLowerCase();
  const doc = docs.find((d) => d.ref.toLowerCase() === said) ?? docs.find((d) => d.filename.toLowerCase() === said) ?? docs.find((d) => said.startsWith(`${d.ref.toLowerCase()}:`) || said.startsWith(`${d.ref.toLowerCase()} `));
  return { ...c, quote: quote.trim() || c.quote, doc: doc?.ref ?? c.doc };
}

/** A sentence with commas in it is not a table, so only a sheet is read as one. */
const tablesOf = (d: Doc) => (isSheet(d.filename) ? sheetTables(d.lines) : []);

/** Whether a cell, or the words after a label, are this value. */
function says(key: FactKey, norm: string, value: string, text: string): boolean {
  const t = text.trim(), n = flat(t);
  if (!n) return false;
  switch (FACTS[key].type) {
    case "number": case "money": { const x = numbers(t); return x.length === 1 && x[0] === Number(norm); }
    case "date": return t.includes(norm) || (!/^\d+$/.test(t) && !/\d{4}-\d\d-\d\d/.test(t) && !Number.isNaN(Date.parse(`${t} UTC`)) && new Date(`${t} UTC`).toISOString().slice(0, 10) === norm);
    case "yesno": return norm === "yes" ? /^yes\b/.test(n) : /^(no|none)\b/.test(n);
    case "sprinkler": return n === norm || (sprinklerIn(t) ?? levelIn(t)) === norm;
    case "zone": return n.replace(/^zone /, "").toUpperCase() === norm;
    default: return flat(value) === n || (wordsIn(value) > 1 && (` ${n} `.includes(` ${flat(value)} `) || (overlap(value, t) >= 0.85 && overlap(t, value) >= 0.6)));
  }
}

type Claim = Omit<Fact, "id" | "verified">;
const amount = (key: FactKey) => FACTS[key].type === "number" || FACTS[key].type === "money";
/**
 * The words can be on the line and still belong to something else: a roof year is not the year built.
 * In a table the value has to stand under its own heading. In a form it has to follow its own label.
 */
function wrongPlace(docs: Doc[], f: Claim): { problem: string; blank?: boolean } | undefined {
  const d = docs.find((x) => x.ref === f.doc), line = d?.lines.find((l) => l.n === f.line); if (!d || !line) return;
  const other = (h: string, keys: readonly FactKey[] = FACT_KEYS) => !HEAD[f.key].test(flat(h)) && keys.some((k) => k !== f.key && HEAD[k].test(flat(h)));
  const table = tablesOf(d).find((t) => (t.heading?.length ?? 0) >= 3 && t.rows.some((r) => r.n === f.line));
  if (table) {
    const head = table.heading!, cells = table.rows.find((r) => r.n === f.line)!.cells, own = head.flatMap((h, i) => (HEAD[f.key].test(flat(h)) ? [i] : []));
    const holds = (i: number) => says(f.key, f.norm, f.value, cells[i]) || (amount(f.key) ? numbers(cells[i]).includes(Number(f.norm)) : FACTS[f.key].type === "text" && !!flat(f.quote) && ` ${flat(cells[i])} `.includes(` ${flat(f.quote)} `));
    if (own.some(holds)) return;
    if (own.length) return own.every((i) => !cells[i].trim()) ? { problem: `The ${head[own[0]].toLowerCase()} column is blank in that row.`, blank: true } : { problem: `The ${head[own[0]].toLowerCase()} column says ${cells[own.find((i) => cells[i].trim())!].trim()}.` };
    // A heading nobody foresaw is left to the reader, but not one that belongs to another value.
    const at = head.flatMap((_, i) => (cells[i].trim() && holds(i) ? [i] : []));
    return at.length && at.every((i) => other(head[i])) ? { problem: `It stands under ${head[at[0]].toLowerCase()}.`, blank: true } : undefined;
  }
  const label = /^([^:,]{2,90}):\s*(.+)$/.exec(line.text.trim());
  if (label && amount(f.key) && other(label[1], FACT_KEYS.filter(amount)) && !HEAD[f.key].test(flat(label[2]))) return { problem: `That line gives the ${label[1].toLowerCase()}.` };
}
/** The words were found, whether or not the value can be read from them. */
const onLine = (f: { problem?: string }) => !f.problem || !/were not found/.test(f.problem);
/** The words are on the line, and the line is about this value. Every value an agent reads has to pass it. */
export function checkFact(docs: Doc[], claim: Claim): Omit<Fact, "id"> & { blank?: boolean } {
  const f = verifyFact(docs, claim), wrong = f.verified || onLine(f) ? wrongPlace(docs, f) : undefined;
  return wrong && (f.verified || wrong.blank) ? { ...f, verified: false, ...wrong } : f;
}
type Place = { location: number; street: string; town: string };
const placesOf = (facts: Pick<Fact, "key" | "location" | "value">[]): Place[] => facts.filter((f) => f.key === "address").map((f) => { const [street, town] = f.value.split(",").map(flat); return { location: f.location, street, town: town ?? "" }; }).filter((p) => p.street.length > 3);
/** The building a line is about: its own number when it can be told, 0 when the line names none, and -1 when it names several. */
function buildingOf(text: string, places: Place[]) {
  const t = ` ${flat(text)} `, by = (k: "street" | "town") => [...new Set(places.filter((p) => p[k].length > 3 && t.includes(` ${p[k]} `)).map((p) => p.location))], hit = by("street").length ? by("street") : by("town");
  return hit.length === 1 ? hit[0] : hit.length ? -1 : 0;
}

/** Every line that states this value under its own heading or label, and every line that is nearly the words the agent quoted. */
function linesFor(f: Claim, docs: Doc[], places: Place[]) {
  const sure: Cite[] = [], near: Cite[] = [], per = FACTS[f.key].perLocation, several = new Set(places.map((p) => p.location)).size > 1, type = FACTS[f.key].type;
  for (const d of docs) {
    const inTable = new Set<number>();
    // A letter about one building names it once, and its other lines are about that building too.
    const named = new Set(d.lines.map((l) => buildingOf(l.text, places)).filter(Boolean)), only = named.size === 1 ? [...named][0] : 0;
    for (const t of tablesOf(d)) {
      const col = t.heading?.findIndex((h) => HEAD[f.key].test(flat(h))) ?? -1, id = t.heading?.findIndex((h) => /^(loc(ation)?|building|site)?( ?(no|number|id))?$/.test(flat(h))) ?? -1;
      if (!t.heading || t.heading.length < 3) continue;
      for (const row of t.rows) {
        inTable.add(row.n);
        // A value in a table only counts under its own heading, and in the row of its own building.
        if (!per || col < 0 || !says(f.key, f.norm, f.value, row.cells[col])) continue;
        const own = buildingOf(row.cells.join(" "), places), mine = own ? own === f.location : id >= 0 ? Number(row.cells[id]) === f.location : t.rows.length === 1 && f.location === 1;
        if (mine || (f.key === "address" && !own)) sure.push({ doc: d.ref, line: row.n, quote: row.cells[col].trim() });
      }
    }
    for (const l of d.lines) {
      if (inTable.has(l.n)) continue;
      const own = per ? buildingOf(l.text, places) || only : 0;
      if (per && f.key !== "address" && (own > 0 ? own !== f.location : several)) continue;
      const m = /^([^:,]{2,90})[:,]\s*(.+)$/.exec(l.text);
      if (m && HEAD[f.key].test(flat(m[1])) && says(f.key, f.norm, f.value, m[2])) { sure.push({ doc: d.ref, line: l.n, quote: l.text.trim() }); continue; }
      // Outside a form, the line has to be nearly the words that were quoted, and to carry the value.
      const long = wordsIn(f.quote) >= 4 && overlap(f.quote, l.text) >= 0.85;
      const carries = type === "number" || type === "money" ? numbers(l.text).includes(Number(f.norm)) && (long || HEAD[f.key].test(flat(l.text))) : type === "date" ? long && l.text.includes(f.norm) : type === "sprinkler" ? long && levelIn(l.text) === f.norm : long;
      if (carries) near.push({ doc: d.ref, line: l.n, quote: l.text.trim() });
    }
  }
  return { sure, near };
}

/** Tests one claim, and looks for its real line when the one it gave does not hold. A claim is blank when the document leaves that cell empty, so nothing was read at all. A line that was corrected keeps what the agent said beside it. */
export function matchFact(docs: Doc[], claim: Claim, all: Pick<Fact, "key" | "location" | "value">[]): Omit<Fact, "id"> & { blank?: boolean } {
  const f = tidy(claim, docs), norm = cleanNorm(f.key, f.norm) || cleanNorm(f.key, f.value), at = verifyFact(docs, { ...f, norm: norm || f.norm }), places = placesOf(all);
  // The right word in the row of another building is still the wrong line.
  const row = docs.find((d) => d.ref === at.doc), table = onLine(at) && f.location && row ? tablesOf(row).find((t) => (t.heading?.length ?? 0) >= 3 && t.rows.some((r) => r.n === at.line)) : undefined;
  const own = table ? buildingOf(row!.lines.find((l) => l.n === at.line)!.text, places) : 0, astray = own > 0 && own !== f.location, given = astray ? at : checkFact(docs, { ...f, norm: norm || f.norm });
  if (given.verified && !astray) return given;
  const said = { doc: claim.doc, line: claim.line, quote: claim.quote }, lost = { ...given, verified: false, problem: astray ? "The line it points to is about another building." : given.problem, said };
  if (FACTS[f.key].type !== "text" && !norm) return lost;
  const { sure, near } = linesFor({ ...f, norm }, docs, places), beside = (x: Cite[]) => (x.some((c) => c.doc === f.doc) ? x.filter((c) => c.doc === f.doc) : x);
  // Several forms can state the same value under its own label, and each is a true source. Loose words count only when a single line fits.
  const hits = sure.length ? beside(sure).slice(0, 1) : near.length === 1 ? near : [];
  if (!hits.length && !given.verified) { // the exact words, standing in one other place
    const { doc: _, ...q } = f, at = docs.flatMap((d) => (findQuote(d, { ...q, doc: d.ref }) ? [d.ref] : []));
    const line = at.length === 1 ? findQuote(docs.find((d) => d.ref === at[0]), { ...f, doc: at[0] }) : 0, text = docs.find((d) => d.ref === at[0])?.lines.find((l) => l.n === line)?.text ?? "", who = f.location ? buildingOf(text, places) : 0;
    if (line && wordsIn(f.quote) >= 4 && !(who > 0 && who !== f.location)) hits.push({ doc: at[0], line, quote: f.quote });
  }
  if (!hits.length) return lost;
  const found = checkFact(docs, { ...f, norm, ...hits[0] });
  return found.verified ? { ...found, said } : lost;
}

/** The same for a claim or a premium: the one line that has both the amount and its date or period. */
export function matchAmount<T extends Cite>(docs: Doc[], claim: T, amount: number, when: string): T & { verified: boolean; said?: Cite } {
  const c = tidy(claim, docs), given = verifyAmount(docs, c, amount);
  if (given.verified) return { ...c, ...given };
  const said = { doc: claim.doc, line: claim.line, quote: claim.quote }, w = flat(when), fit = docs.flatMap((d) => d.lines.filter((l) => w.length > 3 && flat(l.text).includes(w) && [...numbers(l.text), ...l.text.split(",").map(Number)].some((n) => Math.round(n) === Math.round(amount))).map((l) => ({ doc: d.ref, line: l.n, quote: l.text.trim() })));
  return fit.length === 1 ? { ...c, ...fit[0], verified: true, said } : { ...c, ...given, said };
}
