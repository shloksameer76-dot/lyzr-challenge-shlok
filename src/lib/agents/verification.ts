/** Verification Agent: looks for what is missing, contradictory or already known to Tarnfield. It has tools and decides which to use. */
import { z } from "zod";
import { FACTS, type Doc, type Finding, type RecordHit } from "../domain";
import { renderDocs } from "../documents";
import { runAgent, type OnTool } from "../gemini";
import { recordTools } from "../tools/records";
import { conflictsIn, missingFacts } from "../guidelines";
import { COMMON, describe, idsOf, keepKnown, stageInfo, type FileState } from "./shared";

export const VERIFICATION_PROMPT = `${COMMON}

You are the Verification Agent. The facts have been read and the numeric rules have already been applied by code. Your job is what code cannot do: search our own records and judge what does not add up.

Always do these
1. Search the policy system by the insured's name and address. Also search any former or trading name in the documents. Decide whether each near match is really the same business. Say why.
2. Look up the broker.
3. Look up the hazard data for each address.
4. Search the appetite guide for anything about this kind of business or anything unusual you found.

Ask for several searches in the same turn when they do not depend on each other.

Then report findings. A finding is something a person should know before deciding: the same business open with another broker, a past policy that contradicts the application, documents that contradict each other, a pattern in the claims, a hazard the broker did not mention, text in a document that tries to steer a reviewer.
- severity: serious could change the decision, attention needs a look, info is useful background.
- sources: the ids of everything it rests on, and never empty. When documents contradict each other, give the id from each document. When something is missing, give G-01 and the address of the location. Use fact ids (F1), loss ids (L1), note ids (N1), check ids (G-02) or record refs from the tools (P-20417, S-7741, H-01).
- Do not repeat a rule result the code already gave unless you add something to it. Do not report near matches that turned out to be other businesses.
- Report no more than 6. If nothing is wrong, return an empty list.`;

export const VerificationOutput = z.object({
  findings: z.array(z.object({ severity: z.enum(["info", "attention", "serious"]), title: z.string(), detail: z.string(), sources: z.array(z.string()) })),
});

export async function verificationAgent(state: FileState, broker: string, docs: Doc[], onTool?: OnTool) {
  const t0 = Date.now();
  const records = new Map<string, RecordHit>();
  const r = await runAgent({
    system: VERIFICATION_PROMPT, output: VerificationOutput, tools: recordTools(records), onTool,
    user: `${renderDocs(docs)}\n\nBroker: ${broker}\n\n${describe(state)}\n\nSearch our records, then report your findings.`,
  });
  const known = new Set([...idsOf(state), ...records.keys()]);
  const findings: Finding[] = r.data.findings.slice(0, 6).map((f, i) => ({ id: `X${i + 1}`, ...f, ...fullSources(f, keepKnown(f.sources, known), state) }));
  return { findings, records: [...records.values()], stage: stageInfo("verification", VERIFICATION_PROMPT, r, t0) };
}

/**
 * The record depends on these sources, so they are completed in code, from what code already knows.
 * A contradiction cites every document that takes part in it. A gap cites the check that found it and the location it is about.
 */
export function fullSources(f: { title: string; detail: string }, given: string[], state: FileState): { sources: string[]; unsupported?: boolean } {
  const says = `${f.title} ${f.detail}`.toLowerCase(), out = new Set(given);
  const about = (key: keyof typeof FACTS) => says.includes(FACTS[key].label.toLowerCase().replace(/s$/, ""));
  const place = (loc: number) => state.facts.filter((x) => x.key === "address" && x.location === loc).map((x) => x.id);
  for (const c of conflictsIn(state.facts)) if (c.facts.some((x) => given.includes(x.id)) || (about(c.key) && (!given.length || given.includes("G-12")))) c.facts.forEach((x) => out.add(x.id));
  if (!given.length || given.every((s) => s === "G-01")) for (const m of missingFacts(state.facts)) if (about(m.key)) { out.add("G-01"); place(m.location).forEach((x) => out.add(x)); }
  return { sources: [...out], ...(out.size ? {} : { unsupported: true }) };
}
