/** Risk Agent: names what makes this business better or worse than its peers. Limits and arithmetic are already done by code. */
import { z } from "zod";
import type { Finding, RecordHit, RiskFactor } from "../domain";
import { GUIDELINES } from "../guidelines";
import { runAgent } from "../gemini";
import { fitted } from "./sources";
import { COMMON, describe, describeFindings, idsOf, keepKnown, stageInfo, type FileState } from "./shared";

export const RISK_PROMPT = `${COMMON}

You are the Risk Agent. Name the factors an experienced property and liability underwriter would weigh for this business.
- Consider occupancy and process hazards, construction and age, fire protection, natural hazards, claims pattern, values and business interruption, and how well the site is run.
- effect: raises or lowers the risk. weight: high, medium or low.
- appetite: the ids of appetite guide entries it relates to, or an empty list.
- sources: the ids of the facts, claims, notes, checks, findings or records it rests on. A factor without evidence in this file is not allowed. Do not give general industry commentary.
- Do not redo arithmetic or limits. The rule results are final.
- Give 3 to 7 factors, the heaviest first, and include what lowers the risk where the file supports it.
- summary: one or two sentences on the overall risk.`;

export const RiskOutput = z.object({
  summary: z.string(),
  factors: z.array(z.object({ title: z.string(), detail: z.string(), effect: z.enum(["raises", "lowers"]), weight: z.enum(["high", "medium", "low"]), appetite: z.array(z.string()), sources: z.array(z.string()) })),
});

export async function riskAgent(state: FileState, findings: Finding[], records: RecordHit[]) {
  const t0 = Date.now();
  const user = `<appetite_guide>\n${GUIDELINES.map((g) => `${g.id} ${g.title}. ${g.text}`).join("\n")}\n</appetite_guide>\n${describe(state)}\n${describeFindings(findings)}\n<records>\n${records.map((r) => `${r.ref} ${r.title}. ${r.body}`).join("\n") || "none"}\n</records>\n\nAssess the risk.`;
  const r = await runAgent({ system: RISK_PROMPT, user, output: RiskOutput });
  const known = new Set([...idsOf(state), ...findings.map((f) => f.id), ...records.map((x) => x.ref)]);
  const guide = new Set(GUIDELINES.map((g) => g.id));
  // A factor whose evidence does not exist is dropped, not shown.
  const factors: RiskFactor[] = r.data.factors.map((f) => ({ ...f, sources: fitted({ sources: keepKnown(f.sources, known) }, `${f.title}. ${f.detail}`, state).sources, appetite: keepKnown(f.appetite, guide) }))
    .filter((f) => f.sources.length > 0).slice(0, 7).map((f, i) => ({ id: `K${i + 1}`, ...f }));
  return { summary: r.data.summary, factors, stage: stageInfo("risk", RISK_PROMPT, r, t0) };
}
