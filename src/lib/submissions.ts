/** Everything that reads or changes a submission. Each change writes to the record in the same transaction. */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { q, tx, type Q } from "./db";
import { ACTION_LABEL, FACTS, MAY_DECIDE, MAY_PREPARE, USERS, isClosed, type Action, type Decision, type Doc, type Fact, type FactKey, type RunResult, type Status, type User } from "./domain";
import { ACCEPTED, MAX_FILE_BYTES, cleanNorm, readLines, sha256 } from "./documents";
import { GUIDELINE_VERSION, LIMITS, refersTo, valueDisputed, valueInDoubt, allowedActions, applyGuidelines, bestFact, factsFor, lossSummary, plainValue, totalInsuredValue, unmatchedFacts } from "./guidelines";
import { sampleMode } from "./gemini";
import { findSaved, lastRead } from "./saved-runs";
import { placeName, short } from "./schedule";
import { dollars, list } from "./format";
import { workingDaysBefore } from "./priority";
import { evenTitles } from "./words";
import { origin, visitor } from "./visitor";
import { SYSTEM, append, asActor, asOf, moment, verifyChain, type Actor, type EventRow } from "./record";

export type Submission = {
  id: string; insured: string; subject: string; broker: string; contact: string; email: string; body: string; received_at: Date; status: Status;
  desk: number; owner_id: string | null; effective_date: string | null; first_response_at: Date | null; entry_ref: string | null; sample: string | null; next_event: number;
};
export type Run = { id: string; submission_id: string; version: number; status: "running" | "done" | "failed"; quiet?: boolean; resumed: number; stage: string | null; started_at: Date; finished_at: Date | null; stale: boolean; result: RunResult; error: string | null; note: string | null };
export type DocRow = Doc & { id: string; added_at: Date; added_by: string };
export type Upload = { filename: string; bytes: Buffer };

/** A mistake the person can fix. Its message is shown to them as written. */
export class UserError extends Error {}
/** The agents cannot be used for now: a limit for the day has been reached, here or at Google. */
export class LimitError extends UserError {}
/** Gemini was busy or slow. The same step may well work in a moment. */
export class BusyError extends UserError {}
/** A page may try a step that stopped again this many times, without it counting as a new read. */
export const TRIES = 2;
export async function mayTryAgain(id: string) {
  const rows = await q<{ status: string; recent: boolean }>("select status, finished_at > now() - interval '3 minutes' as recent from runs where submission_id = $1 order by version desc limit $2", [id, TRIES + 1]), at = rows.findIndex((r) => r.status !== "failed" || !r.recent), failed = at < 0 ? rows.length : at;
  return failed > 0 && failed <= TRIES;
}
/** A read that has said nothing for this long has lost its server. It is carried on, but not for ever. */
export const QUIET = "coalesce(beat, started_at) < now() - interval '45 seconds'", MOST = 6;
export const runState = `status, (status = 'running' and ${QUIET}) as quiet, (status = 'running' and ${QUIET} and resumed >= ${MOST}) as expired`;
const MINE = "($2::text is null or desk in (select n from desks where visitor = $2))";

/* Reading */

/** Undefined when it does not exist, or is on another visitor's desk. */
export async function getSubmission(id: string) { return (await q<Submission>(`select * from submissions where id = $1 and ${MINE}`, [id, await visitor()]))[0]; }
export async function getDocs(id: string) { return q<DocRow>("select id, ref, filename, sha256, lines, added_at, added_by from documents where submission_id = $1 and aside is null order by added_at, ref", [id]); }
/** Replies that were set aside before anything read them. */
export async function getAside(id: string) { return q<DocRow>("select id, ref, filename, sha256, lines, added_at, added_by from documents where submission_id = $1 and aside is not null order by added_at, ref", [id]); }
/** Everything that arrived after the first email came with a reply. */
export const repliedIn = (docs: Pick<DocRow, "ref" | "added_at">[]) => { const first = Math.min(...docs.map((d) => +new Date(d.added_at))); return docs.filter((d) => +new Date(d.added_at) > first).map((d) => d.ref); };
export async function getRun(id: string): Promise<Run | undefined> {
  const [r] = await q<Run & { expired: boolean }>(`select *, ${runState} from runs where submission_id = $1 order by version desc limit 1`, [id]);
  return r && { ...r, result: evenTitles(r.result), ...(r.expired ? { status: "failed" as const, error: "Reading stopped before it finished." } : {}) };
}
/** The last finished read before this one, to show what changed. */
export async function getEarlierResult(id: string, version: number) { return (await q<{ result: RunResult }>("select result from runs where submission_id = $1 and version < $2 and status = 'done' order by version desc limit 1", [id, version]))[0]?.result; }
export type LastDecision = { at: string; by: string; decision: Decision; recommended: Action; differs: boolean; reason: string; value: number | null };
export type ListRow = Submission & { run_status: string | null; run_stage: string | null; run_error: string | null; stale: boolean | null; result: RunResult | null; docs: number; run_started: Date | null; run_finished: Date | null; /** Its server went away, and nothing has carried it on yet. */ run_quiet: boolean; run_resumed: number | null;
  replied_at: string | null; nudged: boolean; read_by_compliance: boolean; last_decision: LastDecision | null };
/** The samples can be set out again. Each time is a new desk, because nothing on an old record is ever removed. */
export async function deskNow(): Promise<number> {
  const v = await visitor();
  return (v === null ? await q<{ n: number }>("select coalesce(max(desk), 1) as n from submissions") : await q<{ n: number }>("select coalesce(max(n), 0) as n from desks where visitor = $1 and ready", [v]))[0].n;
}
export async function listSubmissions(): Promise<ListRow[]> {
  await ready(); // the page and its layout load side by side, so either may be first
  const rows = await q<ListRow>(`select s.*, case when r.expired then 'failed' else r.status end as run_status, coalesce(r.quiet, false) as run_quiet, r.resumed as run_resumed, r.stage as run_stage, r.error as run_error, r.stale, r.result, r.started_at as run_started, r.finished_at as run_finished,
    e.replied_at, coalesce(e.nudged, false) as nudged, coalesce(e.read_by_compliance, false) as read_by_compliance, d.last_decision,
    (select count(*)::int from documents d where d.submission_id = s.id and d.ref <> 'D0' and d.aside is null) as docs
    from submissions s left join lateral (select *, ${runState.replace("status, ", "")} from runs where submission_id = s.id order by version desc limit 1) r on true
    left join lateral (select max(at) filter (where type = 'reply_added') as replied_at, max(idx) filter (where type = 'reminded') > max(idx) filter (where type in ('received','passed_on','taken_back','broker_asked','reply_added','decided','reopened')) as nudged,
      max(idx) filter (where type = 'record_read') > max(idx) filter (where type = 'decided') as read_by_compliance from events where submission_id = s.id) e on true
    left join lateral (select payload::jsonb - 'seen' || jsonb_build_object('at', at, 'by', actor) as last_decision from events where submission_id = s.id and type = 'decided' order by idx desc limit 1) d on true
    where s.desk = $1 order by s.received_at`, [await deskNow()]);
  return rows.map((r) => ({ ...r, result: evenTitles(r.result) }));
}
export async function getRecord(id: string) {
  const s = await getSubmission(id);
  const events = await q<EventRow>("select * from events where submission_id = $1 order by idx", [id]);
  return { events, check: verifyChain(events, (s?.next_event ?? 1) - 1) };
}

/* Arriving */

async function addDocs(t: Q, submissionId: string, files: (Upload & { lines: Doc["lines"] })[], actor: Actor) {
  const [{ n }] = await t<{ n: number }>("select count(*)::int as n from documents where submission_id = $1 and aside is null", [submissionId]);
  const added: { ref: string; filename: string; sha256: string }[] = [];
  for (const [i, f] of files.entries()) {
    const d = { ref: `D${n + i}`, filename: f.filename, sha256: sha256(f.bytes) };
    await t("insert into documents (id, submission_id, ref, filename, sha256, bytes, lines, added_by) values ($1,$2,$3,$4,$5,$6,$7,$8)", [randomUUID(), submissionId, d.ref, d.filename, d.sha256, f.bytes, JSON.stringify(f.lines), actor.name]);
    added.push(d);
  }
  return added;
}
/** Files with no text that nothing has replaced. A readable attachment that arrives later counts as the new copy. */
export const unreadable = (docs: Pick<DocRow, "filename" | "lines" | "added_at">[]) => docs.filter((d) => !d.lines.length && !docs.some((x) => x.lines.length && x.filename !== "Broker's reply" && new Date(x.added_at) > new Date(d.added_at))).map((d) => d.filename);

/** One bad attachment does not hold up the rest: it is kept, and shown as unreadable. If none can be read, the person is told why. */
export async function parseUploads(files: Upload[]) {
  if (files.length > 12) throw new UserError("Add up to 12 files at a time.");
  let why: UserError | undefined;
  const read = await Promise.all(files.map(async (f) => {
    if (f.bytes.length > MAX_FILE_BYTES) throw new UserError(`${f.filename} is larger than 4 MB.`);
    if (!ACCEPTED.some((x) => f.filename.toLowerCase().endsWith(x))) throw new UserError(`${f.filename}: this file type is not supported. Use ${ACCEPTED.join(", ")}.`);
    try { return { ...f, lines: await readLines(f.filename, f.bytes) }; } catch (e) { why ??= new UserError(e instanceof Error && e.message.startsWith(f.filename) ? e.message : `${f.filename} could not be opened. Check that it is not damaged or password protected.`); return { ...f, lines: [] as Doc["lines"] }; }
  }));
  if (why && read.every((f) => !f.lines.length)) throw why;
  return read;
}
export type NewSubmission = { insured: string; subject: string; broker: string; contact: string; email: string; body: string };
export async function createSubmission(n: NewSubmission, uploads: Upload[], actor: Actor, opts: { receivedAt?: Date; sample?: string; desk?: number } = {}) {
  const note: Upload = { filename: "Broker's email", bytes: Buffer.from(`Subject: ${n.subject}\n${n.body}`) };
  const files = [{ ...note, lines: await readLines("email.txt", note.bytes) }, ...(await parseUploads(uploads))];
  const desk = opts.desk ?? (await deskNow());
  return tx(async (t) => {
    const [{ next }] = await t<{ next: string }>("select nextval('submission_numbers') as next");
    const id = `TF-${next}`;
    await t("insert into submissions (id, insured, subject, broker, contact, email, body, received_at, sample, desk) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [id, n.insured, n.subject, n.broker, n.contact, n.email, n.body, opts.receivedAt ?? new Date(), opts.sample ?? null, desk]);
    const added = await addDocs(t, id, files, actor);
    await append(t, id, actor, "received", `Submission received from ${n.broker} with ${uploads.length} ${uploads.length === 1 ? "document" : "documents"}`, { ...n, documents: added }, opts.receivedAt);
    return id;
  });
}

const SAMPLES = path.join(process.cwd(), "samples");
type SampleMeta = NewSubmission & { slug: string; receivedDaysAgo: number; files: string[]; reply?: { body: string; files: string[] } };
export const sampleMeta = (slug: string): SampleMeta => JSON.parse(fs.readFileSync(path.join(SAMPLES, path.basename(slug), "email.json"), "utf8"));
export const sampleFiles = (slug: string, files: string[], sub = "") => files.map((f) => ({ filename: f, bytes: fs.readFileSync(path.join(SAMPLES, path.basename(slug), sub, path.basename(f))) }));

/**
 * Moves some samples along once they have been read, so that every desk has work on it from the start.
 * It goes through the same functions as a person would, and the record says it was set up with the samples.
 */
const STAGED: Record<string, "underwriter" | "senior" | "chief"> = { "tolland-furniture": "underwriter", "lakefront-self-storage": "underwriter", "benning-hotels": "senior", "orrin-cold-storage": "chief" };
export async function stageSample(id: string) {
  const s = await getSubmission(id), to = s?.sample ? STAGED[s.sample] : undefined;
  if (!s || !to || s.status !== "review") return;
  const by = (n: string) => USERS.find((u) => u.id === n)!;
  await tx((t) => append(t, id, SYSTEM, "sample_setup", "Moved along as part of setting up the sample desk"));
  await passToUnderwriter(id, by("u1"));
  const run = await getRun(id);
  if (to === "underwriter" || !run) return;
  await decide(id, by("u2"), "refer", to === "chief" ? "Good operator and light claims, but the values are over my limit, and so are the ammonia and the panels." : "The values are over my limit, and the claims are high for the premium. Most of them are falls, so I want your view.", run.version);
  if (to === "chief") await decide(id, by("u5"), "refer", "The values are within my limit. One ammonia plant serves both buildings and the panels burn, so I want your view before we offer terms.", run.version);
}

/**
 * One sample is finished before anyone arrives, so that Compliance has a whole record to read. The agents' two reads are real ones, saved earlier.
 * What the people did was written for the sample. It goes through the same functions as real work, dated so that the reads come after the day they were really made.
 */
export const FINISHED = "marrow-street-logistics";
/** The story in working days before now. When that would put the agents' reads before the day they were really made, it is squeezed into the time since then. */
const STORY = { arrived: 2.2, read: 2.17, asked: 2, replied: 1.2, reread: 1.17, called: 0.9, passed: 0.88, decided: 0.04, sent: 0.02 };
export function storyDates(now: Date, made: Date | undefined): Record<keyof typeof STORY, Date> {
  const plan = Object.fromEntries(Object.entries(STORY).map(([k, d]) => [k, workingDaysBefore(now, d)])) as Record<keyof typeof STORY, Date>, from = made ? +made + 60_000 : 0;
  if (from >= +now || from <= +plan.read) return plan;
  const lo = +plan.read, squeeze = (+now - from) / (+now - lo);
  return Object.fromEntries(Object.entries(plan).map(([k, d]) => [k, k === "arrived" ? new Date(from - 20 * 60_000) : new Date(from + (+d - lo) * squeeze)])) as Record<keyof typeof STORY, Date>;
}
async function finishSample(id: string, on: ReturnType<typeof storyDates>) {
  const { applySaved, savedFor, goOn } = await import("./agents/orchestrator"), by = (n: string) => USERS.find((u) => u.id === n)!, maya = by("u1"), rob = by("u2"), ago = (k: keyof typeof on) => on[k];
  const step = <T>(k: keyof typeof on, fn: () => Promise<T>) => asOf(ago(k), fn);
  await step("read", () => tx((t) => append(t, id, SYSTEM, "sample_setup", "This is a sample record. The agents’ reads are real and were saved earlier. The steps people took were written for the sample")));
  await step("read", () => applySaved(id, SYSTEM));
  const mail = (await getRun(id))!.result.recommendation!.broker_email;
  await step("asked", () => askBroker(id, maya, mail.subject, mail.body));
  await step("replied", () => addSampleReply(id, maya));
  if (await savedFor(id)) {
    await step("reread", () => applySaved(id, SYSTEM));
    await step("called", () => setFact(id, maya, "occupancy", 0, "General warehouse, with foam mattresses on high racks at Alder Avenue", "Called Gareth to check what is stored. A mattress maker moved into Alder Avenue in November."));
    await step("called", () => goOn(id, asActor(maya)));
    await step("passed", () => passToUnderwriter(id, maya));
    await step("decided", async () => decide(id, rob, "decline", "Maya’s call changed this. Foam mattresses on high racks burn fast and hot, in a joisted masonry building. The sprinkler test shows the system works, not that it can hold a foam fire. I would look again after a sprinkler survey.", (await getRun(id))!.version));
    await step("sent", () => sendToPolicySystem(id, maya));
  }
  // The rows beside the record take the same dates as its entries.
  await q("update documents set added_at = case when ref in ('D0','D1','D2') then $2::timestamptz else $3::timestamptz end where submission_id = $1", [id, ago("arrived"), ago("replied")]);
  await q("update runs set started_at = d.at, finished_at = d.at from (values (1, $2::timestamptz), (2, $3::timestamptz), (3, $4::timestamptz)) as d(version, at) where runs.submission_id = $1 and runs.version = d.version", [id, ago("read"), ago("reread"), ago("called")]);
  await q("update submissions set first_response_at = $2 where id = $1", [id, ago("asked")]);
  await q("update policy_entries set entered_at = $2 where submission_id = $1", [id, ago("sent")]);
}

/** Earlier decisions, so the records and the averages are not empty on the first day. They are short sample records with no documents behind them, and every page that shows them says so. */
const EARLIER: [insured: string, kind: string, broker: string, contact: string, decision: Decision, recommended: Decision, value: number, firstAnswer: number, daysAgo: number, by: string, reason: string][] = [
  ["Harlan Bakery Supply", "Bakery wholesaler, Akron OH", "Carrow Partners", "Nadia Osei", "quote", "quote", 6_200_000, 0.8, 2, "u2", "Complete, with no claims in five years."],
  ["Wexley Tool and Die", "Toolmaker, Canton OH", "Halden Brokerage", "Priya Raman", "quote", "quote", 9_400_000, 1, 2, "u2", "Fully sprinklered and inside our appetite."],
  ["Hollis Cabinet Works", "Cabinet maker, Lima OH", "Pike and Lowe", "Gareth Pike", "quote", "decline", 7_500_000, 1.6, 1, "u5", "The new spray booth passed inspection last week."],
  ["Coastline Fireworks", "Fireworks store, Erie PA", "Orchard Risk", "Tom Aldous", "decline", "decline", 2_100_000, 0.3, 1, "u2", "Our guide does not cover fireworks."],
  ["Norwood Dental Group", "Four clinics, Columbus OH", "Carrow Partners", "Nadia Osei", "quote", "quote", 4_400_000, 0.8, 0.05, "u2", "Low risk, with one small claim."],
];
async function seedEarlier(desk: number) {
  for (const [insured, kind, broker, contact, decision, recommended, value, firstAnswer, daysAgo, by, reason] of EARLIER) await tx(async (t) => {
    const u = USERS.find((x) => x.id === by)!, decided = workingDaysBefore(new Date(), daysAgo), received = workingDaysBefore(decided, firstAnswer);
    const [{ next }] = await t<{ next: string }>("select nextval('submission_numbers') as next"), id = `TF-${next}`;
    await t("insert into submissions (id, insured, subject, broker, contact, email, body, received_at, sample, status, first_response_at, desk) values ($1,$2,$3,$4,$5,'','',$6,$7,$8,$9,$10)", [id, insured, kind, broker, contact, received, EARLIER_SAMPLE, decision === "quote" ? "quoted" : "declined", decided, desk]);
    await append(t, id, SYSTEM, "received", `${contact} at ${broker} sent a submission`, { sample: "A short sample record with no documents behind it" }, received);
    await append(t, id, asActor(u), "decided", decision === "quote" ? "Approved to quote" : "Declined", { decision, reason, recommended, differs: decision !== recommended, value }, decided);
  });
}
export const EARLIER_SAMPLE = "earlier";

/**
 * The same documents need not be read twice. A saved run from the repository comes first, so starting over always gives the newest one.
 * Files without one take the read Gemini made on an earlier desk. The rules run again, and the record says where the read came from.
 */
async function carryOver(id: string, sample: string, desk: number, story: ReturnType<typeof storyDates>) {
  const { applySaved, savedFor } = await import("./agents/orchestrator");
  if (sample === FINISHED && (await savedFor(id))) return finishSample(id, story);
  if (await savedFor(id)) await applySaved(id, SYSTEM); else if (sampleMode() || !(await reuse(id, sample, desk))) return;
  await stageSample(id);
}
async function reuse(id: string, sample: string, desk: number): Promise<boolean> {
  const [old] = await q<{ id: string; finished_at: Date; result: RunResult }>("select s.id, r.finished_at, r.result from runs r join submissions s on s.id = r.submission_id where s.sample = $1 and s.desk < $2 and ($3::text is null or s.desk in (select n from desks where visitor = $3)) and r.version = 1 and r.status = 'done' order by s.desk desc limit 1", [sample, desk, await visitor()]);
  if (!old || !isLive(old.result)) return false;
  const print = async (x: string) => (await getDocs(x)).filter((d) => d.ref !== "D0").map((d) => d.sha256);
  const mine = await print(id), then = await print(old.id);
  if (mine.some((h, i) => h !== then[i])) return false;
  const result: RunResult = { ...old.result, checks: applyGuidelines({ ...old.result, today: new Date() }), guidelineVersion: GUIDELINE_VERSION };
  await tx(async (t) => {
    await t("insert into runs (id, submission_id, version, status, result, started_at, finished_at) values ($1,$2,1,'done',$3,$4,$4)", [randomUUID(), id, JSON.stringify(result), old.finished_at]);
    await t("update submissions set status = 'review', effective_date = $2 where id = $1", [id, bestFact(result.facts, "effective_date")?.norm || null]);
    await append(t, id, SYSTEM, "read_carried_over", `Used the agents' read of the same documents from ${new Date(old.finished_at).toISOString().slice(0, 10)}`, { from: old.id, stages: result.stages, checks: result.checks });
  });
  return true;
}
/** True when these results came from Gemini, and not from the written samples. */
export const isLive = (r: RunResult | null | undefined) => !!r?.stages.length && r.stages.every((x) => x.model !== "sample results");

async function setOut(desk: number) {
  await seedEarlier(desk);
  const metas = fs.readdirSync(SAMPLES).filter((d) => fs.existsSync(path.join(SAMPLES, d, "email.json"))).map(sampleMeta).sort((a, b) => b.receivedDaysAgo - a.receivedDaysAgo);
  const now = new Date(), done = metas.find((m) => m.slug === FINISHED), story = storyDates(now, done && lastRead(done.insured));
  // The numbers follow the order they arrived in. The rest does not depend on each other, so it is done side by side.
  const ids: [id: string, slug: string][] = [];
  for (const m of metas) ids.push([await createSubmission(m, sampleFiles(m.slug, m.files), SYSTEM, { receivedAt: m.slug === FINISHED ? story.arrived : workingDaysBefore(now, m.receivedDaysAgo), sample: m.slug, desk }), m.slug]);
  await Promise.all(ids.map(([id, slug]) => carryOver(id, slug, desk, story)));
}
async function seedShared(desk: number) {
  const claimed = await tx(async (t) => { await t("select pg_advisory_xact_lock(727003)"); return (await t("insert into prompts (hash, stage, body) values ($1, 'setup', '') on conflict do nothing returning hash", [desk === 1 ? "seeded" : `seeded-${desk}`])).length > 0; });
  if (claimed) await setOut(desk);
}
/** Each desk takes about half a megabyte, so an address has a limit too. It is high, because a whole office or a round of checks can share one address. */
export const DESKS_A_DAY = { visitor: 20, origin: 250 };
/** Sets out a desk for one visitor. It only counts once it is complete, so a visitor never sees half of one. */
async function seedOwn(who: string, again: boolean) {
  const from = await origin();
  for (const until = Date.now() + 60_000; ; ) {
    const n = await tx(async (t) => {
      await t("select pg_advisory_xact_lock(727003, hashtext($1))", [who]);
      const [c] = await t<{ done: number; making: number; recent: number; mine: number; near: number }>(`select (count(*) filter (where visitor = $1 and ready))::int as done, (count(*) filter (where visitor = $1 and not ready and made_at > now() - interval '60 seconds'))::int as making,
        (count(*) filter (where visitor = $1 and made_at > now() - interval '20 seconds'))::int as recent, (count(*) filter (where visitor = $1 and made_at > now() - interval '1 day'))::int as mine, (count(*) filter (where origin = $2 and made_at > now() - interval '1 day'))::int as near from desks where visitor = $1 or origin = $2`, [who, from]);
      if (!again && c.done) return 0;
      if (c.making) return again ? -2 : -1;
      if (again && c.recent) return -2;
      if (c.mine >= DESKS_A_DAY.visitor || c.near >= DESKS_A_DAY.origin) throw new UserError(again ? "The samples have been set out many times today. Carry on with this desk, or come back tomorrow." : "Too many new desks were opened from this network today. Open the link in a browser you have used for it before, or from another network.");
      return (await t<{ n: number }>("insert into desks (n, visitor, origin) values (nextval('desk_numbers'), $1, $2) returning n", [who, from]))[0].n;
    });
    if (!n) return;
    if (n === -2) throw new UserError("The samples were set out again a moment ago.");
    if (n > 0) {
      try { await setOut(n); } catch (e) { await q("delete from desks where n = $1", [n]).catch(() => {}); throw e; } // the next try starts at once
      await q("update desks set ready = true where n = $1", [n]); return;
    }
    if (Date.now() > until) throw new Error("The desk took too long to set out.");
    await new Promise((r) => setTimeout(r, 400));
  }
}
let seeded: Promise<void> | undefined;
/** Puts the sample inbox in place: once on a laptop, and once for each visitor on a public link. */
export async function ready(): Promise<void> {
  const who = await visitor();
  if (who) { if (!(await deskNow())) await seedOwn(who, false); return; }
  if (who === "") throw new Error("Nobody has been chosen to work as yet.");
  return (seeded ??= (async () => {
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from submissions");
    if (n === 0) await seedShared(1);
  })().catch((e) => { seeded = undefined; throw e; }));
}
/** Sets the samples out again on a new desk. Files and records from before stay in the database. */
export async function startOver() {
  const who = await visitor();
  if (who) return seedOwn(who, true);
  const [{ desk, fresh }] = await q<{ desk: number; fresh: boolean }>(`select coalesce(max(desk), 1) as desk, exists (select 1 from prompts where hash = 'seeded-' || (select max(desk) from submissions) and first_used > now() - interval '30 seconds') as fresh from submissions`);
  if (fresh) throw new UserError("The samples were set out again a moment ago.");
  await seedShared(desk + 1);
}

/* Acting. Every function checks the role and the state again, whatever the screen allowed. */

async function lock(t: Q, id: string) {
  const who = await visitor();
  const [s] = await t<Submission>(`select * from submissions where id = $1 and ${MINE} for update`, [id, who]);
  if (!s) throw new UserError("This submission no longer exists.");
  const [r] = await t<Run>("select * from runs where submission_id = $1 order by version desc limit 1", [id]);
  return { s, r };
}
const open = (s: Submission) => { if (isClosed(s.status)) throw new UserError("This submission has been decided. It can no longer be changed."); };
const canPrepare = (u: User) => { if (!MAY_PREPARE.includes(u.role)) throw new UserError("Your role can view submissions but not change them."); };
const settled = (r: Run | undefined): Run => {
  if (!r || r.status !== "done" || !r.result.recommendation) throw new UserError("The first read has not finished. Try again when it has.");
  if (r.stale) throw new UserError("Details have changed since the recommendation. Update it first.");
  return r;
};

/** A person corrects or adds a detail. The rules run again at once. The recommendation is marked out of date. */
export async function setFact(id: string, user: User, key: FactKey, location: number, value: string, reason: string) {
  canPrepare(user);
  const def = FACTS[key];
  if (!def) throw new UserError("Unknown detail.");
  const v = value.trim(), why = reason.trim();
  if (!v || v.length > 300) throw new UserError("Enter a value.");
  if (why.length < 5 || why.length > 500) throw new UserError("Say where this came from, for example a call with the broker.");
  const norm = cleanNorm(key, v);
  if (def.type !== "text" && !norm) throw new UserError({ number: "Enter a number.", money: "Enter an amount in dollars.", date: "Enter a date as YYYY-MM-DD.", yesno: "Enter yes or no.", sprinkler: "Enter full, partial or none.", zone: "Enter a flood zone, such as X or AE." }[def.type as Exclude<typeof def.type, "text">]);
  // However it was typed or picked, an amount is written one way: "$3,500,000".
  const said = def.type === "money" ? dollars(Number(norm)) : v;
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    open(s);
    if (!r || r.status !== "done") throw new UserError("The first read has not finished. Try again when it has.");
    const loc = def.perLocation ? Math.max(1, Math.trunc(location) || 1) : 0;
    const before = bestFact(r.result.facts, key, loc), confirmed = !!before && (def.type === "text" ? before.value.trim().toLowerCase() === v.toLowerCase() : before.norm === norm);
    const fact: Fact = { id: "", key, location: loc, value: said, norm: norm || v, doc: "", line: 0, quote: "", verified: true, enteredBy: { name: user.name, at: moment().toISOString(), reason: why, previous: before && plainValue(before), ...(confirmed ? { confirmed } : {}) } };
    // What the documents say stays in the file. The person's entry takes precedence over it.
    const kept = r.result.facts.filter((f) => !(f.enteredBy && f.key === key && f.location === loc));
    const n = Math.max(0, ...kept.filter((f) => f.id.startsWith("P")).map((f) => Number(f.id.slice(1)))) + 1;
    const facts = [...kept, { ...fact, id: `P${n}` }];
    const result: RunResult = { ...r.result, facts, checks: applyGuidelines({ ...r.result, facts, today: new Date() }), guidelineVersion: GUIDELINE_VERSION };
    await t("update runs set result = $2, stale = true where id = $1", [r.id, JSON.stringify(result)]);
    if (key === "effective_date") await t("update submissions set effective_date = $2 where id = $1", [id, norm]);
    await append(t, id, asActor(user), "detail_changed", `${confirmed ? "Confirmed" : before ? "Changed" : "Added"} ${def.label.toLowerCase()}${loc ? ` for ${placeName(facts, loc)}` : ""}: ${said}`, { key, location: loc, before: before ? plainValue(before) : null, after: said, ...(confirmed ? { confirmed } : {}), reason: why, checks: result.checks });
  });
}

/** Takes back a detail a person entered, up to the point the file is passed on. The documents' own values return. The record keeps both steps. */
export async function undoFact(id: string, user: User, key: FactKey, location: number) {
  canPrepare(user);
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    open(s);
    if (s.status !== "review" && s.status !== "broker") throw new UserError("This file has been passed on. Change the detail instead.");
    const was = r?.status === "done" ? r.result.facts.find((f) => f.enteredBy && f.key === key && f.location === location) : undefined;
    if (!r || !was) throw new UserError("There is nothing to undo.");
    const facts = r.result.facts.filter((f) => f !== was), result: RunResult = { ...r.result, facts, checks: applyGuidelines({ ...r.result, facts, today: new Date() }), guidelineVersion: GUIDELINE_VERSION };
    await t("update runs set result = $2, stale = true where id = $1", [r.id, JSON.stringify(result)]);
    if (key === "effective_date") await t("update submissions set effective_date = $2 where id = $1", [id, bestFact(facts, key)?.norm || null]);
    await append(t, id, asActor(user), "detail_undone", `Took back ${FACTS[key].label.toLowerCase()}${location ? ` for ${placeName(facts, location)}` : ""}: ${was.value}`, { key, location, before: was.value, after: bestFact(facts, key, location)?.value ?? null, checks: result.checks });
  });
}

/** A person corrects the amount of a claim or a premium. The old amount stays with it. */
export async function setAmount(id: string, user: User, itemId: string, value: string, reason: string) {
  canPrepare(user);
  const amount = Number(value.replace(/[$,\s]/g, "")), why = reason.trim();
  if (!value.trim() || !Number.isFinite(amount) || amount < 0) throw new UserError("Enter an amount in dollars.");
  if (why.length < 5 || why.length > 500) throw new UserError("Say where this came from, for example a call with the broker.");
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    open(s);
    if (!r || r.status !== "done") throw new UserError("The first read has not finished. Try again when it has.");
    const loss = r.result.losses.find((l) => l.id === itemId), prem = r.result.premiums.find((p) => p.id === itemId);
    if (!loss && !prem) throw new UserError("This amount is no longer in the file.");
    const was = loss ? loss.incurred : prem!.amount, by = { name: user.name, at: new Date().toISOString(), reason: why, previous: String((loss ?? prem)!.enteredBy?.previous ?? was), ...(was === amount ? { confirmed: true } : {}) };
    const losses = r.result.losses.map((l) => (l === loss ? { ...l, incurred: amount, enteredBy: by } : l)), premiums = r.result.premiums.map((p) => (p === prem ? { ...p, amount, enteredBy: by } : p));
    const result: RunResult = { ...r.result, losses, premiums, checks: applyGuidelines({ ...r.result, losses, premiums, today: new Date() }), guidelineVersion: GUIDELINE_VERSION };
    await t("update runs set result = $2, stale = true where id = $1", [r.id, JSON.stringify(result)]);
    await append(t, id, asActor(user), "detail_changed", `${was === amount ? "Confirmed" : "Changed"} ${loss ? `the claim of ${loss.date}` : `the premium for ${prem!.period}`}: $${amount.toLocaleString("en-US")}`, { item: itemId, label: loss ? `Claim, ${loss.date}` : `Premium, ${prem!.period}`, before: `$${was.toLocaleString("en-US")}`, after: `$${amount.toLocaleString("en-US")}`, ...(was === amount ? { confirmed: true } : {}), reason: why, checks: result.checks });
  });
}

/** The details an assistant used to key by hand. */
export function policyEntryFields(result: RunResult) {
  const v = (k: FactKey) => bestFact(result.facts, k)?.value ?? "";
  const tiv = totalInsuredValue(result.facts), ls = lossSummary(result.losses, result.premiums);
  const locs = [...new Set(result.facts.filter((f) => f.location > 0).map((f) => f.location))].sort((a, b) => a - b);
  const each = (k: FactKey) => locs.map((l) => bestFact(result.facts, k, l)?.value ?? "missing").join("; ");
  return {
    Insured: v("insured_name"), Business: v("business_description"), "Cover requested": v("coverage_requested"), "Cover starts": bestFact(result.facts, "effective_date")?.norm ?? "",
    "Insured value": tiv.used.length ? `$${tiv.total.toLocaleString("en-US")}${valueDisputed(result.facts) ? ", not confirmed" : ""}` : "", Addresses: each("address"), "Year built": each("year_built"), Sprinklers: each("sprinklers"),
    Claims: ls.years ? `${result.losses.length} in ${ls.years} years, $${ls.incurred.toLocaleString("en-US")}` : "",
  };
}
/** Exactly what goes to the policy system once a person has decided. The page shows this same object before it is sent. */
export function policyMessage(s: Submission, d: { decision: string; reason: string; by: string; at: string }, result: RunResult) {
  return { Submission: s.id, Decision: d.decision === "quote" ? "Quote" : "Decline", "Decided by": d.by, "Decided on": d.at.slice(0, 10), Reason: d.reason, Broker: `${s.contact}, ${s.broker}`, ...policyEntryFields(result), ...(d.decision === "quote" && result.recommendation?.conditions.length ? { "Suggested conditions": result.recommendation.conditions.join(" ") } : {}) } as Record<string, string>;
}
/** Simulated: there is no real policy system, so the entry is kept in a table of our own. */
export async function sendToPolicySystem(id: string, user: User) {
  canPrepare(user);
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    if (!isClosed(s.status)) throw new UserError("Only a decided submission can be sent.");
    const [e] = await t<{ idx: number; actor: string; at: string; payload: string }>("select idx, actor, at, payload from events where submission_id = $1 and type = 'decided' order by idx desc limit 1", [id]);
    if (!e || !r) throw new UserError("This sample record has no details behind it to send.");
    const [sent] = await t("select 1 from events where submission_id = $1 and type = 'sent_to_policy_system' and idx > $2", [id, e.idx]);
    if (sent) throw new UserError("This has already been sent.");
    const p = JSON.parse(e.payload), fields = policyMessage(s, { decision: p.decision, reason: p.reason, by: e.actor, at: e.at }, r.result), ref = s.entry_ref ?? `PS-${id.slice(3)}`;
    await t("insert into policy_entries (ref, submission_id, entered_by, fields, decision, decided_by, decided_at) values ($1,$2,$3,$4,$5,$6,$7) on conflict (ref) do update set fields = excluded.fields, entered_by = excluded.entered_by, entered_at = now(), decision = excluded.decision, decided_by = excluded.decided_by, decided_at = excluded.decided_at", [ref, id, user.name, JSON.stringify(fields), p.decision, e.actor, e.at]);
    await t("update submissions set entry_ref = $2 where id = $1", [id, ref]);
    await append(t, id, asActor(user), "sent_to_policy_system", `Sent the details to the policy system as ${ref} (simulated)`, { ref, fields, simulated: true });
  });
}

/** The assistant has checked the details. The file goes to an underwriter. */
export async function passToUnderwriter(id: string, user: User) {
  canPrepare(user);
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    open(s);
    const run = settled(r), skipped = run.result.recommendation!.action === "ask_broker";
    if (s.status !== "review" && s.status !== "broker") throw new UserError("This submission is already with an underwriter.");
    await t("update submissions set status = 'underwriter' where id = $1", [id]);
    await append(t, id, asActor(user), "passed_on", `Checked the details and passed it to ${USERS.find((u) => u.role === "underwriter")!.name}${skipped ? ". The agents suggested asking the broker first" : ""}`, { version: run.version, ...(skipped ? { suggested: "ask_broker", differs: true } : {}) });
  });
}
/** Undoes a pass, for as long as nobody has decided. */
export async function takeBack(id: string, user: User) {
  if (user.role !== "assistant") throw new UserError("Only an assistant can take a file back.");
  await tx(async (t) => {
    const { s } = await lock(t, id);
    if (s.status !== "underwriter") throw new UserError("This file has moved on. It can no longer be taken back.");
    await t("update submissions set status = 'review' where id = $1", [id]);
    await append(t, id, asActor(user), "taken_back", "Took the file back before a decision");
  });
}
/** A nudge to whoever holds the file. They see it on their own Home. */
export async function remind(id: string, user: User) {
  await tx(async (t) => {
    const { s } = await lock(t, id);
    open(s);
    const to = USERS.find((u) => u.role === (s.status === "escalated" ? "chief" : s.status === "referred" ? "senior" : s.status === "underwriter" ? "underwriter" : "assistant"))!;
    if (s.status === "broker" || to.id === user.id) throw new UserError("There is nobody to remind about this one.");
    await append(t, id, asActor(user), "reminded", `Reminded ${to.name}`, { to: to.name });
  });
}
export async function markRead(id: string, user: User) {
  if (user.role !== "compliance") throw new UserError("Only the compliance lead marks records as read.");
  await tx(async (t) => {
    const { s } = await lock(t, id);
    if (!isClosed(s.status)) throw new UserError("There is no decision to read yet.");
    await append(t, id, asActor(user), "record_read", "Read the record");
  });
}

export async function askBroker(id: string, user: User, subject: string, body: string) {
  canPrepare(user);
  const m = { subject: subject.trim(), body: body.trim() };
  if (!m.subject || m.body.length < 20) throw new UserError("Write a subject and a message before sending.");
  if (m.subject.length > 200 || m.body.length > 6000) throw new UserError("The message is too long.");
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    open(s);
    if (!r || r.status === "running") throw new UserError("The first read has not finished. Try again when it has.");
    await t("update submissions set status = 'broker', first_response_at = coalesce(first_response_at, now()) where id = $1", [id]);
    const draft = r.result.recommendation?.broker_email, act = r.status === "done" && !r.stale ? r.result.recommendation?.action : undefined, against = act !== "ask_broker" ? act : undefined;
    await append(t, id, asActor(user), "broker_asked", `Asked ${s.contact} at ${s.broker} for more information${against ? `. The agents suggested: ${ACTION_LABEL[against].toLowerCase()}` : ""}`, { ...(against ? { suggested: against, differs: true } : {}), to: s.email, ...m, edited: !draft || draft.body.trim() !== m.body || draft.subject.trim() !== m.subject, delivery: "stand-in, no email left the product" });
  });
}

/** New evidence. Returns once stored. The caller starts a new read. */
export async function addReply(id: string, user: User, body: string, uploads: Upload[]) {
  canPrepare(user);
  if (!body.trim() && !uploads.length) throw new UserError("Paste the reply or add a file.");
  const files = await parseUploads(uploads);
  if (body.trim()) { const bytes = Buffer.from(body.trim()); files.unshift({ filename: "Broker's reply", bytes, lines: await readLines("reply.txt", bytes) }); }
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    open(s);
    if (r?.status === "running" && (await t(`select 1 from runs where id = $1 and not (${QUIET})`, [r.id])).length) throw new UserError("The agents are still reading. Add the reply when they finish.");
    const added = await addDocs(t, id, files, asActor(user));
    await t("update submissions set status = 'review' where id = $1", [id]);
    if (r) await t("update runs set stale = true where id = $1", [r.id]);
    await append(t, id, asActor(user), "reply_added", `Added ${files.length} new ${files.length === 1 ? "document" : "documents"} from ${s.broker}`, { documents: added });
  });
}
/** For visitors who bring no files: the broker's email and three documents from samples/to-add, added as if a person had dropped them in. */
const TRY = { slug: "alder-creek-brewing", broker: "Carrow Partners", name: "Alder Creek Brewing" };
export async function addTrySample(user: User): Promise<{ id: string; there: boolean }> {
  canPrepare(user);
  const at = path.join(SAMPLES, "to-add", TRY.slug), files = fs.readdirSync(at).filter((f) => /\.(pdf|xlsx|csv)$/.test(f)).sort().map((f) => ({ filename: f, bytes: fs.readFileSync(path.join(at, f)) }));
  const [first] = files, there = await q<{ id: string }>("select s.id from submissions s join documents d on d.submission_id = s.id where s.desk = $1 and s.status not in ('quoted','declined') and d.sha256 = $2 order by s.received_at desc limit 1", [await deskNow(), sha256(first.bytes)]);
  if (there.length) return { id: there[0].id, there: true };
  const mail = fs.readFileSync(path.join(at, "1_broker_email.eml"), "utf8").replace(/\r/g, ""), cut = mail.indexOf("\n\n"), head = (k: string) => new RegExp(`^${k}: *(.+)$`, "m").exec(mail.slice(0, cut))![1].trim(), [, contact, email] = /^(.*?) <(.+)>$/.exec(head("From"))!;
  // A form sends its line ends as CRLF, so this is the same email as one that was dropped in.
  const id = await createSubmission({ insured: TRY.name, subject: head("Subject"), broker: TRY.broker, contact, email, body: mail.slice(cut).trim().replace(/\n/g, "\r\n") }, files, asActor(user));
  return { id, there: false };
}
/** The fictional broker's own reply to one of the files for trying out, when its finished read is in the repository. */
export function sampleReplyFor(docs: DocRow[]): Upload[] | undefined {
  const later = repliedIn(docs), first = docs.filter((d) => !later.includes(d.ref)), dir = path.join(SAMPLES, "to-add");
  if (!first.length || !fs.existsSync(dir)) return;
  for (const slug of fs.readdirSync(dir)) {
    const at = path.join(dir, slug, "reply"); if (!fs.existsSync(at)) continue;
    const names = fs.readdirSync(at).sort(), text = names.find((n) => n === "reply.txt"); if (!text) continue;
    // A form sends its line ends as CRLF, so the text has to match what a person would have pasted.
    const files = [{ filename: "Broker's reply", bytes: Buffer.from(fs.readFileSync(path.join(at, text), "utf8").trim().replace(/\r?\n/g, "\r\n")) }, ...names.filter((n) => n !== text).map((n) => ({ filename: n, bytes: fs.readFileSync(path.join(at, n)) }))];
    if (findSaved([...first, ...files.map((f, i) => ({ ref: `D${first.length + i}`, sha256: sha256(f.bytes) }))])) return files;
  }
}
/** Documents from a reply that no finished read covers. */
export const unreadReply = (docs: DocRow[], read: string[] | undefined) => repliedIn(docs).filter((r) => !read?.includes(r));
/** Puts the sample reply in place of one that could not be read. The person's own reply is set aside, not deleted. */
export async function useSampleReply(id: string, user: User) {
  canPrepare(user);
  const s = await getSubmission(id), docs = await getDocs(id), files = sampleReplyFor(docs);
  if (!s || !files) throw new UserError("There is no sample reply for this submission.");
  const mine = repliedIn(docs);
  if (mine.length) await tx(async (t) => {
    const { s: now, r } = await lock(t, id);
    open(now);
    if (!r || r.status === "running") throw new UserError("The agents are still reading. Try again when they finish.");
    if ((await t("select 1 from runs where submission_id = $1 and status = 'done' and result->'read' ?| $2::text[]", [id, mine])).length) throw new UserError("This reply has been read, so it stays on the file.");
    // An earlier reference is free again for the reply that takes its place.
    await t("update documents set aside = now(), ref = ref || '-' || id where submission_id = $1 and ref = any($2::text[]) and aside is null", [id, mine]);
    await append(t, id, asActor(user), "reply_set_aside", "Set the reply aside unread, to use the sample reply instead", { documents: docs.filter((d) => mine.includes(d.ref)).map(({ ref, filename, sha256 }) => ({ ref, filename, sha256 })) });
  });
  await addReply(id, user, files[0].bytes.toString("utf8"), files.slice(1));
}
export async function addSampleReply(id: string, user: User) {
  const s = await getSubmission(id), m = s?.sample ? sampleMeta(s.sample) : undefined;
  if (!m?.reply) throw new UserError("There is no sample reply for this submission.");
  await addReply(id, user, m.reply.body, sampleFiles(m.slug, m.reply.files, "reply"));
}

/** When the agents suggest a referral and the file has been referred, the suggestion has been followed, whichever way they decide. */
export const differs = (suggested: string, d: Decision, by: User) => suggested !== d && !(suggested === "refer" && (by.role === "senior" || by.role === "chief"));
const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\b(inc|llc|ltd|lp|co|company|corp)\b/g, "").replace(/\s+/g, " ").trim();
/** Other open files for the same business from a different broker. */
export const twinsOf = <T extends Pick<Submission, "id" | "insured" | "broker" | "status">>(s: Pick<Submission, "id" | "insured" | "broker">, all: T[]) => all.filter((o) => o.id !== s.id && !isClosed(o.status) && o.broker !== s.broker && plain(o.insured) === plain(s.insured));

/** Why this person cannot choose this decision right now. Undefined when they can. */
export function whyNot(d: Decision, user: User, s: Pick<Submission, "status">, result: RunResult, twins = 0): string | undefined {
  if (!MAY_DECIDE[user.role].includes(d)) return d === "refer" ? "You have the highest authority." : "Your role cannot decide.";
  const above = user.role === "senior" || user.role === "chief";
  if (s.status === "escalated" && user.role !== "chief") return "This is with the Chief Underwriting Officer.";
  if (s.status === "referred" && !above) return "This is with the senior underwriter.";
  if (d === "quote" && valueDisputed(result.facts)) return "The insured value is not confirmed. The broker has to say which is right first.";
  if (d === "quote" && above && valueInDoubt(result.facts)) return "The insured value is not settled. Check it against the documents first.";
  if (d === "quote" && user.role === "senior" && totalInsuredValue(result.facts).total > LIMITS.seniorTiv) return "The insured value is above your limit. You can refer it.";
  if (d === "quote" && twins && !above) return "Another broker sent this business too. You can refer it.";
  if (d === "quote" && !above && !allowedActions(result.checks).includes("quote")) {
    const loose = unmatchedFacts(result.facts).length, rest = result.checks.filter((c) => c.result !== "pass" && c.result !== "unmatched");
    if (loose && !rest.length) return `${loose === 1 ? "One value has" : `${loose} values have`} to be checked against the documents first.`;
    const names = (of: (c: RunResult["checks"][number]) => boolean) => [...new Set(result.checks.filter(of).map((c) => c.title.toLowerCase()))], no = names((c) => c.result === "decline");
    if (no.length) return `Our guide declines this because of ${list(no)}. You can decline it, or refer it.`;
    // Said as a person would: what is over the limit, what the guide refers, and what is still open.
    const total = totalInsuredValue(result.facts).total, big = total > LIMITS.underwriterTiv, refers = names((c) => c.result === "refer" && c.id !== "G-02"), left = names((c) => c.result !== "refer" && c.result !== "pass");
    const above = [...(big ? [`the insured value is ${short(total)} and your limit is ${short(LIMITS.underwriterTiv)}`] : []), ...(refers.length ? [`our guide refers it for ${list(refers)}`] : [])];
    return `${above.length ? `Above your authority: ${above.join(", and ")}. ` : ""}${left.length ? `Still to settle: ${list(left)}. ` : ""}You can refer it.`;
  }
}

export async function decide(id: string, user: User, d: Decision, reason: string, version: number) {
  const why = reason.trim();
  if (!["quote", "decline", "refer"].includes(d)) throw new UserError("Choose quote, decline or refer.");
  if (why.length < 15) throw new UserError("Give your reason in a sentence. It goes on the record.");
  if (why.length > 2000) throw new UserError("Keep the reason under 2,000 characters.");
  await tx(async (t) => {
    const { s, r } = await lock(t, id);
    open(s);
    const run = settled(r);
    if (run.version !== version) throw new UserError("New information arrived while you were reading. Check it, then decide.");
    if (s.status !== "underwriter" && s.status !== "referred" && s.status !== "escalated") throw new UserError("An assistant still needs to check this file.");
    const blocked = whyNot(d, user, s, run.result, twinsOf(s, await t<Submission>("select * from submissions where id <> $1 and desk = $2", [id, s.desk])).length);
    if (blocked) throw new UserError(blocked);
    const rec = run.result.recommendation!;
    const to = refersTo(user.role, totalInsuredValue(run.result.facts).total), status: Status = d === "quote" ? "quoted" : d === "decline" ? "declined" : to.role === "chief" ? "escalated" : "referred";
    await t("update submissions set status = $2, first_response_at = case when $3 then coalesce(first_response_at, now()) else first_response_at end where id = $1", [id, status, d !== "refer"]);
    const docs = await t<{ ref: string; filename: string; sha256: string }>("select ref, filename, sha256 from documents where submission_id = $1 and aside is null order by added_at, ref", [id]);
    // The decision carries a full copy of what the person had in front of them.
    await append(t, id, asActor(user), "decided", `${{ quote: "Approved to quote", decline: "Declined", refer: `Referred to ${to.name}, ${to.role === "chief" ? "Chief Underwriting Officer" : "senior underwriter"}` }[d]}`, {
      decision: d, reason: why, recommended: rec.action, differs: differs(rec.action, d, user), value: totalInsuredValue(run.result.facts).total, suggestion: rec.headline, seen: { version: run.version, guidelineVersion: run.result.guidelineVersion, documents: docs, result: run.result },
    });
  });
}

/** Puts a decided file back on the desk of the person who decided it, or of the Chief Underwriting Officer. Nothing already on the record changes. */
export const mayReopen = (user: User, decidedBy: string | undefined) => user.role === "chief" || ((user.role === "underwriter" || user.role === "senior") && decidedBy === user.name);
export async function reopen(id: string, user: User, reason: string) {
  const why = reason.trim();
  if (why.length < 15 || why.length > 2000) throw new UserError("Give your reason in a sentence. It goes on the record.");
  await tx(async (t) => {
    const { s } = await lock(t, id);
    if (!isClosed(s.status)) throw new UserError("This file is already open.");
    const [last] = await t<{ actor: string }>("select actor from events where submission_id = $1 and type = 'decided' order by idx desc limit 1", [id]);
    if (!mayReopen(user, last?.actor)) throw new UserError("Only the person who decided, or the Chief Underwriting Officer, can reopen this.");
    await t("update submissions set status = $2 where id = $1", [id, user.role === "chief" ? "escalated" : user.role === "senior" ? "referred" : "underwriter"]);
    await append(t, id, asActor(user), "reopened", "Reopened the file", { reason: why, was: s.status });
  });
}

export async function takeFile(id: string, user: User) {
  canPrepare(user);
  await tx(async (t) => {
    const { s } = await lock(t, id);
    open(s);
    if (s.owner_id === user.id) return;
    await t("update submissions set owner_id = $2 where id = $1", [id, user.id]);
    await append(t, id, asActor(user), "taken", "Took the file");
  });
}
export { ACTION_LABEL };
