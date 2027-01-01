/**
 * Tarnfield's appetite guide (a stand-in written for this product) and the code that applies them.
 * Anything with a number or a limit is decided here, in code, and never by a model.
 */
import { FACTS, FACT_KEYS, USERS, type Role, type User, type Action, type Check, type Fact, type FactKey, type Finding, type Loss, type Premium, type RecordHit } from "./domain";
import { hazardFor } from "../standins/policy-system";

export const GUIDELINE_VERSION = "2026.4";
export const LIMITS = { underwriterTiv: 10_000_000, seniorTiv: 50_000_000, sprinklerArea: 25_000, roofAge: 20, lossRatio: 0.6, lossYears: 5, lossRunDays: 90, ammoniaLb: 10_000 };

export const GUIDELINES: { id: string; title: string; text: string }[] = [
  { id: "G-01", title: "Information needed to quote", text: "A quote needs the legal name, operations, start date, cancellation history, a dated loss run and, for every building, its address, construction, year built, area, roof year, sprinkler protection and values." },
  { id: "G-02", title: "Underwriter authority", text: "An underwriter may quote up to $10,000,000 total insured value, and refers anything above it. A senior underwriter may quote up to $50,000,000. Above that only the Chief Underwriting Officer may. Any exception to this guide is referred too." },
  { id: "G-03", title: "Sprinkler protection", text: "Buildings over 25,000 sq ft used for storage, processing or manufacturing need full sprinkler protection. Partial or no protection is referred." },
  { id: "G-04", title: "Roof age", text: "A roof older than 20 years is referred for a roof survey." },
  { id: "G-05", title: "Flood", text: "Buildings in flood zones beginning with A or V are outside appetite and are declined. The hazard service prevails over the zone given by the broker." },
  { id: "G-06", title: "Loss ratio", text: "A five year loss ratio above 60% is referred." },
  { id: "G-07", title: "Loss history", text: "Loss runs must cover five years and be valued within 90 days. A shorter history is missing information." },
  { id: "G-08", title: "Ammonia refrigeration", text: "An ammonia charge above 10,000 lb is referred for an engineering review." },
  { id: "G-09", title: "Combustible insulated panels", text: "Expanded polystyrene or polyurethane core panels are referred." },
  { id: "G-10", title: "Cancellation history", text: "Any cancellation or non-renewal in the last five years is referred." },
  { id: "G-11", title: "Woodworking", text: "Woodworking needs dust collection, and any spray finishing needs an enclosed booth. If either is absent, refer." },
  { id: "G-12", title: "Conflicting information", text: "Where documents disagree on a fact, the difference is resolved with the broker before a quote. An independent survey is preferred to a broker statement. Values that do not add up to the stated total are treated the same way." },
  { id: "G-13", title: "Same business from two brokers", text: "If the business is already open with another broker, no terms are released until a broker of record letter settles who represents the client." },
  { id: "G-14", title: "Undisclosed history", text: "If our own records contradict a statement in the application, refer and tell the compliance lead. Do not accuse the broker. Ask for an explanation." },
  { id: "G-15", title: "Liability loss pattern", text: "Three or more similar liability claims in five years suggest a premises problem. Refer, and ask what has been done to correct it." },
];

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const num = (f?: Fact) => (f && f.norm !== "" && Number.isFinite(Number(f.norm)) ? Number(f.norm) : undefined);

export const LEGAL = /,?\s+(inc|llc|l\.l\.c|ltd|lp|llp|corp|corporation)\.?$/i;
/** Whole-business facts sit at location 0. Everything else sits at 1, 2, 3... */
export function locationsOf(facts: Fact[]): number[] {
  const s = new Set(facts.filter((f) => f.location > 0).map((f) => f.location));
  return s.size ? [...s].sort((a, b) => a - b) : [1];
}
export const factsFor = (facts: Fact[], key: FactKey, location = 0) => facts.filter((f) => f.key === key && f.location === location && f.value.trim() !== "");
/** The fact to rely on: one a person entered, otherwise the first one the documents support. */
export const bestFact = (facts: Fact[], key: FactKey, location = 0) => {
  const all = factsFor(facts, key, location);
  // An email uses the short name of a business. The legal name is the one with its form behind it, wherever it stands.
  if (key === "insured_name") all.sort((a, b) => Number(LEGAL.test(b.value)) - Number(LEGAL.test(a.value)));
  return all.find((f) => f.enteredBy) ?? all.find((f) => f.verified) ?? all[0];
};
const comparable = (key: FactKey) => FACTS[key].type !== "text";
/** A value counts once its words were found in a document, or a person entered it. Until then it is shown, and marked, but no rule uses it. */
export const usable = (f: Fact) => f.verified || !!f.enteredBy;
/** True when the broker's reply gives one answer to something the first documents disagreed about. */
export const answeredBy = (c: { facts: Fact[] }, replied: string[] = []) => new Set(c.facts.filter((f) => replied.includes(f.doc)).map((f) => f.norm)).size === 1;

export function conflictsIn(facts: Fact[]) {
  const out: { key: FactKey; location: number; facts: Fact[] }[] = [];
  for (const key of FACT_KEYS) {
    if (!comparable(key)) continue;
    for (const loc of FACTS[key].perLocation ? locationsOf(facts) : [0]) {
      const all = factsFor(facts, key, loc).filter((f) => f.norm && usable(f));
      if (all.some((f) => f.enteredBy)) continue; // a person has settled it
      if (new Set(all.map((f) => f.norm)).size > 1) out.push({ key, location: loc, facts: all });
    }
  }
  // An insured value comes first. A wrong one is the most serious error.
  return out.sort((a, b) => Number(isValue(b.key)) - Number(isValue(a.key)));
}

/** What nobody has found: no document says it, as far as anyone can tell, so the broker is asked. A value that was read and not matched is a different matter, and is in unmatchedFacts. */
export function missingFacts(facts: Fact[]) {
  const out: { key: FactKey; location: number }[] = [];
  for (const key of FACT_KEYS) {
    const d = FACTS[key];
    if (!d.required) continue;
    for (const loc of d.perLocation ? locationsOf(facts) : [0]) if (!factsFor(facts, key, loc).length) out.push({ key, location: loc });
  }
  return out;
}
export type Unmatched = { key: FactKey; location: number; fact: Fact; /** What the documents do say, when it is something else. */ other?: Fact };
/** Values an agent read that code could not find in a document. No rule uses them, and the broker is not asked. A person checks each one. */
export function unmatchedFacts(facts: Fact[]): Unmatched[] {
  return FACT_KEYS.flatMap((key) => (FACTS[key].perLocation ? locationsOf(facts) : [0]).flatMap((location) => {
    const all = factsFor(facts, key, location), sure = all.filter(usable), loose = all.filter((f) => !usable(f));
    if (!loose.length || all.some((f) => f.enteredBy)) return [];
    // Beside a value that was matched, another one matters only when it can be compared and says something else.
    const fact = sure.length ? loose.find((f) => comparable(key) && f.norm && !sure.some((x) => x.norm === f.norm)) : loose[0];
    return fact ? [{ key, location, fact, ...(sure.length ? { other: sure[0] } : {}) }] : [];
  }));
}

export function totalInsuredValue(facts: Fact[]) {
  const keys: FactKey[] = ["building_value", "contents_value", "bi_value"];
  const used = locationsOf(facts).flatMap((l) => keys.map((k) => bestFact(facts.filter(usable), k, l))).filter((f): f is Fact => num(f) !== undefined);
  return { total: used.reduce((s, f) => s + num(f)!, 0), used };
}

/** Who a referral goes to. Up to the senior underwriter's limit it is theirs, and above that, or from them, it is the Chief Underwriting Officer's. */
export const refersTo = (from: Role, total: number): User => USERS.find((u) => u.role === (from === "senior" || total > LIMITS.seniorTiv ? "chief" : "senior"))!;
/** True while the insured value is in doubt: documents that differ on a value, a value nobody has matched to its line, or a total the values do not add up to. Nobody can quote then, whatever their limit. */
export const valueInDoubt = (facts: Fact[]) => valueDisputed(facts) || unmatchedFacts(facts).some((c) => isValue(c.key));
const isValue = (k: FactKey) => /_value$|^stated_total$/.test(k);
/** "$3,300,000", however the document writes it. */
export const plainValue = (f: Fact) => (FACTS[f.key].type === "money" && num(f) !== undefined ? money(num(f)!) : f.value);
/** The documents themselves disagree about an insured value. Only the broker can say which is right. */
export const valueDisputed = (facts: Fact[]) => !!totalGap(facts) || conflictsIn(facts).some((c) => isValue(c.key));
/** What a document states as the total against what its values add up to. Nothing is said until every building has its values, and while the documents still disagree about one of them. */
export function totalGap(facts: Fact[]): { stated: number; sum: number; fact: Fact } | null {
  const fact = bestFact(facts.filter(usable), "stated_total"), stated = num(fact); if (!fact || stated === undefined) return null;
  const keys: FactKey[] = ["building_value", "contents_value", "bi_value"];
  if (locationsOf(facts).some((l) => keys.slice(0, 2).some((k) => !factsFor(facts, k, l).some(usable))) || [...conflictsIn(facts), ...unmatchedFacts(facts)].some((c) => keys.includes(c.key) || c.key === "stated_total")) return null;
  const sum = totalInsuredValue(facts).total; return Math.abs(stated - sum) > 1 ? { stated, sum, fact } : null;
}

export function lossSummary(losses: Loss[], premiums: Premium[]) {
  const incurred = losses.reduce((s, l) => s + l.incurred, 0);
  const premium = premiums.reduce((s, p) => s + p.amount, 0);
  return { incurred, premium, ratio: premium > 0 ? incurred / premium : undefined, years: new Set(premiums.map((p) => p.period.trim())).size };
}

/** A cancelled policy in our own records that an agent judged to be this business, or that stands at one of its addresses. */
function ourCancellation(facts: Fact[], records: RecordHit[], findings: Finding[]) {
  const street = (a: string) => a.toLowerCase().split(",")[0].replace(/[^a-z0-9]/g, ""), here = facts.filter((f) => f.key === "address").map((f) => street(f.value));
  return records.find((r) => r.kind === "policy" && /cancelled|non-renewed/i.test(r.body) && (findings.some((f) => f.sources.includes(r.ref)) || here.includes(street(r.body))));
}
export function applyGuidelines(input: { facts: Fact[]; losses: Loss[]; premiums: Premium[]; today: Date; unreadable?: string[]; replied?: string[]; /** What our own systems returned, and the agents that have finished. */ records?: RecordHit[]; findings?: Finding[]; stages?: { name: string }[]; /** Only for trying out a new limit. */ limits?: typeof LIMITS }): Check[] {
  const L = input.limits ?? LIMITS;
  const { losses, premiums, today } = input, facts = input.facts.filter(usable);
  const locs = locationsOf(input.facts);
  const checks: Check[] = [];
  const conflicts = conflictsIn(facts), prevails = new Set<string>();
  /** A rule cannot pass on a fact the documents disagree about. It waits until a person has settled which one is right. */
  const add = (id: string, result: Check["result"], detail: string, sources: (Fact | Loss | Premium | string | undefined)[] = []) => {
    const used = sources.filter((s): s is Fact | Loss | Premium | string => !!s), open = result === "pass" ? conflicts.filter((c) => !prevails.has(c.key) && used.some((s) => typeof s !== "string" && c.facts.some((f) => f.id === s.id))) : [];
    const ids = [...new Set([...used.map((s) => (typeof s === "string" ? s : s.id)), ...open.flatMap((c) => c.facts.map((f) => f.id))])];
    checks.push({ id, title: GUIDELINES.find((g) => g.id === id)!.title, result: open.length ? "conflict" : result, detail: open.length ? `${detail} The documents disagree about ${[...new Set(open.map((c) => FACTS[c.key].label.toLowerCase()))].join(" and ")}, so this can't pass until a person settles it.` : detail, sources: ids, ...(open.length && open.every((c) => answeredBy(c, input.replied)) ? { answered: true } : {}) });
  };
  const at = (l: number) => (locs.length > 1 ? ` at location ${l}` : "");

  const none = missingFacts(input.facts), named = (x: { key: FactKey; location: number }[]) => x.map((m) => FACTS[m.key].label.toLowerCase() + (m.location ? at(m.location) : "")).join(", ");
  // Something the agents reported and code could not find is not known yet, whether or not the guide always asks for it.
  const loose = unmatchedFacts(input.facts), waits = (keys: FactKey[], l = 0) => loose.filter((u) => keys.includes(u.key) && u.location === l && !u.other);
  const unread = input.unreadable ?? [];
  if (unread.length) add("G-01", "missing", `Could not be read: ${unread.join(", ")}.`);
  if (loose.length) add("G-01", "unmatched", `Read by an agent, but not matched to a line in a document, so no rule uses it yet: ${named(loose)}. Check it against the document.`, loose.map((u) => u.fact));
  if (none.length || (!unread.length && !loose.length)) add("G-01", none.length ? "missing" : "pass", none.length ? `Missing: ${named(none)}.` : "Everything needed to quote is present.");

  const tiv = totalInsuredValue(facts), settling = valueDisputed(input.facts);
  const unsummed = locs.reduce((n, l) => n + waits(["building_value", "contents_value", "bi_value"], l).length, 0);
  if (tiv.used.length) add("G-02", tiv.total > L.underwriterTiv ? "refer" : unsummed ? "unmatched" : "pass", `Total insured value is ${money(tiv.total)}${unsummed ? `, without ${unsummed === 1 ? "one amount that has" : `${unsummed} amounts that have`} to be checked first` : ""}. The underwriter limit is ${money(L.underwriterTiv)}.${tiv.total > L.seniorTiv ? ` It is also above the senior underwriter limit of ${money(L.seniorTiv)}, so only the Chief Underwriting Officer can quote it.` : ""}${settling ? " The value is not confirmed yet." : ""}`, tiv.used);

  const occupancy = bestFact(facts, "occupancy");
  const needsSprinklers = /storage|warehouse|manufactur|process|print|wood|machine|plant|brew|bottl/i.test(occupancy?.value ?? "");
  for (const l of locs) {
    const s = factsFor(facts, "sprinklers", l), settled = s.find((f) => f.enteredBy), area = bestFact(facts, "area_sqft", l);
    const levels = (settled ? [settled] : s).map((f) => f.norm).filter(Boolean);
    if (!levels.length || num(area) === undefined || !occupancy) continue;
    const worst = levels.includes("none") ? "none" : levels.includes("partial") ? "partial" : "full";
    const applies = needsSprinklers && num(area)! > L.sprinklerArea;
    add("G-03", applies && worst !== "full" ? "refer" : "pass", `${num(area)!.toLocaleString("en-US")} sq ft with ${worst === "none" ? "no" : worst} sprinkler protection${at(l)}.${applies ? "" : " Full protection is not required for this size or use."}`, [area, ...(settled ? [settled] : s)]);
  }
  for (const l of locs) {
    const roof = bestFact(facts, "roof_year", l);
    if (num(roof) === undefined) continue;
    const age = today.getUTCFullYear() - num(roof)!;
    add("G-04", age > L.roofAge ? "refer" : "pass", `Roof is ${age} years old${at(l)}.`, [roof]);
  }
  for (const l of locs) {
    const address = bestFact(input.facts, "address", l), said = bestFact(input.facts, "flood_zone", l);
    const hz = address ? hazardFor(address.value) : undefined;
    const zone = hz?.flood_zone ?? said?.norm;
    if (hz) prevails.add("flood_zone"); else prevails.delete("flood_zone");
    if (!zone) { if (address && usable(address)) add("G-05", "missing", `No flood zone found for ${address.value}.`, [address]); continue; }
    const differs = hz && said?.norm && hz.flood_zone !== said.norm;
    // A decline has to rest on something we are sure of. If the address or the zone could not be matched to a document, it is confirmed first.
    const basis = hz ? address! : said!, sure = basis.verified || !!basis.enteredBy, outside = /^[AV]/i.test(zone);
    if (outside && !sure) { add("G-05", "unmatched", `Flood zone ${zone} would be outside appetite${at(l)}, but the ${hz ? "address" : "zone"} could not be matched to a document. Confirm it first.`, [address, said, hz?.ref]); continue; }
    if (!sure) continue; // G-01 already says that it has to be checked
    add("G-05", outside ? "decline" : "pass", `Flood zone ${zone}${at(l)}${hz ? " from the hazard service" : " as given by the broker"}.${differs ? ` The submission says ${said!.norm}.` : ""}`, [address, said, hz?.ref]);
  }

  const ls = lossSummary(losses, premiums);
  const unsure = [...losses, ...premiums].filter((x) => !x.verified && !x.enteredBy);
  if (unsure.length) add("G-06", "unmatched", `${unsure.length === 1 ? "One amount" : `${unsure.length} amounts`} in the claims history could not be matched to the document, so the loss ratio can't be relied on. Check ${unsure.length === 1 ? "it" : "them"} first.`, unsure);
  else if (ls.ratio !== undefined) add("G-06", ls.ratio > L.lossRatio ? "refer" : "pass", `${money(ls.incurred)} of losses against ${money(ls.premium)} of premium over ${ls.years} years is ${Math.round(ls.ratio * 100)}%.`, [...losses, ...premiums]);
  const valued = bestFact(facts, "loss_run_valued");
  if (valued?.norm) {
    const days = Math.round((today.getTime() - Date.parse(valued.norm)) / 86_400_000);
    const short = ls.years < L.lossYears, old = days > L.lossRunDays;
    add("G-07", short || old ? "missing" : "pass", `Loss run covers ${ls.years} of ${L.lossYears} years and was valued ${days} days ago.`, [valued, ...premiums]);
  } else if (waits(["loss_run_valued"]).length) add("G-07", ls.years < L.lossYears ? "missing" : "unmatched", `Loss run covers ${ls.years} of ${L.lossYears} years. Its date has to be checked against the document.`, [waits(["loss_run_valued"])[0].fact, ...premiums]);
  else add("G-07", "missing", "No dated loss run was supplied.");

  const nh3 = bestFact(facts, "ammonia_lb");
  if (num(nh3) !== undefined) add("G-08", num(nh3)! > L.ammoniaLb ? "refer" : "pass", `Ammonia charge is ${num(nh3)!.toLocaleString("en-US")} lb.`, [nh3]);
  const panels = bestFact(facts, "insulated_panels");
  if (panels?.norm) add("G-09", panels.norm === "yes" ? "refer" : "pass", panels.norm === "yes" ? "Combustible insulated panels are present." : "No combustible insulated panels.", [panels]);
  const cancelled = bestFact(facts, "prior_cancellation");
  if (cancelled?.norm) {
    const declared = cancelled.norm === "yes", ours = ourCancellation(facts, input.records ?? [], input.findings ?? []), looked = input.stages?.some((s) => s.name === "verification");
    const say = ours ? `our records show policy ${ours.ref}, for ${ours.title.split(",")[0]}, ${(/(?:cancelled|non-renewed)[^.]*/i.exec(ours.body)![0]).replace(/^./, (c) => c.toLowerCase())}` : "our records show no cancelled policy for this business or at its addresses";
    add("G-10", declared || ours ? "refer" : "pass", `The application declares ${declared ? "a cancellation or non-renewal" : "none"}${ours || looked ? `${!declared && ours ? ", but" : ", and"} ${say}` : ""}.`, [cancelled, ours?.ref]);
  }
  if (/wood|furniture/i.test(occupancy?.value ?? "")) {
    const dust = bestFact(facts, "dust_collection"), booth = bestFact(facts, "spray_booth");
    const ok = dust?.norm === "yes" && booth?.norm !== "no";
    add("G-11", ok ? "pass" : "refer", ok ? "Dust collection is in place and no unenclosed spraying is described." : "Dust collection or an enclosed spray booth is not confirmed.", [occupancy, dust, booth]);
  }
  // What a person settled is said as it was: the documents disagreed, and someone chose.
  const settled = conflictsIn(facts.filter((f) => !f.enteredBy)).flatMap((c) => { const by = facts.find((f) => f.enteredBy && f.key === c.key && f.location === c.location); return by ? [{ ...c, by }] : []; });
  const told = settled.map((c) => `The documents disagreed about ${FACTS[c.key].label.toLowerCase()}${c.location ? at(c.location) : ""}. ${c.by.enteredBy!.name} settled it as ${plainValue(c.by)}.`).join(" ");
  const gap = totalGap(facts);
  if (gap) add("G-12", "conflict", `The total insured value ${gap.fact.enteredBy ? "entered by hand" : `in ${gap.fact.doc}`} is ${money(gap.stated)}. The values add up to ${money(gap.sum)}, which is ${money(Math.abs(gap.stated - gap.sum))} ${gap.sum > gap.stated ? "more" : "less"}.`, [gap.fact, ...tiv.used]);
  if (conflicts.length) add("G-12", "conflict", `${conflicts.map((c) => `${FACTS[c.key].label}${c.location ? at(c.location) : ""}: ${c.facts.map((f) => `${f.doc} says ${plainValue(f)}`).join(", ")}.${answeredBy(c, input.replied) ? ` The reply says ${plainValue(c.facts.find((f) => input.replied!.includes(f.doc))!)}. A person still has to settle it.` : ""}`).join(" ")}${told ? ` ${told}` : ""}`, conflicts.flatMap((c) => c.facts));
  if (conflicts.length) return conflicts.every((c) => answeredBy(c, input.replied)) ? [...checks.slice(0, -1), { ...checks.at(-1)!, answered: true }] : checks;
  if (settled.length) add("G-12", "pass", `${told} They agree on every other fact that can be compared.`, settled.flatMap((c) => c.facts));
  else if (!gap) add("G-12", "pass", "The documents agree with each other on every fact that can be compared.");
  return checks;
}

/** Guide entries that take judgement to find, so an agent finds them. Each rules out a quote, and leaves a referral or a question to the broker. */
const FOUND_BY_AGENT = ["G-13", "G-14", "G-15"];
/**
 * What the agents may suggest. The guide settles this wherever it is clear, and the agent chooses only where it is not.
 * A decline in the guide is a decline. While anything is missing, or contradictory and not yet answered, the broker is asked first, even when another rule says refer. Asking the broker first needs something the guide calls missing, contradictory or in need of an answer.
 * A contradiction the broker has already answered is for a person to settle, so the broker is not asked again.
 * A value that was read but not matched to a document is for a person to check. The broker is not asked for it, and it rules out a quote until then.
 * This limits the agents. A person can still refer, ask or decline as they see fit.
 */
export function allowedActions(checks: Check[], findings: Finding[] = []): Action[] {
  const has = (r: Check["result"]) => checks.some((c) => c.result === r && !c.answered);
  if (has("decline")) return ["decline"];
  if (has("missing") || has("conflict")) return ["ask_broker"];
  const found = findings.some((f) => f.sources.some((x) => x === "G-13" || (f.severity !== "info" && FOUND_BY_AGENT.includes(x))));
  if (found) return ["refer", "ask_broker"];
  if (has("refer") || has("unmatched") || checks.some((c) => c.answered)) return ["refer"];
  return ["quote", "refer"];
}

/** The guide entries that our own records bring into play. The agent judges whether a record is the same business. What follows from that is not left to it. */
export function guideFor(cited: string[], records: RecordHit[], facts: Fact[], broker: string): string[] {
  const hits = records.filter((r) => cited.includes(r.ref));
  return [
    ...(hits.some((r) => r.kind === "submission" && /\. Open\b/.test(r.body) && !r.title.toLowerCase().includes(broker.toLowerCase())) ? ["G-13"] : []),
    ...(hits.some((r) => r.kind === "policy" && /cancelled|non-renewed/i.test(r.body)) && bestFact(facts, "prior_cancellation")?.norm === "no" ? ["G-14"] : []),
  ];
}

export const guidelineHit = (id: string): RecordHit | undefined => {
  const g = GUIDELINES.find((x) => x.id === id);
  return g && { ref: g.id, kind: "guideline", title: g.title, body: g.text };
};
