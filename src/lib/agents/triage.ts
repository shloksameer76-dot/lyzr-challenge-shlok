/** Triage Agent: recommends one next step and drafts the broker email. A person decides. */
import { z } from "zod";
import { ACTION_LABEL, FACTS, type Check, type Finding, type Recommendation, type RecordHit, type RiskFactor } from "../domain";
import { allowedActions, conflictsIn } from "../guidelines";
import { runAgent } from "../gemini";
import { COMMON, describe, describeFindings, idsOf, keepKnown, stageInfo, type FileState } from "./shared";

export const TRIAGE_PROMPT = `${COMMON}

You are the Triage Agent. Weigh the facts, the rule results, the findings and the risk factors, and recommend one next step to the underwriter.
- quote: inside the appetite guide with nothing open.
- ask_broker: information is missing or contradictory, and the answer could change the decision.
- refer: needs someone with higher authority, or the guide says refer.
- decline: outside the appetite guide.
You are told which actions the rules still allow. Choose one of those.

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
Actions the rules still allow: ${allowedActions(state.checks).join(", ")}

Write the recommendation.`;
  const r = await runAgent({ system: TRIAGE_PROMPT, user, output: TriageOutput });
  const known = new Set([...idsOf(state), ...findings.map((f) => f.id), ...risk.factors.map((f) => f.id), ...records.map((x) => x.ref)]);
  const check = (x: z.infer<typeof reason>) => { const sources = keepKnown(x.sources, known); return { text: x.text, sources, ...(sources.length ? {} : { unsupported: true }) }; };
  const recommendation = holdToRules({ ...r.data, reasons: r.data.reasons.map(check), counterpoints: r.data.counterpoints.map(check) }, state.checks);
  return { recommendation, stage: stageInfo("triage", TRIAGE_PROMPT, r, t0) };
}

/** The agent cannot talk its way past a rule. If it picks an action the checks rule out, the next step becomes the most cautious allowed one. */
export function holdToRules(rec: Recommendation, checks: Check[]): Recommendation {
  const allowed = allowedActions(checks);
  if (allowed.includes(rec.action)) return rec;
  const to = allowed[0];
  const why = checks.filter((c) => c.result !== "pass").map((c) => `${c.id} ${c.title}`).join(", ");
  return { ...rec, action: to, headline: `${ACTION_LABEL[to]}. The appetite guide does not allow a ${rec.action} here.`, adjusted: { from: rec.action, why } };
}
