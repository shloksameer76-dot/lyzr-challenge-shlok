/**
 * A wrong insured value is Tarnfield's most serious error, so the total a document states is read by code, not by an agent.
 * The guide then compares it with the sum of the values. Rounded totals ("about $18m") are left alone, because they cannot prove anything.
 */
import { type Doc, type Fact, type FactKey } from "./domain";
import { isSheet, sheetTables } from "./schedule";

const FULL = /\b(?:total (?:insured|sum insured|values?)(?: values?)?|tiv)\b\s*(?:is|of|at|comes to|[:,=])*\s*\$?\s*(\d{1,3}(?:,\d{3})+|\d{6,})(?![\d,]*\d)(?:\.\d+)?(?! ?(?:m|million|k)\b)/i;
const VALUES: [FactKey, RegExp][] = [["building_value", /^buildings?\b/i], ["contents_value", /contents|stock|equipment/i], ["bi_value", /income|interruption|^bi\b/i]];
const digits = (t: string) => t.replace(/\.\d+$/, "").replace(/\D/g, ""), lower = (t: string) => t.toLowerCase();

/** The total insured value each document states, with its line. At most one for each document. */
export function statedTotals(docs: Doc[], facts: Pick<Fact, "key" | "location" | "value">[]): Omit<Fact, "id">[] {
  const streets = facts.filter((f) => f.key === "address"), several = new Set(streets.map((f) => f.location)).size > 1;
  /** A total for one building of several is not the total of the submission. */
  const oneOf = (t: string) => several && (/\b(location|building) \d/i.test(t) || streets.some((f) => f.value.split(",").slice(0, 2).some((p) => p.trim().length > 3 && lower(t).includes(lower(p.trim())))));
  const made = (d: Doc, line: number, quote: string, n: string) => ({ key: "stated_total" as const, location: 0, value: `$${Number(n).toLocaleString("en-US")}`, norm: n, doc: d.ref, line, quote, verified: true });
  return docs.flatMap((d) => {
    if (isSheet(d.filename)) for (const t of sheetTables(d.lines)) {
      const row = t.heading && t.rows.findLast((r) => r.cells.some((c) => /^\s*(grand |sub)?totals?\b/i.test(c))); if (!row) continue;
      const whole = t.heading!.findIndex((h) => /^(total|tiv\b)/i.test(h)), at = (i: number) => (i >= 0 ? digits(row.cells[i] ?? "") : ""), parts = VALUES.map(([, re]) => at(t.heading!.findIndex((h) => re.test(h)))).filter(Boolean);
      const n = at(whole) || (parts.length >= 2 ? String(parts.reduce((s, x) => s + Number(x), 0)) : ""); if (n) return [made(d, row.n, d.lines.find((l) => l.n === row.n)!.text, n)];
    }
    for (const l of d.lines) { const m = FULL.exec(l.text); if (m && !oneOf(l.text)) return [made(d, l.n, m[0], digits(m[1]))]; }
    return [];
  });
}
/** Puts the stated totals beside the facts an agent read. */
export function withTotals(facts: Fact[], docs: Doc[]): Fact[] {
  const mine = facts.filter((f) => f.key !== "stated_total" || f.enteredBy); let n = Math.max(0, ...facts.filter((f) => /^F\d/.test(f.id)).map((f) => Number(f.id.slice(1))));
  return [...mine, ...statedTotals(docs, mine).map((f) => ({ ...f, id: `F${++n}` }))];
}

