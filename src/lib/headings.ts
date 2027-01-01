/** What a column heading or a form label says when it introduces a value. Safe to use in the browser. */
import type { FactKey } from "./domain";

export const HEAD: Record<FactKey, RegExp> = {
  insured_name: /applicant|insured$|insured name|legal name|business name/, business_description: /description|nature of business|what .* do/, occupancy: /occupancy|used? (for|of)/, effective_date: /effective|inception|start/, coverage_requested: /cover(age)?s?\b/,
  prior_cancellation: /cancel|non ?renew/, competing_insurers: /other (insurer|market)/, ammonia_lb: /ammonia/, insulated_panels: /panel/, dust_collection: /dust/, spray_booth: /booth|spray/, loss_run_valued: /valued|valuation|as of/,
  stated_total: /^total (insured|sum insured|values?)|^tiv\b/, address: /address/, construction: /^(type of )?construction( type| class)?$/, year_built: /built|construction (year|date)|year of construction/, area_sqft: /area|sq(uare)? ?f/, roof_year: /roof/, sprinklers: /sprinkler/, flood_zone: /flood/,
  building_value: /buildings? .*(value|limit|amount)|value of .*building|^buildings?$/, contents_value: /contents|stock|equipment/, bi_value: /income|interruption|^bi\b/,
};
export const flat = (s: string) => s.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/['\u2019]/g, "").replace(/[^a-z0-9.]+/g, " ").replace(/\.(?!\d)/g, "").trim();
const bare = (s: string) => s.toLowerCase().replace(/[$,\s]/g, "");
/**
 * The cells of one row that hold a value. An agent often quotes the whole row, and then the value has to be found in it:
 * under its own heading first, and by the value itself otherwise. Empty when the row does not hold it.
 */
export function cellsOf(heading: string[], cells: string[], f: { key?: FactKey; quote: string; norm?: string }): number[] {
  const same = (c: string, t?: string) => !!t && !!c.trim() && bare(c) === bare(t), at = (test: (c: string, i: number) => boolean) => cells.flatMap((c, i) => (test(c, i) ? [i] : []));
  const own = f.key ? at((c, i) => HEAD[f.key!].test(flat(heading[i] ?? "")) && !!c.trim()) : [], said = at((c) => same(c, f.quote) || same(c, f.norm));
  const both = own.filter((i) => said.includes(i));
  return both.length ? both : said.length ? said : own.length === 1 ? own : [];
}
