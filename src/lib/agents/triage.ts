/** Triage Agent: recommends one next step and drafts the broker email. A person decides. */
import { z } from "zod";
import { ACTION_LABEL, FACTS, type Check, type Fact, type Finding, type Recommendation, type RecordHit, type RiskFactor } from "../domain";
import { allowedActions, conflictsIn, missingFacts } from "../guidelines";
import { cap } from "../format";
import { placeName } from "../schedule";
import { runAgent } from "../gemini";
import { COMMON, describe, describeFindings, idsOf, keepKnown, stageInfo, type FileState } from "./shared";

export const TRIAGE_PROMPT = `${COMMON}

You are the Triage Agent. Weigh the facts, the rule results, the findings and the risk factors, and recommend one next step to the underwriter.
- quote: inside the appetite guide with nothing open.
- ask_broker: information is missing or contradictory, and the answer could change the decision.
- refer: needs someone with higher authority, or the guide says refer.
- decline: outside the appetite guide.
You are told which actions the appetite guide leaves open. Choose one of those, and say in the headline which rule or fact decides it.
If something useful to know does not decide the next step, put it in questions with blocks_decision false. It is not a reason to ask the broker first.
If evidence could change a decline, such as a survey, say so in a counterpoint.

Output
- headline: one sentence, at most 15 words, that says what to do and the main reason.
- summary: two or three sentences on the business and the risk.
- reasons: the 2 to 5 facts that drive the recommendation. counterpoints: up to 3 honest points that argue the other way. Each needs sources, using only ids you were given.
- questions: what to ask the broker. blocks_decision is true only if the answer could change quote, refer or decline. Do not ask for what is already in the file.
- conditions: terms the underwriter may want to attach if they quote. Leave empty if none.
- broker_email: a short, courteous email to the named broker contact that asks the questions as a numbered list. Do not give terms, a price or a decision. Do not reveal internal records, another broker's involvement or our suspicions. Sign off as "Tarnfield Underwriting". If there are no questions, return an empty subject and body.`;

const reason = z.object({ text: z.string(), sources: z.array(z.string()) });
export const TriageOutput = z.object({
  action: z.enum(["quote", "refer", "decline", "ask_broker"]), headline: z.string(), summary: z.string(),
  reasons: z.array(reason), counterpoints: z.array(reason),
  questions: z.array(z.object({ question: z.string(), why: z.string(), blocks_decision: z.boolean() })),
  conditions: z.array(z.string()), broker_email: z.object({ subject: z.string(), body: z.string() }),
});

export async function triageAgent(state: FileState, findings: Finding[], risk: { summary: string; factors: RiskFactor[] }, records: RecordHit[], who: { broker: string; contact: string; subject: string }) {
  const t0 = Date.now();
  const conflicts = conflictsIn(state.facts).map((c) => FACTS[c.key].label).join(", ") || "none";
  const allowed = allowedActions(state.checks, findings);
  const user = `Broker: ${who.broker}. Contact: ${who.contact}. Email subject: ${who.subject}

${describe(state)}
${describeFindings(findings)}
<risk_factors>
${risk.summary}
${risk.factors.map((f) => `${f.id} ${f.effect} risk, ${f.weight}: ${f.title}. ${f.detail} [${f.sources.join(", ")}]`).join("\n")}
</risk_factors>
<records>
${records.map((r) => `${r.ref} ${r.title}. ${r.body}`).join("\n") || "none"}
</records>
Facts in conflict: ${conflicts}
Actions the rules still allow: ${allowed.join(", ")}

Write the recommendation.`;
  const r = await runAgent({ system: TRIAGE_PROMPT, user, output: TriageOutput,
    review: (d) => allowed.includes(d.action) ? null : `The appetite guide does not leave "${d.action}" open here. Choose from: ${allowed.join(", ")}. Rewrite every part to fit that choice.` });
  const known = new Set([...idsOf(state), ...findings.map((f) => f.id), ...risk.factors.map((f) => f.id), ...records.map((x) => x.ref)]);
  const check = (x: z.infer<typeof reason>) => { const sources = keepKnown(x.sources, known); return { text: x.text, sources, ...(sources.length ? {} : { unsupported: true }) }; };
  const recommendation = holdToRules({ ...r.data, reasons: r.data.reasons.map(check), counterpoints: r.data.counterpoints.map(check) }, state.checks, findings, state.facts);
  recommendation.broker_email = asLetter(recommendation.broker_email, who.contact, state.facts);
  return { recommendation, stage: stageInfo("triage", TRIAGE_PROMPT, r, t0) };
}

/**
 * The agent cannot talk its way past the guide. If it still picks a step the guide does not leave open, code takes the first one that is,
 * and writes the reasons from the checks, so that the reasons on the record fit the step.
 */
export function holdToRules(rec: Recommendation, checks: Check[], findings: Finding[] = [], facts: Fact[] = []): Recommendation {
  const allowed = allowedActions(checks, findings);
  if (allowed.includes(rec.action)) return rec;
  const to = allowed[0], result = { decline: ["decline"], ask_broker: ["missing", "conflict"], refer: ["refer"], quote: [] as string[] }[to], bad = checks.filter((c) => result.includes(c.result)), found = to === "refer" && !bad.length ? findings.filter((f) => f.severity !== "info") : [];
  const names = [...new Set([...bad.map((c) => c.title.toLowerCase()), ...found.map((f) => f.title.toLowerCase())])], why = names.join(", ") || "no open points";
  const reasons = [...bad.map((c) => ({ text: c.detail, sources: [c.id] })), ...found.map((f) => ({ text: `${f.title}. ${f.detail}`, sources: [f.id] }))].slice(0, 5);
  const at = (l: number) => (l ? ` at ${placeName(facts, l)}` : ""), asks = to !== "ask_broker" ? [] : rec.questions.length ? rec.questions : [...missingFacts(facts).map((m) => `${FACTS[m.key].label}${at(m.location)}`), ...conflictsIn(facts).map((c) => `${FACTS[c.key].label}${at(c.location)}, where the documents differ`), ...checks.filter((c) => c.id === "G-07" && c.result === "missing").map(() => "A loss run that covers five years and is dated within the last 90 days")].map((question) => ({ question, why: "It is needed before a quote.", blocks_decision: true }));
  const email = to !== "ask_broker" ? { subject: "", body: "" } : rec.broker_email.body.trim() ? rec.broker_email : { subject: "A few details we need", body: `Hello,\n\nThank you for this submission. Could you send us the following?\n\n${asks.map((x, i) => `${i + 1}. ${x.question}`).join("\n")}\n\nTarnfield Underwriting` };
  return { ...rec, action: to, headline: `${ACTION_LABEL[to]}. The appetite guide settles this: ${why}.`, reasons: reasons.length ? reasons : rec.reasons, questions: asks, broker_email: email, adjusted: { from: rec.action, why } };
}

/** Models often return the letter as one block. Code sets it out as a letter: a greeting, the questions one under another, and a sign-off. The words stay the agent's. */
export function asLetter(mail: Recommendation["broker_email"], contact: string, facts: Fact[]): Recommendation["broker_email"] {
  let t = mail.body.replace(/\r/g, "").trim();
  if (!t) return mail;
  t = t.replace(/\blocation (\d+)\b/gi, (_, n) => placeName(facts, Number(n)));
  // Each number starts its own line, as long as the numbers really count up from 1.
  const last = [...t.matchAll(/(?:^|\s)(\d{1,2})[.)]\s+(?=\S)/g)].reduce((n, m) => (Number(m[1]) === n + 1 ? n + 1 : n), 0);
  if (last > 1) {
    for (let n = 1, from = 0; n <= last; n++) { const m = new RegExp(`(^|\\s+)${n}[.)]\\s+(?=\\S)`).exec(t.slice(from))!, put = `${n === 1 ? "\n\n" : "\n"}${n}. `; t = t.slice(0, from + m.index) + put + t.slice(from + m.index + m[0].length); from += m.index + put.length; }
    // What follows the last question is a closing line, not part of it.
    const at = t.lastIndexOf(`\n${last}. `) + 1, [, item, rest] = /^([^\n]*?[.?])\s+((?:Thank|We look|Regards|Best|Kind|Sincerely|Many thanks|Please let|Tarnfield)[\s\S]*)$/.exec(t.slice(at)) ?? [];
    if (item) t = `${t.slice(0, at)}${item}\n\n${rest}`;
  }
  const first = contact.split(" ")[0], hello = /^((?:hi|hello|dear|good (?:morning|afternoon))\b[^,\n]{0,40}),\s*/i.exec(t);
  t = hello ? `${hello[1]},\n\n${cap(t.slice(hello[0].length))}` : `Hi ${first},\n\n${cap(t)}`;
  t = t.replace(/\s*((?:(?:Best|Kind|Warm) regards|Regards|Sincerely|Thank you|Many thanks),)?\s*(Tarnfield(?: Commercial Insurance)?(?: Underwriting(?: Team)?)?)\.?\s*$/i, (_, bye, who) => `\n\n${bye ? `${bye}\n` : ""}${who}`);
  if (!/Tarnfield[^\n]*$/i.test(t)) t += "\n\nTarnfield Underwriting";
  return { ...mail, body: t.replace(/\n{3,}/g, "\n\n").trim() };
}
