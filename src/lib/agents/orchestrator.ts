/**
 * Runs the first four agents in order and saves after each one, so a failure never loses finished work.
 *   intake -> rules (code) -> verification -> risk -> triage
 * The fifth agent, intelligence, answers questions and is not part of this line.
 */
import { randomUUID } from "node:crypto";
import { q, tx } from "../db";
import { EMPTY_RESULT, isClosed, type AgentName, type RunResult, type StageInfo } from "../domain";
import { GUIDELINE_VERSION, applyGuidelines, bestFact } from "../guidelines";
import { QuotaError } from "../limits";
import { SYSTEM, append, type Actor } from "../record";
import { UserError, getDocs, unreadable, getSubmission, type Run } from "../submissions";
import { INTAKE_PROMPT, intakeAgent } from "./intake";
import { RISK_PROMPT, riskAgent } from "./risk";
import { promptHash } from "./shared";
import { TRIAGE_PROMPT, triageAgent } from "./triage";
import { VERIFICATION_PROMPT, verificationAgent } from "./verification";

const PROMPT: Partial<Record<AgentName, string>> = { intake: INTAKE_PROMPT, verification: VERIFICATION_PROMPT, risk: RISK_PROMPT, triage: TRIAGE_PROMPT };
const agent = (n: AgentName): Actor => ({ name: `${n[0].toUpperCase()}${n.slice(1)} Agent`, role: "agent" });

/** reread = false keeps the details already read, including a person's corrections, and only thinks again. */
export async function runPipeline(submissionId: string, by: Actor, reread: boolean): Promise<void> {
  const run = await tx(async (t) => {
    const [s] = await t<{ status: any }>("select status from submissions where id = $1 for update", [submissionId]);
    if (!s) throw new UserError("This submission no longer exists.");
    if (isClosed(s.status)) throw new UserError("This submission has been decided. It can no longer be changed.");
    const [last] = await t<Run & { live: boolean }>("select *, started_at > now() - interval '6 minutes' as live from runs where submission_id = $1 order by version desc limit 1", [submissionId]);
    if (last?.status === "running" && last.live) throw new UserError("The agents are already reading this file.");
    if (last?.status === "running") await t("update runs set status = 'failed', error = 'Reading stopped before it finished.', finished_at = now() where id = $1", [last.id]);
    const id = randomUUID(), version = (last?.version ?? 0) + 1;
    const fromDocs = reread || !last?.result.facts.length;
    const entered = (last?.result.facts ?? []).filter((f) => f.enteredBy);
    const start: RunResult = fromDocs ? { ...EMPTY_RESULT, facts: entered } : { ...EMPTY_RESULT, facts: last!.result.facts, losses: last!.result.losses, premiums: last!.result.premiums, notes: last!.result.notes, stages: last!.result.stages.filter((x) => x.name === "intake") };
    await t("insert into runs (id, submission_id, version, status, stage, result) values ($1,$2,$3,'running',$4,$5)", [id, submissionId, version, fromDocs ? "intake" : "verification", JSON.stringify(start)]);
    await append(t, submissionId, by, "read_started", version === 1 ? "The agents began their first read" : `The agents began read ${version}`, { version, reread: fromDocs });
    return { id, version, result: start, fromDocs, entered };
  });

  let result = run.result, stage: AgentName = run.fromDocs ? "intake" : "verification";
  const save = async (info: StageInfo, next: AgentName | null, patch: Partial<RunResult>, summary: string) => {
    result = { ...result, ...patch, stages: [...result.stages, info] };
    await tx(async (t) => {
      const mine = await t("update runs set result = $2, stage = $3 where id = $1 and status = 'running' returning id", [run.id, JSON.stringify(result), next]);
      if (!mine.length) throw new Error("This read was replaced by a newer one.");
      await t("insert into prompts (hash, stage, body) values ($1,$2,$3) on conflict do nothing", [info.promptHash, info.name, PROMPT[info.name]]);
      await append(t, submissionId, agent(info.name), "agent_finished", summary, { version: run.version, run: info, output: patch });
    });
    if (next) stage = next;
  };

  try {
    const s = (await getSubmission(submissionId))!, docs = await getDocs(submissionId);
    if (run.fromDocs) {
      const { stage: info, ...read } = await intakeAgent(docs);
      const facts = [...read.facts, ...run.entered];
      const bad = read.facts.filter((f) => !f.verified).length;
      await save(info, "verification", { ...read, facts }, `Read ${docs.length} documents and found ${read.facts.length} details${bad ? `. ${bad} could not be matched to the documents` : ""}`);
    }
    result = { ...result, unreadable: unreadable(docs) };
    const checks = applyGuidelines({ ...result, today: new Date() });
    result = { ...result, checks, guidelineVersion: GUIDELINE_VERSION };
    const failed = checks.filter((c) => c.result !== "pass");
    await tx(async (t) => {
      await t("update runs set result = $2 where id = $1", [run.id, JSON.stringify(result)]);
      await append(t, submissionId, SYSTEM, "rules_applied", `Applied appetite guide ${GUIDELINE_VERSION}. ${failed.length ? `${failed.length} of ${checks.length} checks need attention` : `All ${checks.length} checks passed`}`, { version: run.version, checks });
    });

    const v = await verificationAgent(result, s.broker, docs, async (tool, input, found) => tx(async (t) => append(t, submissionId, agent("verification"), "looked_up", LOOKUP[tool]?.(input as any) ?? tool, { version: run.version, tool, input, found })));
    await save(v.stage, "risk", { findings: v.findings, records: v.records }, v.findings.length ? `Checked our records and raised ${v.findings.length} ${v.findings.length === 1 ? "point" : "points"}` : "Checked our records and found nothing of concern");
    const k = await riskAgent(result, v.findings, v.records);
    await save(k.stage, "triage", { risk: { summary: k.summary, factors: k.factors } }, `Named ${k.factors.length} risk factors`);
    const d = await triageAgent(result, v.findings, k, v.records, s);
    await save(d.stage, null, { recommendation: d.recommendation }, `Recommended: ${d.recommendation.headline}`);

    const name = bestFact(result.facts, "insured_name"), start = bestFact(result.facts, "effective_date");
    await tx(async (t) => {
      await t("update runs set status = 'done', finished_at = now() where id = $1 and status = 'running'", [run.id]);
      await t("update submissions set status = case when status = 'new' then 'review' else status end, effective_date = coalesce($2, effective_date), insured = case when insured = '' then $3 else insured end where id = $1", [submissionId, start?.norm || null, name?.value ?? "Name not found"]);
    });
  } catch (e) {
    console.error(`Read of ${submissionId} failed at ${stage}:`, e);
    const said = e instanceof QuotaError ? e.message : "Gemini did not return a usable answer. Your documents are safe. Try again.";
    await tx(async (t) => {
      const mine = await t("update runs set status = 'failed', error = $2, finished_at = now() where id = $1 and status = 'running' returning id", [run.id, said]);
      if (mine.length) await append(t, submissionId, SYSTEM, "read_failed", "The read did not finish", { version: run.version, stage, error: String((e as Error)?.message ?? e).slice(0, 500) });
    });
    throw new UserError(said);
  }
}

const LOOKUP: Record<string, (i: any) => string> = {
  search_policy_system: (i) => `Searched the policy system for ${i.name}`,
  get_broker: (i) => `Looked up the broker ${i.name}`,
  lookup_hazard: (i) => `Looked up hazard data for ${i.address}`,
  search_appetite_guide: (i) => `Searched the appetite guide for "${i.topic}"`,
};
export const pending = () => q<{ id: string }>("select id from submissions s where status = 'new' and not exists (select 1 from runs where submission_id = s.id) order by received_at");
