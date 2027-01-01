/** Triage Agent: recommends one next step and drafts the broker email. A person decides. */
import { z } from "zod";
import { ACTION_LABEL, FACTS, type Check, type Fact, type Finding, type Loss, type Recommendation, type RecordHit, type RiskFactor } from "../domain";
import { allowedActions, conflictsIn } from "../guidelines";
import { completeQuestions, reviewQuestions } from "./letter";
import { runAgent } from "../gemini";
import { fitted } from "./sources";
import { COMMON, describe, describeFindings, idsOf, keepKnown, stageInfo, type FileState } from "./shared";

export const TRIAGE_PROMPT = `${COMMON}

You are the Triage Agent. Weigh the facts, the rule results, the findings and the risk factors, and recommend one next step to the underwriter.
- quote: inside the appetite guide with nothing open.
- ask_broker: the rules call something MISSING or CONFLICT, and the broker has not answered it yet. This comes before a referral.
- refer: needs someone with higher authority, or the guide says refer.
- decline: outside the appetite guide.
You are told which actions the appetite guide leaves open. Choose one of those, and say in the headline which rule or fact decides it.
UNMATCHED means the value was read, but code could not find it in the document yet. One of our own people checks it. Never ask the broker for it.
If the broker has already answered a contradiction, a person settles it. Do not ask again.
If evidence could change a decline, such as a survey, say so in a counterpoint.

Output
- headline: one sentence, at most 15 words, that says what to do and the main reason.
- summary: two or three sentences on the business and the risk.
- reasons: the 2 to 5 facts that drive the recommendation. counterpoints: up to 3 honest points that argue the other way. Each needs sources, using only ids you were given.
- questions: only what the rules call MISSING or CONFLICT, or what a guide entry cited in a finding tells us to ask. Nothing that would only be good to know. Return an empty list when nothing is open. Write each as one full question that makes sense on its own. For a contradiction, say what each document says, and ask which is right. When you choose ask_broker, cover everything the rules call MISSING or CONFLICT, so that the broker is written to only once. Ask for context, and never accuse: not "why did the application say no", but "could you tell us about". Do not reveal our own records, another broker's involvement or our suspicions. Code sets these out as a letter. blocks_decision is true only if the answer could change quote, refer or decline. Do not ask for what is already in the file.
- conditions: terms the underwriter may want to attach if they quote. Leave empty if none.`;

const reason = z.object({ text: z.string(), sources: z.array(z.string()) });
export const TriageOutput = z.object({
  action: z.enum(["quote", "refer", "decline", "ask_broker"]), headline: z.string(), summary: z.string(),
  reasons: z.array(reason), counterpoints: z.array(reason),
  questions: z.array(z.object({ question: z.string(), why: z.string(), blocks_decision: z.boolean() })),
  conditions: z.array(z.string()),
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
    review: (d) => !allowed.includes(d.action) ? `The appetite guide does not leave "${d.action}" open here. Choose from: ${allowed.join(", ")}. Rewrite every part to fit that choice.` : d.action === "ask_broker" ? reviewQuestions(d.questions, state, findings) : null });
  const known = new Set([...idsOf(state), ...findings.map((f) => f.id), ...risk.factors.map((f) => f.id), ...records.map((x) => x.ref)]);
  const check = (x: z.infer<typeof reason>) => { const { sources } = fitted({ sources: keepKnown(x.sources, known) }, x.text, state); return { text: x.text, sources, ...(sources.length ? {} : { unsupported: true }) }; };
  const recommendation = holdToRules({ ...r.data, broker_email: { subject: "", body: "" }, reasons: r.data.reasons.map(check), counterpoints: r.data.counterpoints.map(check) }, state.checks, findings, state.facts, state);
  return { recommendation, stage: stageInfo("triage", TRIAGE_PROMPT, r, t0) };
}

/**
 * The agent cannot talk its way past the guide. If it still picks a step the guide does not leave open, code takes the first one that is,
 * and writes the reasons from the checks, so that the reasons on the record fit the step.
 */
export function holdToRules(rec: Recommendation, checks: Check[], findings: Finding[] = [], facts: Fact[] = [], more: { losses?: Loss[]; replied?: string[] } = {}): Recommendation {
  const allowed = allowedActions(checks, findings), asked = (x: Recommendation): Recommendation => ({ ...x, questions: completeQuestions(x.questions, { ...more, facts, checks }, findings, x.action === "ask_broker") });
  if (allowed.includes(rec.action)) return asked(rec);
  const to = allowed[0], result = { decline: ["decline"], ask_broker: ["missing", "conflict"], refer: ["refer", "unmatched"], quote: [] as string[] }[to], hit = checks.filter((c) => result.includes(c.result)), bad = to === "refer" && !hit.length ? checks.filter((c) => c.answered) : hit, found = to === "refer" && !bad.length ? findings.filter((f) => f.severity !== "info") : [];
  const names = [...new Set([...bad.map((c) => (c.result === "unmatched" ? "values to check against the documents" : c.title.toLowerCase())), ...found.map((f) => f.title.toLowerCase())])], why = names.join(", ") || "no open points";
  const reasons = [...bad.map((c) => ({ text: c.detail, sources: [c.id] })), ...found.map((f) => ({ text: `${f.title}. ${f.detail}`, sources: [f.id] }))].slice(0, 5);
  return asked({ ...rec, action: to, headline: `${ACTION_LABEL[to]}. The appetite guide settles this: ${why}.`, reasons: reasons.length ? reasons : rec.reasons, questions: to === "ask_broker" ? rec.questions : [], broker_email: { subject: "", body: "" }, adjusted: { from: rec.action, why } });
}
