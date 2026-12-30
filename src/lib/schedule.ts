/** The schedule of locations, worked out once and drawn the same way on every page. Safe to use in the browser. */
import type { DocLine, Fact, FactKey, RunResult } from "./domain";

export type Protection = "full" | "partial" | "none" | "disputed" | "unknown";
export type Building = { location: number; place: string; value: number; protection: Protection };
export const PROTECTION: Record<Protection, string> = { full: "Full sprinklers", partial: "Partial sprinklers", none: "No sprinklers", disputed: "Sprinklers disputed", unknown: "Sprinklers not stated" };

const at = (facts: Fact[], key: FactKey, l: number) => facts.filter((f) => f.key === key && f.location === l && f.value.trim());
const pick = (all: Fact[]) => all.find((f) => f.enteredBy) ?? all.find((f) => f.verified) ?? all[0];
export const locations = (facts: Fact[]) => [...new Set(facts.filter((f) => f.location > 0).map((f) => f.location))].sort((a, b) => a - b);

/** "Akron" when only one building is there, the street when there are several, "location 2" when no address was given. */
export function placeName(facts: Fact[], l: number) {
  const parts = (n: number) => pick(at(facts, "address", n))?.value.split(",").map((x) => x.trim());
  const mine = parts(l);
  if (!mine?.[0]) return `location ${l}`;
  return mine[1] && locations(facts).filter((n) => parts(n)?.[1] === mine[1]).length === 1 ? mine[1] : mine[0];
}
export function schedule(result: RunResult | null | undefined): Building[] {
  const facts = result?.facts ?? [];
  return locations(facts).map((location) => {
    const s = at(facts, "sprinklers", location), person = s.find((f) => f.enteredBy);
    const levels = [...new Set((person ? [person] : s).map((f) => f.norm).filter(Boolean))];
    const value = (["building_value", "contents_value", "bi_value"] as FactKey[]).reduce((n, k) => n + (Number(pick(at(facts, k, location))?.norm) || 0), 0);
    return { location, place: placeName(facts, location), value, protection: levels.length > 1 ? "disputed" : ((levels[0] as Protection) ?? "unknown") };
  });
}
/** Rules speak of "location 3". People speak of Akron. */
export const inPlaces = (text: string, facts: Fact[]) => text.replace(/\blocation (\d+)\b/g, (_, n) => placeName(facts, Number(n)));

export const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
export const short = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1).replace(/\.0$/, "")}m` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : usd(n));
export const longDate = (iso: string) => (/^\d{4}-\d\d-\d\d$/.test(iso) ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : iso);
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/** The words around a quote, so that a one-word cell still makes sense. */
export function passage(lines: DocLine[] | undefined, f: { line: number; quote: string }, sheet = false) {
  if (sheet && lines) for (const t of sheetTables(lines)) {
    const row = t.rows.find((r) => r.n === f.line), at = row?.cells.findIndex((c) => c.toLowerCase() === f.quote.toLowerCase()) ?? -1;
    if (row && t.heading && at >= 0) return { before: `${t.heading[at]}: `, hit: nice(row.cells[at]), after: "" };
  }
  const text = lines?.find((l) => l.n === f.line)?.text ?? f.quote, i = text.toLowerCase().indexOf(f.quote.toLowerCase());
  if (i < 0) return { before: "", hit: f.quote, after: "" };
  const from = Math.max(0, i - 60), to = Math.min(text.length, i + f.quote.length + 60);
  return { before: (from ? "…" : "") + text.slice(from, i), hit: text.slice(i, i + f.quote.length), after: text.slice(i + f.quote.length, to) + (to < text.length ? "…" : "") };
}

/** "locations_and_values.csv" reads as "Locations and values". */
export const docName = (f: string) => { const t = f.replace(/\.(pdf|csv|xlsx|txt|eml)$/i, "").replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
export const isSheet = (f: string) => /\.(csv|xlsx)$/i.test(f);
export const cells = (line: string) => [...line.matchAll(/("((?:[^"]|"")*)"|[^,]*)(,|$)/g)].slice(0, -1).concat(line.endsWith(",") ? [["", ""] as unknown as RegExpExecArray] : []).map((m) => (m[2] ?? m[1]).replace(/""/g, '"'));
/** A row of only words, followed by rows of the same width, is a heading. */
const isHeading = (row: string[]) => row.length > 1 && row.every((c) => c && !/^[\d$.,-]+$/.test(c));
export function sheetTables(lines: DocLine[]) {
  const out: { heading: string[] | null; rows: { n: number; cells: string[] }[] }[] = [];
  for (const [i, l] of lines.entries()) {
    const c = cells(l.text), next = lines[i + 1] && cells(lines[i + 1].text), last = out.at(-1);
    if (isHeading(c) && next && next.length === c.length && next.some((x) => /\d/.test(x))) out.push({ heading: c, rows: [] });
    else if (last && (last.heading?.length ?? 2) === c.length) last.rows.push({ n: l.n, cells: c });
    else out.push({ heading: null, rows: [{ n: l.n, cells: c }] });
  }
  return out;
}
export const nice = (c: string) => (/^\d{5,}$/.test(c) ? Number(c).toLocaleString("en-US") : c);
