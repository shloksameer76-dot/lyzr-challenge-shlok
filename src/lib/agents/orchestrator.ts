/**
 * Runs the first four agents in order and saves after each one, so a failure never loses finished work.
 *   intake -> rules (code) -> verification -> risk -> triage
 * The fifth agent, intelligence, answers questions and is not part of this line.
 */
import { randomUUID } from "node:crypto";
import { q, tx } from "../db";
import { EMPTY_RESULT, isClosed, type AgentName, type RunResult, type StageInfo } from "../domain";
import { GUIDELINE_VERSION, applyGuidelines, bestFact } from "../guidelines";
import { plainResult } from "../words";
import { keepEarlier } from "./keep";
import { letter } from "./letter";
import { NoKeyError, explain, sampleMode, waits } from "../gemini";
import { SYSTEM, append, type Actor } from "../record";
import { findSaved } from "../saved-runs";
import { UserError, getDocs, getRun, unreadable, getSubmission, type Run } from "../submissions";
import { INTAKE_PROMPT, intakeAgent } from "./intake";
import { RISK_PROMPT, riskAgent } from "./risk";
import { promptHash } from "./shared";
import { TRIAGE_PROMPT, holdToRules, triageAgent } from "./triage";
import { VERIFICATION_PROMPT, verificationAgent } from "./verification";

const PROMPT: Partial<Record<AgentName, string>> = { intake: INTAKE_PROMPT, verification: VERIFICATION_PROMPT, risk: RISK_PROMPT, triage: TRIAGE_PROMPT };
const agent = (n: AgentName): Actor => ({ name: `${n[0].toUpperCase()}${n.slice(1)} Agent`, role: "agent" });

/**
 * reread = false keeps the details already read, including a person's corrections, and only thinks again.
 * New documents are always read. A read that failed part of the way carries on from the agent that failed.
 */
export async function runPipeline(submissionId: string, by: Actor, reread: boolean): Promise<void> {
  const run = await tx(async (t) => {
    const [s] = await t<{ status: any; sample: string | null }>("select status, sample from submissions where id = $1 for update", [submissionId]);
    if (!s) throw new UserError("This submission no longer exists.");
    if (isClosed(s.status)) throw new UserError("This submission has been decided. It can no longer be changed.");
    const [last] = await t<Run & { live: boolean }>("select *, started_at > now() - interval '6 minutes' as live from runs where submission_id = $1 order by version desc limit 1", [submissionId]);
    if (sampleMode() && !s.sample) throw new NoKeyError(NO_KEY);
    if (last?.status === "running" && last.live) throw new UserError("The agents are already reading this file.");
    if (last?.status === "running") await t("update runs set status = 'failed', error = 'Reading stopped before it finished.', finished_at = now() where id = $1", [last.id]);
    const id = randomUUID(), version = (last?.version ?? 0) + 1;
    const refs = (await t<{ ref: string }>("select ref from documents where submission_id = $1", [submissionId])).map((d) => d.ref);
    const fromDocs = reread || !last?.result.facts.length || refs.some((r) => !last.result.read?.includes(r));
    const at: AgentName = fromDocs ? "intake" : last!.status !== "done" && !last!.stale && (last!.stage === "risk" || last!.stage === "triage") ? last!.stage : "verification";
    const entered = (last?.result.facts ?? []).filter((f) => f.enteredBy);
    const start: RunResult = fromDocs ? { ...EMPTY_RESULT, facts: entered } : at === "verification" ? { ...EMPTY_RESULT, read: last!.result.read, facts: last!.result.facts, losses: last!.result.losses, premiums: last!.result.premiums, notes: last!.result.notes, stages: last!.result.stages.filter((x) => x.name === "intake") } : last!.result;
    const amounts = [...(last?.result.losses ?? []), ...(last?.result.premiums ?? [])].filter((x) => x.enteredBy);
    await t("insert into runs (id, submission_id, version, status, stage, result) values ($1,$2,$3,'running',$4,$5)", [id, submissionId, version, at, JSON.stringify(start)]);
    await append(t, submissionId, by, "read_started", version === 1 ? "The agents began their first read" : `The agents began read ${version}`, { version, reread: fromDocs });
    return { id, version, result: start, fromDocs, entered, amounts, at, before: (last?.result.facts ?? []).filter((f) => !f.enteredBy) };
  });

  let result = run.result, stage: AgentName = run.at;
  let words = <T extends Partial<RunResult>>(x: T): T => x;
  const save = async (info: StageInfo, next: AgentName | null, patch: Partial<RunResult>, summary: string) => {
    result = { ...result, ...patch, stages: [...result.stages, info] };
    await tx(async (t) => {
      const mine = await t("update runs set result = $2, stage = coalesce($3, stage), note = null where id = $1 and status = 'running' returning id", [run.id, JSON.stringify(result), next]);
      if (!mine.length) throw new Error("This read was replaced by a newer one.");
      await t("insert into prompts (hash, stage, body) values ($1,$2,$3) on conflict do nothing", [info.promptHash, info.name, PROMPT[info.name]]);
      await append(t, submissionId, agent(info.name), "agent_finished", summary, { version: run.version, run: info, output: patch });
    });
    if (next) stage = next;
  };

  const note = async (n: string | null) => { await q("update runs set note = $2 where id = $1", [run.id, n]); };
  const work = async () => {
    const s = (await getSubmission(submissionId))!, docs = await getDocs(submissionId);
    words = (x) => plainResult(x, docs, s.contact.split(" ")[0], result.facts);
    if (run.fromDocs) {
      const { stage: info, ...read } = await intakeAgent(docs);
      const kept = keepEarlier(read.facts, run.before, docs), back = kept.length - read.facts.length, facts = [...kept, ...run.entered];
      const bad = read.facts.filter((f) => !f.verified).length;
      // An amount a person corrected stays corrected when the same line is read again.
      const mine = (x: { doc: string; line: number }) => run.amounts.find((a) => a.doc === x.doc && a.line === x.line);
      const losses = read.losses.map((l) => { const m = mine(l); return m && "incurred" in m ? { ...l, incurred: m.incurred, enteredBy: m.enteredBy } : l; }), premiums = read.premiums.map((p) => { const m = mine(p); return m && "amount" in m ? { ...p, amount: m.amount, enteredBy: m.enteredBy } : p; });
      await save(info, "verification", { ...read, losses, premiums, facts, read: docs.map((x) => x.ref) }, `Read ${docs.length} documents and found ${read.facts.length} details${bad ? `. ${bad} could not be matched to the documents` : ""}${back ? `. ${back} from the read before ${back === 1 ? "was" : "were"} kept, because the documents still say so` : ""}`);
      await nameIt(submissionId, facts);
    }
    result = { ...result, unreadable: unreadable(docs) };
    const applyRules = async (why = "") => {
      const checks = applyGuidelines({ ...result, today: new Date() }), failed = checks.filter((c) => c.result !== "pass");
      result = { ...result, checks, guidelineVersion: GUIDELINE_VERSION };
      await tx(async (t) => {
        await t("update runs set result = $2 where id = $1", [run.id, JSON.stringify(result)]);
        await append(t, submissionId, SYSTEM, "rules_applied", `${why}Applied appetite guide ${GUIDELINE_VERSION}${why ? " again" : ""}. ${failed.length ? `${failed.length} of ${checks.length} checks need attention` : `All ${checks.length} checks passed`}`, { version: run.version, checks });
      });
    };
    await applyRules();

    let findings = result.findings, records = result.records, k = result.risk;
    if (stage === "verification") {
      const looked = (who: Actor) => (tool: string, input: unknown, found: unknown) => tx((t) => append(t, submissionId, who, "looked_up", LOOKUP[tool]?.(input as any) ?? tool, { version: run.version, tool, input, found }));
      const v = words(await verificationAgent(result, s.broker, docs, looked(agent("verification")), looked(SYSTEM)));
      const more = v.facts.length - result.facts.length;
      await save(v.stage, "risk", { facts: v.facts, findings: v.findings, records: v.records, notes: v.notes }, v.findings.length ? `Checked our records and raised ${v.findings.length} ${v.findings.length === 1 ? "point" : "points"}` : "Checked our records and found nothing of concern");
      findings = v.findings; records = v.records;
      if (more) await applyRules(`Verification found ${more} more ${more === 1 ? "value" : "values"} in the documents. `);
    }
    if (stage === "risk") {
      const { stage: info, ...raw } = await riskAgent(result, findings, records), r = words({ risk: raw }).risk;
      await save(info, "triage", { risk: r }, `Named ${r.factors.length} risk factors`);
      k = r;
    }
    const d = words(await triageAgent(result, findings, k, records, s));
    const named = await getSubmission(submissionId);
    d.recommendation.broker_email = letter(d.recommendation, named?.insured ?? "", s.contact);
    await save(d.stage, null, { recommendation: d.recommendation }, `Recommended: ${d.recommendation.headline}`);

    const start = bestFact(result.facts, "effective_date");
    await tx(async (t) => {
      await t("update runs set status = 'done', finished_at = now() where id = $1 and status = 'running'", [run.id]);
      await t("update submissions set status = case when status = 'new' then 'review' else status end, effective_date = coalesce($2, effective_date), insured = case when insured = '' then 'Name not found' else insured end where id = $1", [submissionId, start?.norm || null]);
    });
  };
  try { await waits.run(note, work); } catch (e) {
    console.error(`Read of ${submissionId} failed at ${stage}:`, e);
    const said = explain(e);
    await tx(async (t) => {
      const mine = await t("update runs set status = 'failed', error = $2, note = null, finished_at = now() where id = $1 and status = 'running' returning id", [run.id, said]);
      if (mine.length) await append(t, submissionId, SYSTEM, "read_failed", "The read did not finish", { version: run.version, stage, error: String((e as Error)?.message ?? e).slice(0, 500) });
    });
    throw new UserError(said);
  }
}

/** True when there is a saved run of exactly these documents, and nobody has corrected a value that it would lose. */
export async function savedFor(submissionId: string) {
  const [last] = await q<Run>("select * from runs where submission_id = $1 order by version desc limit 1", [submissionId]);
  if (last && [...last.result.facts, ...last.result.losses, ...last.result.premiums].some((x) => x.enteredBy)) return;
  return findSaved(await getDocs(submissionId));
}
/** Uses a saved run in place of a live one. The appetite guide is applied again today, and the record says what was used. */
export async function applySaved(submissionId: string, by: Actor) {
  const saved = await savedFor(submissionId);
  if (!saved) throw new UserError("There is no saved run of these documents.");
  await nameIt(submissionId, saved.result.facts);
  const to = await getSubmission(submissionId);
  const before = (await getRun(submissionId))?.result.facts ?? [], docs = await getDocs(submissionId);
  const { checks: _, ...rest } = { ...saved.result, facts: keepEarlier(saved.result.facts, before, docs) }, checks = applyGuidelines({ ...rest, today: new Date() });
  const result: RunResult = { ...rest, checks, guidelineVersion: GUIDELINE_VERSION, saved: { readAt: saved.readAt }, recommendation: rest.recommendation && holdToRules(rest.recommendation, checks, rest.findings, rest.facts) };
  Object.assign(result, plainResult(result, docs, to?.contact.split(" ")[0] ?? "", rest.facts));
  if (result.recommendation && to) result.recommendation = { ...result.recommendation, broker_email: letter(result.recommendation, (await getSubmission(submissionId))?.insured ?? "", to.contact) };
  await tx(async (t) => {
    const [s] = await t<{ status: any }>("select status from submissions where id = $1 for update", [submissionId]);
    if (!s || isClosed(s.status)) throw new UserError("This submission has been decided. It can no longer be changed.");
    const [last] = await t<Run & { live: boolean }>("select *, started_at > now() - interval '6 minutes' as live from runs where submission_id = $1 order by version desc limit 1", [submissionId]);
    if (last?.status === "running" && last.live) throw new UserError("The agents are already reading this file.");
    if (last?.status === "running") await t("update runs set status = 'failed', error = 'Reading stopped before it finished.', finished_at = now() where id = $1", [last.id]);
    for (const p of saved.prompts) await t("insert into prompts (hash, stage, body) values ($1,$2,$3) on conflict do nothing", [p.hash, p.stage, p.body]);
    const version = (last?.version ?? 0) + 1;
    await t("insert into runs (id, submission_id, version, status, result, finished_at) values ($1,$2,$3,'done',$4,now())", [randomUUID(), submissionId, version, JSON.stringify(result)]);
    await t("update submissions set status = case when status = 'new' then 'review' else status end, effective_date = coalesce($2, effective_date) where id = $1", [submissionId, bestFact(result.facts, "effective_date")?.norm || null]);
    await append(t, submissionId, by, "saved_run_used", `Used a saved run of the same documents, made on ${saved.readAt.slice(0, 10)} with ${saved.models.join(" and ")}`, { version, readAt: saved.readAt, models: saved.models, stages: result.stages, checks });
  });
}

export const NO_KEY = "There is no Gemini key yet, so nothing has been read. Your files are stored. Add the key, then try again.";
/** A submission added without a name takes it from the documents, as soon as they have been read. */
const nameIt = async (id: string, facts: RunResult["facts"]) => { const n = bestFact(facts, "insured_name")?.value.replace(/,?\s+(inc|llc|l\.l\.c|ltd|lp|llp|corp|corporation)\.?$/i, "").trim(); if (n) await q("update submissions set insured = $2 where id = $1 and insured = ''", [id, n]); };
const LOOKUP: Record<string, (i: any) => string> = {
  search_policy_system: (i) => `Searched the policy system for ${i.name || i.address}`,
  get_broker: (i) => `Looked up the broker ${i.name}`,
  lookup_hazard: (i) => `Looked up hazard data for ${i.address}`,
  search_appetite_guide: (i) => `Searched the appetite guide for "${i.topic}"`,
};
export const pending = () => q<{ id: string }>("select id from submissions s where status = 'new' and not exists (select 1 from runs where submission_id = s.id) order by received_at");
