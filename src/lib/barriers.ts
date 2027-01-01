/**
 * What stands between a referral or a decline and a quote, and what evidence or change would remove it.
 * Code works this out from the rules that did not pass. It then puts each change in place and applies the guide again, so the page never claims more than the guide allows.
 */
import { FACTS, type Check, type Fact, type FactKey, type RunResult } from "./domain";
import { GUIDELINES, LIMITS, allowedActions, applyGuidelines, bestFact, conflictsIn, locationsOf, lossSummary, missingFacts, totalInsuredValue, unmatchedFacts } from "./guidelines";
import { placeName } from "./schedule";

export type Barrier = { key: string; rule: string; title: string; /** What the file says now. */ now: string; /** What would change it. */ change: string; sources: string[]; /** The same for the broker, without our limits or anything else that is ours. null when it is not for the broker. */ tell: string | null };
export type Way = { barriers: Barrier[]; /** True when the guide would leave a quote open with every change in place. */ opens: boolean };
const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US"), n0 = (n: number) => n.toLocaleString("en-US");
const TITLE = (id: string) => GUIDELINES.find((g) => g.id === id)!.title;

/** The point an agent raised under a rule that takes judgement to find. Every page that says what stands in the way asks this. */
export const foundPoint = (r: Pick<RunResult, "findings">, id: string) => r.findings.find((f) => f.sources.includes(id) && (id === "G-13" || f.severity !== "info")) ?? (id === "G-15" ? r.findings.find((f) => f.severity !== "info" && /liability loss pattern/i.test(f.title)) : undefined);
export function wayToQuote(r: RunResult, broker: string, today = new Date()): Way | null {
  if (r.recommendation?.action !== "refer" && r.recommendation?.action !== "decline") return null;
  const facts = r.facts, locs = locationsOf(facts), out: Barrier[] = [], assumed: Fact[] = [], dropped = new Set<string>();
  let losses = r.losses, premiums = r.premiums;
  const place = (l: number) => placeName(facts, l), at = (l: number) => (locs.length > 1 && l ? ` at ${place(l)}` : ""), num = (k: FactKey, l = 0) => Number(bestFact(facts, k, l)?.norm);
  /** Puts a value in place of the one on the file, as a person's entry would. */
  const suppose = (key: FactKey, location: number, norm: string) => assumed.push({ id: `X${assumed.length}`, key, location, value: norm, norm, doc: "", line: 0, quote: "", verified: true, enteredBy: { name: "", at: "", reason: "" } });
  const words = (t: string) => t.replace(/ at location (\d+)/g, (_, l) => ` at ${place(Number(l))}`);
  const add = (c: Check, change: string, tell: string | null, l = 0) => out.push({ key: `${c.id}@${l}`, rule: c.id, title: c.title + at(l), now: words(c.detail).replace(l ? at(l) : "\u0000", ""), change, sources: c.sources, tell });

  for (const c of r.checks.filter((x) => x.result === "refer" || x.result === "decline")) {
    const l = Number(/location (\d+)/.exec(c.detail)?.[1] ?? (["G-03", "G-04", "G-05"].includes(c.id) ? locs[0] : 0));
    if (c.id === "G-02") { const over = totalInsuredValue(facts).total - LIMITS.underwriterTiv; add(c, `${totalInsuredValue(facts).total > LIMITS.seniorTiv ? "The Chief Underwriting Officer’s own decision" : `A senior underwriter’s decision. They can quote up to ${usd(LIMITS.seniorTiv)}`}. An underwriter could only quote it if the insured value were ${usd(over)} lower.`, null); for (const k of ["building_value", "contents_value", "bi_value"] as FactKey[]) for (const x of locs) if (num(k, x)) suppose(k, x, String(Math.floor(num(k, x) * LIMITS.underwriterTiv / totalInsuredValue(facts).total))); }
    else if (c.id === "G-03") { add(c, `A completion certificate that shows full sprinkler protection for all ${n0(num("area_sqft", l))} sq ft.`, `A completion certificate that shows sprinklers cover all ${n0(num("area_sqft", l))} sq ft${at(l)}.`, l); suppose("sprinklers", l, "full"); }
    else if (c.id === "G-04") { const y = today.getUTCFullYear() - LIMITS.roofAge; add(c, `An invoice that shows the roof was replaced in ${y} or later. Otherwise a roof survey, which the guide asks for before a decision.`, `An invoice or a survey that shows the age and condition of the roof${at(l)}.`, l); suppose("roof_year", l, String(y)); }
    else if (c.id === "G-05") { add(c, "An official flood map change that puts the site outside zones A and V, confirmed by the hazard service. The broker’s own zone is not enough.", `Official evidence that the flood zone${at(l)} has changed, such as a flood map revision.`, l); dropped.add(c.id); }
    else if (c.id === "G-06") { const s = lossSummary(losses, premiums), most = Math.floor(s.premium * LIMITS.lossRatio); add(c, `A newer loss run, if any claim has since closed for less. The guide allows claims of up to ${usd(most)} against this premium, which is ${usd(s.incurred - most)} less than now.`, "The latest loss run, with the status of every open claim and any that have since closed for less."); losses = losses.slice(0, 1).map((x) => ({ ...x, incurred: most })); }
    else if (c.id === "G-08") { add(c, `Proof that the charge is ${n0(LIMITS.ammoniaLb)} lb or less. Otherwise an engineering review, which the guide asks for before a decision.`, "The latest engineering or inspection report on the ammonia system."); suppose("ammonia_lb", 0, String(LIMITS.ammoniaLb)); }
    else if (c.id === "G-09") { add(c, "The panel maker’s specification, or a survey, that shows the panel cores do not burn.", "The panel maker’s specification, or a survey, that shows how the panels behave in a fire."); suppose("insulated_panels", 0, "no"); }
    else if (c.id === "G-10" && bestFact(facts, "prior_cancellation")?.norm === "no") dropped.add(c.id); // Our records say it, and the application does not. G-14 asks for that below.
    else if (c.id === "G-10") { add(c, `The insurer’s letter about the cancellation, if it shows that it was more than ${LIMITS.lossYears} years ago or did not happen.`, "The insurer’s letter about the cancellation, with its date and the reason."); suppose("prior_cancellation", 0, "no"); }
    else if (c.id === "G-11") { add(c, "An inspection certificate for the dust collection, and for an enclosed spray booth if anything is sprayed.", "An inspection certificate for the dust collection, and for the spray booth if anything is sprayed."); suppose("dust_collection", 0, "yes"); suppose("spray_booth", 0, "yes"); }
  }
  // The same fact can hold up two rules. It is named once.
  const named = (key: FactKey, l: number) => assumed.some((f) => f.key === key && f.location === l);
  for (const c of conflictsIn(facts)) if (!named(c.key, c.location)) { out.push({ key: `G-12@${c.key}${c.location}`, rule: "G-12", title: TITLE("G-12"), now: `The documents disagree about ${FACTS[c.key].label.toLowerCase()}${at(c.location)}.`, change: "One answer, with a document behind it.", tell: `One answer about ${FACTS[c.key].label.toLowerCase()}${at(c.location)}, with a document behind it.`, sources: c.facts.map((f) => f.id) }); suppose(c.key, c.location, c.facts[0].norm); }
  for (const m of missingFacts(facts)) if (!named(m.key, m.location)) { out.push({ key: `G-01@${m.key}${m.location}`, rule: "G-01", title: TITLE("G-01"), now: `Nobody has sent ${FACTS[m.key].label.toLowerCase()}${at(m.location)}.`, change: `A document that states ${FACTS[m.key].label.toLowerCase()}${at(m.location)}.`, sources: [], tell: `A document that states ${FACTS[m.key].label.toLowerCase()}${at(m.location)}.` }); dropped.add("G-01"); }
  for (const u of unmatchedFacts(facts)) if (!named(u.key, u.location)) { out.push({ key: `G-01@${u.key}${u.location}`, rule: "G-01", title: TITLE("G-01"), now: `${FACTS[u.key].label}${at(u.location)} was read, but not matched to a line.`, change: "One of us has to check it against the document.", sources: [u.fact.id], tell: null }); suppose(u.key, u.location, u.fact.norm || u.fact.value); }
  const g07 = r.checks.find((c) => c.id === "G-07" && c.result === "missing");
  if (g07) { add(g07, `A loss run that covers ${LIMITS.lossYears} years and is dated within the last ${LIMITS.lossRunDays} days.`, "A recent loss run for the last five years, from every insurer."); dropped.add("G-07"); }
  // These three are found by an agent, because they take judgement.
  const LETTER = `A signed broker of record letter that names ${broker}.`, PROOF = "Proof of what has been done about the cause of these claims, such as finished works and an inspection since.";
  const FOUND: [string, string, string][] = [["G-13", LETTER, LETTER], ["G-14", "A written explanation from the client of what our own records show. We ask without accusing anyone.", "The client’s full insurance history for the last five years, including any policy that was cancelled or held under another name."], ["G-15", PROOF, PROOF.replace("these claims", "the liability claims")]];
  for (const [id, change, tell] of FOUND) { const f = foundPoint(r, id); if (f) out.push({ key: `${id}@0`, rule: id, title: TITLE(id), now: f.detail, change, tell, sources: f.sources }); }
  if (!out.length) return null;

  const then = applyGuidelines({ ...r, facts: [...facts.filter((f) => !assumed.some((a) => a.key === f.key && a.location === f.location)), ...assumed], losses, premiums, today }).filter((c) => !dropped.has(c.id) || c.result === "pass");
  return { barriers: out, opens: allowedActions(then).includes("quote") };
}
