/**
 * The letter that asks the broker for what is missing. Triage writes the questions. Code makes sure none is left out,
 * drops what the appetite guide does not need, takes out anything that accuses or gives away our own records, and sets the letter out the same way each time.
 */
import { type Check, type Fact, type FactKey, type Finding, type Loss, type Question, type Recommendation } from "../domain";
import { cap, list } from "../format";
import { answeredBy, conflictsIn, locationsOf, missingFacts, plainValue, totalGap } from "../guidelines";
import { placeName } from "../schedule";

const ASKS: Record<FactKey, [RegExp, string]> = {
  insured_name: [/\bname\b|entity/, "the legal name"], business_description: [/operation|business do|describe|activit/, "a short description of what the business does"], occupancy: [/occup|operation|used? (for|of)|activit/, "what the buildings are used for"], effective_date: [/start|effective|inception/, "the date cover should start"], coverage_requested: [/cover(age)? .*(want|need|request)|which cover|lines/, "the cover wanted"],
  prior_cancellation: [/cancel|non-?renew|not renewed/, "whether any policy was cancelled or not renewed in the last five years"], competing_insurers: [/other insurer|market/, "whether other insurers are looking at this"], ammonia_lb: [/ammonia/, "the amount of ammonia on site"], insulated_panels: [/panel/, "whether there are combustible insulated panels"], dust_collection: [/dust/, "the dust collection"], spray_booth: [/spray|booth/, "the spray booth"], loss_run_valued: [/loss (run|histor)|claims? (histor|record)/, "a loss run that covers the last five years and is dated within the last 90 days"],
  address: [/address/, "the address"], construction: [/construct(ion|ed) (type|class)|type of construct|construction\b(?! (date|year))|built of/, "the construction type"], year_built: [/year (it was )?built|built|year of construction|construction (date|year)|age of/, "the year built"], area_sqft: [/area|square|sq ?ft|size/, "the floor area"], roof_year: [/roof/, "the year of the roof"], sprinklers: [/sprinkler/, "the sprinkler protection"], flood_zone: [/flood/, "the flood zone"],
  stated_total: [/total/, "the total insured value"], building_value: [/value|insured amount/, "the building value"], contents_value: [/value|contents|insured amount/, "the contents value"], bi_value: [/income|interruption|value/, "the business income value"],
};
type State = { facts: Fact[]; checks: Check[]; losses?: Loss[]; replied?: string[] };
/** part and where let several gaps in one building be asked for in a single question. */
type Need = { met: (q: string) => boolean; /** Set for a contradiction: true when the question gives every answer the documents give, and says which document gives it. */ both?: (q: string) => boolean; question: string; why: string; /** The guide allows the question, but does not call for it every time. */ optional?: boolean; part?: string; where?: string };

const LEVEL: Record<string, RegExp> = { full: /\bfull/, partial: /\bpart/, none: /\bno(ne|t)?\b|without|unsprinklered/ }, bare = (x: string) => x.toLowerCase().replace(/[$,]/g, "");
/** One of two answers, short enough to stand in a sentence. A sprinkler level is one word, however the document puts it. */
const answer = (f: Fact) => (LEVEL[f.norm] ? f.norm : plainValue(f).replace(/[.\s]+$/, "")), gives = (q: string, f: Fact) => LEVEL[f.norm]?.test(q) ?? (bare(q).includes(bare(answer(f))) || (!!f.norm && bare(q).includes(bare(f.norm))));
/** Everything the guide calls missing or contradictory, with the question that would settle it. */
export function needed({ facts, checks, losses = [], replied }: State, findings: Finding[] = []): Need[] {
  const several = locationsOf(facts).length > 1, address = (l: number) => facts.find((f) => f.key === "address" && f.location === l)?.value ?? "", out: Need[] = [];
  const names = (l: number) => [placeName(facts, l), ...address(l).split(",").slice(0, 2)].map((x) => x.trim().toLowerCase()).filter((x) => x.length > 2);
  const about = (q: string, k: FactKey, l: number) => ASKS[k][0].test(q) && (!l || !several || names(l).some((n) => q.includes(n)) || new RegExp(`location ${l}\\b`).test(q) || /\b(each|every|all|both)\b/.test(q));
  const at = (l: number) => (l && several ? ` for ${address(l).split(",").slice(0, 2).join(",").trim() || placeName(facts, l)}` : "");
  // Only what nobody found. A value that was read and not matched to a line is for us to check, since the broker has already sent it.
  const missing = missingFacts(facts).filter((m) => m.key !== "loss_run_valued");
  for (const l of [...new Set(missing.map((m) => m.location))]) for (const m of missing.filter((x) => x.location === l)) out.push({ met: (q) => about(q, m.key, l), question: `Could you tell us ${ASKS[m.key][1]}${at(l)}?`, why: "It is needed before a quote.", part: ASKS[m.key][1], where: at(l) });
  // What the broker has answered is for a person to settle, not for another email.
  for (const c of conflictsIn(facts)) if (!answeredBy(c, replied)) out.push({ met: (q) => about(q, c.key, c.location), question: `The documents differ on ${ASKS[c.key][1]}${at(c.location)}. ${list([...new Map(c.facts.map((f) => [f.doc, `${f.doc} says ${answer(f)}`])).values()])}. Which is right?`, why: "The documents disagree.", both: (q) => c.facts.every((f) => gives(q, f)) && names2(q, c.facts) });
  const gap = totalGap(facts);
  if (gap) { const a = `$${gap.stated.toLocaleString("en-US")}`, b = `$${gap.sum.toLocaleString("en-US")}`; out.push({ met: (q) => /total|add up|sum\b/.test(q), both: (q) => bare(q).includes(bare(a)) && bare(q).includes(bare(b)), question: `${gap.fact.enteredBy ? "We have" : `${gap.fact.doc} gives`} a total insured value of ${a}, but the values for the buildings add up to ${b}. Which values are right?`, why: "The insured value does not add up." }); }
  if (checks.some((c) => c.id === "G-07" && c.result === "missing")) out.push({ met: (q) => ASKS.loss_run_valued[0].test(q) || /\bloss(es)?\b.*(year|run)|years of .*(loss|claim)/.test(q), question: "Could you send a loss run that covers the last five years and is dated within the last 90 days?", why: "The claims history is too short or too old." });
  const unread = checks.flatMap((c) => (c.id === "G-01" ? (/^Could not be read: (.+)\.$/.exec(c.detail)?.[1].split(", ") ?? []) : []));
  for (const u of unread) out.push({ met: (q) => q.includes(u.toLowerCase()) || /could not (be )?(read|open)|new copy|resend|readable/.test(q), question: `We could not open ${u}. Could you send it again?`, why: "It has to be read before a quote." });
  if (rests(findings, "G-14")) out.push({ met: (q) => ASKS.prior_cancellation[0].test(q), question: HISTORY, why: "Our own records say something else." });
  if (rests(findings, "G-13")) out.push({ met: (q) => /broker of record|represent|appoint/.test(q), question: REPRESENT, why: "It has to be clear who represents the client." });
  if (checks.some((c) => c.id === "G-05" && c.result === "missing")) out.push({ met: (q) => /address|flood/.test(q), question: "Could you confirm the full address of each building?", why: "The flood zone is looked up from the address." });
  // The guide says to ask what was done about a run of similar liability claims, and about nothing else in the claims.
  const pattern = rests(findings, "G-15"), liability = losses.filter((l) => /liab|\bGL\b/i.test(l.line_of_business)).length >= 3;
  if (pattern || liability) out.push({ met: (q) => /\b(claims?|falls?|fell|slip\w*|trip\w*|injur\w*|loss(es)?)\b/.test(q) && !ASKS.loss_run_valued[0].test(q), question: "Could you tell us what has been done to prevent more liability claims like the ones in the loss run?", why: "Three or more similar claims suggest a problem at the premises.", ...(pattern ? {} : { optional: true }) });
  return out;
}
/** A broker can only look into a contradiction when each side is tied to its document, by code or by name. */
const names2 = (q: string, facts: Fact[]) => facts.every((f) => new RegExp(`\\b${f.doc}\\b`, "i").test(q)) || new Set(q.match(/\b(application|schedule|list|statement|letter|note|e-?mail|report|survey|reply|history|supplement|form|request)\b/g) ?? []).size >= Math.min(2, new Set(facts.map((f) => f.doc)).size);
const rests = (findings: Finding[], rule: string) => findings.some((f) => f.sources.includes(rule) && (rule === "G-13" || f.severity !== "info"));
const HISTORY = "Could you tell us about any policy that was cancelled or not renewed in the last five years, including under a former name, and what led to it?", REPRESENT = "Could you confirm that you represent this client, and send us the broker of record letter?";

/** A question that sounds like an accusation, or that tells the broker what our own records or another broker told us. */
export const tooPointed = (q: string, findings: Finding[] = []) =>
  /\bwhy (did|does|was|were|is|has|have|had)\b[^?]*\b(application|state|stated|say|said|declare|disclose|mention|omit|list|include|claim)|undisclosed|not disclosed|fail(ed)? to (disclose|mention|declare|tell|state|include)|omitted|misrepresent|mislead|misled|conceal|(another|other|different) (broker|agency)\b|our (own )?(internal )?(records|system|files)|\bP-\d{3,}|\bS-\d{3,}/i.test(q)
  || (rests(findings, "G-14") && ASKS.prior_cancellation[0].test(q.toLowerCase()) && /non-?payment|unpaid|\b20\d\d\b|\b(the|this) ([\w-]+ ){0,3}(cancellation|cancelled|non-?renewal)/i.test(q));

/** What is wrong with the questions, in words the agent can act on. It gets one chance. */
export function reviewQuestions(questions: Question[], state: State, findings: Finding[]): string | null {
  const said = questions.map((q) => q.question.toLowerCase()), open = needed(state, findings).filter((n) => !n.optional && !said.some((q) => n.met(q))), sharp = questions.filter((q) => tooPointed(q.question, findings));
  return [
    open.length && `Nothing asks about: ${open.map((n) => n.question).join(" ")} Add these, in your own words, so that the broker is only written to once.`,
    sharp.length && `These sound like an accusation or give away our own records or another broker: ${sharp.map((q) => q.question).join(" ")} Ask for context in a neutral way, without saying what we know.`,
  ].filter(Boolean).join(" ") || null;
}
/** The same two rules, held to by code if the agent still did not. Gaps in one building are asked for together, and a question the guide does not need is left out. */
export function completeQuestions(questions: Question[], state: State, findings: Finding[], add = true): Question[] {
  const need = needed(state, findings), out = questions.flatMap((q) => {
    // A broker can only settle a contradiction when they are told both answers.
    const half = need.find((n) => n.both && n.met(q.question.toLowerCase()) && !n.both(q.question.toLowerCase()));
    if (half) return [{ ...q, question: half.question, why: half.why, blocks_decision: true }];
    const t = q.question.toLowerCase();
    if (!tooPointed(q.question, findings)) return need.some((n) => n.met(t)) ? [q] : [];
    const swap = ASKS.prior_cancellation[0].test(t) ? HISTORY : /broker|represent|agency/.test(t) ? REPRESENT : need.find((n) => n.met(t))?.question;
    return swap ? [{ ...q, question: swap }] : [];
  }).filter((q, i, all) => all.findIndex((x) => x.question === q.question) === i);
  const open = add ? need.filter((n) => !n.optional && !out.some((q) => n.met(q.question.toLowerCase()))) : [], seen = new Set<string>();
  for (const n of open) {
    if (n.part === undefined) { out.push({ question: n.question, why: n.why, blocks_decision: true }); continue; }
    if (seen.has(n.where!)) continue;
    seen.add(n.where!); out.push({ question: `Could you tell us ${list(open.filter((x) => x.where === n.where && x.part).map((x) => x.part!))}${n.where}?`, why: n.why, blocks_decision: true });
  }
  return out;
}

/** The letter. The questions are the agent's, and everything around them is ours. */
export function letter(rec: Recommendation, insured: string, contact: string): Recommendation["broker_email"] {
  const first = contact.split(" ")[0], ask = [...rec.questions].sort((a, b) => Number(b.blocks_decision) - Number(a.blocks_decision)).map((q) => cap(q.question.trim().replaceAll(`${first}’s `, "your "))), one = ask.length === 1;
  if (rec.action === "decline" || !ask.length) return { subject: "", body: "" };
  const lead = `${rec.action === "ask_broker" ? "Before we can take it further, could" : "Could"} you help with ${one ? "this" : "the following"}?`;
  return {
    subject: `${insured.trim() || "Your submission"}: ${one ? "one question" : `${ask.length} questions`}`,
    body: [`Hi ${first},`, `Thank you for sending us ${insured.trim() || "this submission"}. ${lead}`, one ? ask[0] : ask.map((q, i) => `${i + 1}. ${q}`).join("\n"), one ? "You can reply to this email." : "You can reply to this email with all the answers together.", "Thank you,\nTarnfield Underwriting"].join("\n\n"),
  };
}
