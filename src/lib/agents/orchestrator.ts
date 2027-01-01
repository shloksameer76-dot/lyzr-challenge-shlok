/**
 * Runs the first four agents in order and saves after each one, so a failure never loses finished work.
 *   intake -> rules (code) -> verification -> risk -> triage
 * The fifth agent, intelligence, answers questions and is not part of this line.
 */
import { randomUUID } from "node:crypto";
import { q, tx } from "../db";
import { ACTION_LABEL, EMPTY_RESULT, isClosed, type AgentName, type RunResult, type StageInfo } from "../domain";
import { GUIDELINE_VERSION, LEGAL, applyGuidelines, bestFact, unmatchedFacts } from "../guidelines";
import { verifyAmount } from "../documents";
import { withTotals } from "../totals";
import { plainResult } from "../words";
import { keepEarlier } from "./keep";
import { letter } from "./letter";
import { NoKeyError, explain, passing, sampleMode, waits } from "../gemini";
import { QuotaError } from "../limits";
import { moment, SYSTEM, append, type Actor } from "../record";
import { findSaved, writeSaved } from "../saved-runs";
import { BusyError, LimitError, UserError, getDocs, getRun, repliedIn, runState, unreadable, getSubmission, type Run } from "../submissions";
import { INTAKE_PROMPT, intakeAgent } from "./intake";
import { RISK_PROMPT, riskAgent } from "./risk";
import { promptHash } from "./shared";
import { fitted, type Evidence } from "./sources";
import { TRIAGE_PROMPT, holdToRules, triageAgent } from "./triage";
import { VERIFICATION_PROMPT, verificationAgent } from "./verification";

const PROMPT: Partial<Record<AgentName, string>> = { intake: INTAKE_PROMPT, verification: VERIFICATION_PROMPT, risk: RISK_PROMPT, triage: TRIAGE_PROMPT };
const agent = (n: AgentName): Actor => ({ name: `${n[0].toUpperCase()}${n.slice(1)} Agent`, role: "agent" });

/**
 * reread = false keeps the details already read, including a person's corrections, and only thinks again.
 * New documents are always read. A read that failed part of the way carries on from the agent that failed.
 *
 * A server on Vercel is stopped after five minutes, whatever it is doing. So no agent is started once this read has taken HAND_OVER_MS:
 * it returns "more", and the page asks for the rest. If a server goes away without a word, its read goes quiet, and the next page to look carries it on.
 */
export const HAND_OVER_MS = Number(process.env.HAND_OVER_MS ?? 120_000), BEAT_MS = 10_000;
export async function runPipeline(submissionId: string, by: Actor, reread: boolean, handOver = HAND_OVER_MS): Promise<"done" | "more"> {
  const t0 = Date.now(), me = randomUUID();
  const run = await tx(async (t) => {
    const [s] = await t<{ status: any; sample: string | null }>("select status, sample from submissions where id = $1 for update", [submissionId]);
    if (!s) throw new UserError("This submission no longer exists.");
    if (isClosed(s.status)) throw new UserError("This submission has been decided. It can no longer be changed.");
    const [last] = await t<Run>(`select *, ${runState} from runs where submission_id = $1 order by version desc limit 1`, [submissionId]);
    if (sampleMode() && !s.sample) throw new NoKeyError(NO_KEY);
    if (last?.status === "running" && !last.quiet) throw new UserError("The agents are already reading this file.");
    if (last?.status === "running" && !(last as Run & { expired: boolean }).expired) {
      const [old] = await t<Run>("select * from runs where submission_id = $1 and version = $2", [submissionId, last.version - 1]);
      await t("update runs set holder = $2, beat = now(), resumed = resumed + 1, note = null where id = $1", [last.id, me]);
      return { id: last.id, version: last.version, result: last.result, fromDocs: last.stage === "intake", at: last.stage as AgentName, entered: last.result.facts.filter((f) => f.enteredBy), amounts: [...(old?.result.losses ?? []), ...(old?.result.premiums ?? [])].filter((x) => x.enteredBy), before: (old?.result.facts ?? []).filter((f) => !f.enteredBy) };
    }
    if (last?.status === "running") await t("update runs set status = 'failed', error = 'Reading stopped before it finished.', finished_at = now() where id = $1", [last.id]);
    const id = randomUUID(), version = (last?.version ?? 0) + 1;
    const refs = (await t<{ ref: string }>("select ref from documents where submission_id = $1 and aside is null", [submissionId])).map((d) => d.ref);
    const fromDocs = reread || !last?.result.facts.length || refs.some((r) => !last.result.read?.includes(r));
    const at: AgentName = fromDocs ? "intake" : last!.status !== "done" && !last!.stale && (last!.stage === "risk" || last!.stage === "triage") ? last!.stage : "verification";
    const entered = (last?.result.facts ?? []).filter((f) => f.enteredBy);
    const start: RunResult = fromDocs ? { ...EMPTY_RESULT, facts: entered } : at === "verification" ? { ...EMPTY_RESULT, read: last!.result.read, facts: last!.result.facts, losses: last!.result.losses, premiums: last!.result.premiums, notes: last!.result.notes, stages: last!.result.stages.filter((x) => x.name === "intake") } : last!.result;
    const amounts = [...(last?.result.losses ?? []), ...(last?.result.premiums ?? [])].filter((x) => x.enteredBy);
    await t("insert into runs (id, submission_id, version, status, stage, result, holder, beat) values ($1,$2,$3,'running',$4,$5,$6,now())", [id, submissionId, version, at, JSON.stringify(start), me]);
    await append(t, submissionId, by, "read_started", version === 1 ? "The agents began their first read" : `The agents began read ${version}`, { version, reread: fromDocs });
    return { id, version, result: start, fromDocs, entered, amounts, at, before: (last?.result.facts ?? []).filter((f) => !f.enteredBy) };
  });

  let result = run.result, stage: AgentName = run.at;
  let words = <T extends Partial<RunResult>>(x: T): T => x;
  const save = async (info: StageInfo, next: AgentName | null, patch: Partial<RunResult>, summary: string, raw?: unknown) => {
    result = { ...result, ...patch, stages: [...result.stages, info] };
    await tx(async (t) => {
      const mine = await t("update runs set result = $2, stage = coalesce($3, stage), note = null, beat = now() where id = $1 and status = 'running' and holder = $4 returning id", [run.id, JSON.stringify(result), next, me]);
      if (!mine.length) throw new Replaced();
      await t("insert into prompts (hash, stage, body) values ($1,$2,$3) on conflict do nothing", [info.promptHash, info.name, PROMPT[info.name]]);
      await append(t, submissionId, agent(info.name), "agent_finished", summary, { version: run.version, run: info, output: patch, ...(raw ? { raw } : {}) });
    });
    if (next) stage = next;
  };

  const note = async (n: string | null) => { await q("update runs set note = $2 where id = $1 and holder = $3", [run.id, n, me]); };
  const work = async () => {
    const s = (await getSubmission(submissionId))!, docs = await getDocs(submissionId);
    words = (x) => plainResult(x, docs, s.contact.split(" ")[0], result.facts);
    if (run.fromDocs) {
      const { stage: info, corrected, raw, ...read } = await intakeAgent(docs);
      const kept = keepEarlier(read.facts, run.before, docs), back = kept.length - read.facts.length, facts = [...kept, ...run.entered];
      const bad = unmatchedFacts(facts).length;
      // An amount a person corrected stays corrected when the same line is read again.
      const mine = (x: { doc: string; line: number }) => run.amounts.find((a) => a.doc === x.doc && a.line === x.line);
      const losses = read.losses.map((l) => { const m = mine(l); return m && "incurred" in m ? { ...l, incurred: m.incurred, enteredBy: m.enteredBy } : l; }), premiums = read.premiums.map((p) => { const m = mine(p); return m && "amount" in m ? { ...p, amount: m.amount, enteredBy: m.enteredBy } : p; });
      await save(info, "verification", { ...read, losses, premiums, facts, read: docs.map((x) => x.ref) }, `Read ${docs.length} documents and found ${read.facts.length} details${corrected ? `. Code put ${corrected} ${corrected === 1 ? "reference" : "references"} right` : ""}${bad ? `. ${bad} could not be matched to the documents, so a person checks ${bad === 1 ? "it" : "them"}` : ""}${back ? `. ${back} from the read before ${back === 1 ? "was" : "were"} kept, because the documents still say so` : ""}`, raw);
      await nameIt(submissionId, facts);
    }
    result = { ...result, unreadable: unreadable(docs), replied: repliedIn(docs) };
    const applyRules = async (why = "") => {
      const checks = applyGuidelines({ ...result, today: new Date() }), failed = checks.filter((c) => c.result !== "pass");
      result = { ...result, checks, guidelineVersion: GUIDELINE_VERSION };
      await tx(async (t) => {
        await t("update runs set result = $2 where id = $1", [run.id, JSON.stringify(result)]);
        await append(t, submissionId, SYSTEM, "rules_applied", `${why}Applied appetite guide ${GUIDELINE_VERSION}${why ? " again" : ""}. ${failed.length ? `${failed.length} of ${checks.length} checks need attention` : `All ${checks.length} checks passed`}`, { version: run.version, checks });
      });
    };
    await applyRules();

    const pauseHere = () => { if (stage !== run.at && Date.now() - t0 > handOver) throw new HandOver(); };
    pauseHere();
    let findings = result.findings, records = result.records, k = result.risk;
    if (stage === "verification") {
      const looked = (who: Actor) => (tool: string, input: unknown, found: unknown) => tx((t) => append(t, submissionId, who, "looked_up", LOOKUP[tool]?.(input as any) ?? tool, { version: run.version, tool, input, found }));
      const v = words(await verificationAgent(result, s.broker, docs, looked(agent("verification")), looked(SYSTEM)));
      const more = v.facts.length - result.facts.length;
      await save(v.stage, "risk", { facts: v.facts, findings: v.findings, records: v.records, notes: v.notes, ...(more ? {} : { checks: applyGuidelines({ ...result, findings: v.findings, records: v.records, stages: [...result.stages, v.stage], today: new Date() }) }) }, v.findings.length ? `Checked our records and raised ${v.findings.length} ${v.findings.length === 1 ? "point" : "points"}` : "Checked our records and found nothing of concern");
      findings = v.findings; records = v.records;
      if (more) await applyRules(`Verification found ${more} more ${more === 1 ? "value" : "values"} in the documents. `);
    }
    pauseHere();
    if (stage === "risk") {
      const { stage: info, ...raw } = await riskAgent(result, findings, records), r = words({ risk: raw }).risk;
      await save(info, "triage", { risk: r }, `Named ${r.factors.length} risk factors`);
      k = r;
    }
    pauseHere();
    const d = words(await triageAgent(result, findings, k, records, s));
    const named = await getSubmission(submissionId);
    d.recommendation.broker_email = letter(d.recommendation, named?.insured ?? "", s.contact);
    await save(d.stage, null, { recommendation: d.recommendation }, `Recommended: ${d.recommendation.headline}`);

    const start = bestFact(result.facts, "effective_date");
    await tx(async (t) => {
      await t("update runs set status = 'done', finished_at = now() where id = $1 and status = 'running' and holder = $2", [run.id, me]);
      await t("update submissions set status = case when status = 'new' then 'review' else status end, effective_date = coalesce($2, effective_date), insured = case when insured = '' then 'Name not found' else insured end where id = $1", [submissionId, start?.norm || null]);
    });
  };
  const beat = setInterval(() => void q("update runs set beat = now() where id = $1 and status = 'running' and holder = $2", [run.id, me]).catch(() => {}), BEAT_MS);
  beat.unref();
  try { await waits.run(note, work); if (process.env.SAVE_READS && !process.env.VERCEL) await keepRead(submissionId); return "done"; } catch (e) {
    if (e instanceof HandOver) { await q("update runs set beat = to_timestamp(0), holder = null where id = $1 and holder = $2", [run.id, me]); return "more"; }
    // Someone chose the saved run while this one was still going. That one stands.
    if (e instanceof Replaced) return "done";
    console.error(`Read of ${submissionId} failed at ${stage}:`, e);
    const said = explain(e), stands = await tx(async (t) => {
      const mine = await t("update runs set status = 'failed', error = $2, note = null, finished_at = now() where id = $1 and status = 'running' and holder = $3 returning id", [run.id, said, me]);
      if (mine.length) await append(t, submissionId, SYSTEM, "read_failed", "The read did not finish", { version: run.version, stage, error: String((e as Error)?.message ?? e).slice(0, 500) });
      return mine.length > 0;
    });
    if (!stands) return "done";
    throw e instanceof QuotaError || (e as { status?: number })?.status === 429 ? new LimitError(said) : passing(e) ? new BusyError(said) : new UserError(said);
  } finally { clearInterval(beat); }
}
class HandOver extends Error {}
class Replaced extends Error { constructor() { super("This read was replaced by a newer one."); } }
/** On a laptop with SAVE_READS=1, every finished read is kept in samples/saved-runs, as npm run save-runs does for the samples. Only for the fictional files. */
async function keepRead(submissionId: string) {
  const run = (await getRun(submissionId))!, { saved: _, ...result } = run.result, s = (await getSubmission(submissionId))!, docs = (await getDocs(submissionId)).map(({ ref, filename, sha256 }) => ({ ref, filename, sha256 }));
  if (sampleMode() || result.facts.some((f) => f.enteredBy)) return;
  const prompts = await q<{ hash: string; stage: string; body: string }>("select hash, stage, body from prompts where hash = any($1::text[])", [result.stages.map((x) => x.promptHash)]);
  writeSaved({ insured: s.insured, readAt: new Date(run.finished_at!).toISOString(), models: [...new Set(result.stages.map((x) => x.model))], documents: docs, prompts, result });
}

/**
 * For when the agents cannot be used and the work cannot wait. The appetite guide is applied again to the file as it is now,
 * and the agents' last suggestion is kept only as far as the guide still allows it. The record says so. New documents still have to be read.
 */
export async function goOn(submissionId: string, by: Actor) {
  const s = await getSubmission(submissionId), docs = await getDocs(submissionId);
  if (!s) throw new UserError("This submission no longer exists.");
  await tx(async (t) => {
    const [now] = await t<{ status: any }>("select status from submissions where id = $1 for update", [submissionId]);
    if (isClosed(now.status)) throw new UserError("This submission has been decided. It can no longer be changed.");
    const runs = await t<Run>(`select *, ${runState} from runs where submission_id = $1 order by version desc`, [submissionId]), last = runs[0], base = canGoOn(runs, docs);
    if (!base) throw new UserError("The agents have not read all of this file yet, so there is no suggestion to go on with.");
    const at = moment().toISOString(), r = { ...base.result, facts: last.result.facts, losses: last.result.losses, premiums: last.result.premiums, unreadable: unreadable(docs), replied: repliedIn(docs) };
    const checks = applyGuidelines({ ...r, today: new Date() }), kept = holdToRules(r.recommendation!, checks, r.findings, r.facts, r);
    const result: RunResult = { ...r, checks, guidelineVersion: GUIDELINE_VERSION, unchecked: at, recommendation: kept };
    Object.assign(result, plainResult(result, docs, s.contact.split(" ")[0], r.facts)); result.recommendation!.broker_email = letter(result.recommendation!, s.insured, s.contact);
    await t("insert into runs (id, submission_id, version, status, result, finished_at) values ($1,$2,$3,'done',$4,now())", [randomUUID(), submissionId, last.version + 1, JSON.stringify(result)]);
    await append(t, submissionId, by, "went_on", "Went on without the agents. The appetite guide was applied again, and their earlier suggestion kept where the guide allows it", { version: last.version + 1, suggestionFrom: base.version, checks, recommendation: result.recommendation });
  });
}
/** The read whose suggestion can still be used: the agents have finished one, and no document has arrived since. */
export function canGoOn(runs: Run[], docs: { ref: string }[]): Run | undefined {
  const last = runs[0], base = runs.find((r) => r.status === "done" && r.result.recommendation);
  return last && last.status !== "running" && (last.status === "failed" || last.stale) && base && last.result.facts.length && docs.every((d) => base.result.read?.includes(d.ref)) ? base : undefined;
}
export const getRuns = (id: string) => q<Run>(`select *, ${runState} from runs where submission_id = $1 order by version desc`, [id]);
/** A file nobody could read yet still has to say why. */
export async function couldNotStart(submissionId: string, why: string) {
  await q("insert into runs (id, submission_id, version, status, stage, result, error, finished_at) select $1, $2, 1, 'failed', 'intake', $3, $4, now() where not exists (select 1 from runs where submission_id = $2) on conflict do nothing", [randomUUID(), submissionId, JSON.stringify(EMPTY_RESULT), why]);
}

/** True when there is a saved run of exactly these documents, and nobody has corrected a value that it would lose. */
export async function savedFor(submissionId: string) {
  const [last] = await q<Run>("select * from runs where submission_id = $1 order by version desc limit 1", [submissionId]);
  if (last && [...last.result.facts, ...last.result.losses, ...last.result.premiums].some((x) => x.enteredBy)) return;
  return findSaved(await getDocs(submissionId));
}
/** What an agent said about our authority limit, in a read from before the limit changed, is left out. Nothing is put in its place: the guide, applied again, says what holds now. */
export function withoutOldLimit(r: RunResult): RunResult {
  const old = (t: string) => /\b(authority|limit)\b/i.test(t) && /insured value|\bTIV\b|\bvalues\b|authority/i.test(t), keep = (t: string) => t.split(/(?<=[.!?])\s+(?=[A-Z])/).filter((x) => !old(x)).join(" ");
  const rec = r.recommendation;
  return { ...r, findings: r.findings.filter((f) => !old(`${f.title} ${f.detail}`)), risk: { summary: keep(r.risk.summary), factors: r.risk.factors.filter((f) => !old(`${f.title} ${f.detail}`)) },
    recommendation: rec && { ...rec, headline: keep(rec.headline) || `${ACTION_LABEL[rec.action]}.`, summary: keep(rec.summary), reasons: rec.reasons.filter((x) => !old(x.text)), counterpoints: rec.counterpoints.filter((x) => !old(x.text)) } };
}
/** The sources of a saved read, held to the same checks as a new one. A risk without evidence is left out, as it is in a new read. */
export const withRightSources = (r: Pick<RunResult, "findings" | "risk" | "recommendation">, s: Evidence) => ({
  findings: r.findings.map((f) => fitted(f, `${f.title}. ${f.detail}`, s)), risk: { ...r.risk, factors: r.risk.factors.map((f) => fitted(f, `${f.title}. ${f.detail}`, s)).filter((f) => f.sources.length) },
  recommendation: r.recommendation && { ...r.recommendation, reasons: r.recommendation.reasons.map((x) => fitted(x, x.text, s)), counterpoints: r.recommendation.counterpoints.map((x) => fitted(x, x.text, s)) },
});
/** Uses a saved run in place of a live one. The appetite guide is applied again today, and the record says what was used. */
export async function applySaved(submissionId: string, by: Actor, inPlace = false) {
  const saved = await savedFor(submissionId);
  if (!saved) throw new UserError("There is no saved run of these documents.");
  await nameIt(submissionId, saved.result.facts);
  const to = await getSubmission(submissionId);
  const before = (await getRun(submissionId))?.result.facts ?? [], docs = await getDocs(submissionId);
  // What the read found is checked against the documents again, so that a saved run gains from every improvement to the checks.
  const again = <T extends { doc: string; line: number; quote: string }>(x: T, amount: number) => ({ ...x, ...verifyAmount(docs, x, amount) });
  const old = saved.result.guidelineVersion !== GUIDELINE_VERSION, { checks: _, ...rest } = { ...(old ? withoutOldLimit(saved.result) : saved.result), facts: withTotals(keepEarlier(saved.result.facts, before, docs), docs), losses: saved.result.losses.map((l) => again(l, l.incurred)), premiums: saved.result.premiums.map((p) => again(p, p.amount)), replied: repliedIn(docs) }, checks = applyGuidelines({ ...rest, today: new Date() });
  Object.assign(rest, withRightSources(rest, { ...rest, checks }));
  const result: RunResult = { ...rest, checks, guidelineVersion: GUIDELINE_VERSION, saved: { readAt: saved.readAt }, recommendation: rest.recommendation && holdToRules(rest.recommendation, checks, rest.findings, rest.facts, rest) };
  if (old && result.recommendation?.adjusted) result.recommendation.adjusted.older = true;
  Object.assign(result, plainResult(result, docs, to?.contact.split(" ")[0] ?? "", rest.facts));
  if (result.recommendation && to) result.recommendation = { ...result.recommendation, broker_email: letter(result.recommendation, (await getSubmission(submissionId))?.insured ?? "", to.contact) };
  await tx(async (t) => {
    const [s] = await t<{ status: any }>("select status from submissions where id = $1 for update", [submissionId]);
    if (!s || isClosed(s.status)) throw new UserError("This submission has been decided. It can no longer be changed.");
    const [last] = await t<Run>(`select *, ${runState} from runs where submission_id = $1 order by version desc limit 1`, [submissionId]);
    if (last?.status === "running" && !last.quiet && !inPlace) throw new UserError("The agents are already reading this file.");
    if (last?.status === "running") await t("update runs set status = 'failed', error = $2, note = null, finished_at = now() where id = $1", [last.id, inPlace ? "Stopped, to use a saved run instead." : "Reading stopped before it finished."]);
    for (const p of saved.prompts) await t("insert into prompts (hash, stage, body) values ($1,$2,$3) on conflict do nothing", [p.hash, p.stage, p.body]);
    const version = (last?.version ?? 0) + 1;
    await t("insert into runs (id, submission_id, version, status, result, finished_at) values ($1,$2,$3,'done',$4,now())", [randomUUID(), submissionId, version, JSON.stringify(result)]);
    await t("update submissions set status = case when status = 'new' then 'review' else status end, effective_date = coalesce($2, effective_date) where id = $1", [submissionId, bestFact(result.facts, "effective_date")?.norm || null]);
    await append(t, submissionId, by, "saved_run_used", `Used a saved run of the same documents, made on ${saved.readAt.slice(0, 10)} with ${saved.models.join(" and ")}`, { version, readAt: saved.readAt, models: saved.models, stages: result.stages, checks });
  });
}

export const NO_KEY = "There is no Gemini key yet, so nothing has been read. Your files are stored. Add the key, then try again.";
/** A submission added without a name takes it from the documents, as soon as they have been read. */
const nameIt = async (id: string, facts: RunResult["facts"]) => { const n = bestFact(facts, "insured_name")?.value.replace(LEGAL, "").trim(); if (n) await q("update submissions set insured = $2 where id = $1 and insured = ''", [id, n]); };
const LOOKUP: Record<string, (i: any) => string> = {
  search_policy_system: (i) => `Searched the policy system for ${i.name || i.address}`,
  get_broker: (i) => `Looked up the broker ${i.name}`,
  lookup_hazard: (i) => `Looked up hazard data for ${i.address}`,
  search_appetite_guide: (i) => `Searched the appetite guide for "${i.topic}"`,
};
export const pending = () => q<{ id: string }>("select id from submissions s where status = 'new' and not exists (select 1 from runs where submission_id = s.id) order by received_at");
