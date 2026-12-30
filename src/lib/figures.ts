/**
 * Every number the product shows about the desk is worked out here, once, from what is stored.
 * Home, Submissions, Decision records, Reports and Intelligence all read from this file, so they cannot disagree.
 */
import { USERS, type Action, type AgentName, type Decision, type RunResult } from "./domain";
import { SHUT, withUnderwriter, thisWeek, type Me } from "./filters";
import { sampleMode } from "./gemini";
import { GUIDELINES, conflictsIn, missingFacts } from "./guidelines";
import { workingDays } from "./priority";
import { isLive, policyMessage, type ListRow } from "./submissions";
import { cap, gapsOf, noun, type Row } from "./view";

const [MAYA, ROB, INGRID] = USERS, NOBODY: Me = { id: "", name: "", role: "compliance" };
export type Ev = { id: string; at: string; actor: string; type: string; p: any };
export type Decided = Row & { decided: NonNullable<Row["decided"]> };
export type Counted<T = object> = { r: Row; n: number } & T;
/** Where a read came from. Times are only shown for reads Gemini really made. */
export type ReadKind = "live" | "saved" | "sample";
export type Read = { r: Row; result: RunResult; at: string; secs: number | null; kind: ReadKind; points: number };

export const total = (rows: Row[]) => rows.reduce((n, r) => n + r.value, 0);
export const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const kindOfRead = (r: RunResult): ReadKind => (!isLive(r) ? "sample" : r.saved ? "saved" : "live");
export const secondsOf = (r: RunResult) => r.stages.reduce((n, x) => n + x.ms, 0) / 1000;
/** Gaps and disagreements in the documents, and the points the agents raised. */
const pointsIn = (r: RunResult) => gapsOf(r).n + r.findings.filter((f) => f.severity !== "info").length;

/** What the agents did on this desk. live is false while the results are the written samples. */
export function agentWork(subs: ListRow[]) {
  const done = subs.filter((s) => s.run_status === "done" && s.result), live = done.length > 0 && done.every((s) => isLive(s.result));
  return { done, live, documents: done.reduce((n, s) => n + s.docs, 0), average: mean(done.filter((s) => isLive(s.result)).map((s) => secondsOf(s.result!))), mixed: !live && !sampleMode() && done.length > 0 };
}

export function figures(subs: ListRow[], rows: Row[], events: Ev[], now = new Date()) {
  const find = new Map(rows.map((r) => [r.id, r])), sub = new Map(subs.map((s) => [s.id, s]));
  const open = rows.filter((r) => !r.decided), decided = rows.filter((r): r is Decided => !!r.decided), week = decided.filter((r) => thisWeek(r.decided.at, now.getTime()));
  const late = open.filter((r) => r.late), held = (id: string) => open.filter((r) => r.holder === id);

  /* First answers: a decision, or an email that asks the broker for what is missing. */
  const answers = rows.flatMap((r) => (r.firstAnswer !== null && thisWeek(r.answeredAt, now.getTime()) ? [{ r, days: r.firstAnswer }] : [])), average = mean(answers.map((a) => a.days)), inTime = answers.filter((a) => +a.days.toFixed(1) <= 1);

  /* People and the agents */
  const against = week.filter((r) => r.decided.differs), matched = week.filter((r) => !r.decided.differs);
  const deciders = [ROB, INGRID].map((u) => ({ user: u, rows: week.filter((r) => r.decided.by === u.name) })).filter((x) => x.rows.length);

  /* Where the insured value ended up, or is now */
  const outcomes = [
    { key: "quoted", label: "Quoted", rows: decided.filter((r) => r.decided.act === "quote") as Row[] }, { key: "declined", label: "Declined", rows: decided.filter((r) => r.decided.act === "decline") as Row[] },
    { key: "referred", label: `Referred to ${INGRID.name}`, rows: held(INGRID.id) }, { key: "rob", label: `With ${ROB.name}`, rows: held(ROB.id) }, { key: "broker", label: "With brokers", rows: held("broker") }, { key: "maya", label: "Being prepared", rows: held(MAYA.id) },
  ].map((o) => ({ ...o, value: total(o.rows) }));

  /* Every decline and referral, with the person's own reason and the rules behind it */
  const turned = events.filter((e) => e.type === "decided" && e.p.decision !== "quote").flatMap((e) => {
    const r = find.get(e.id), seen = e.p.seen?.result as RunResult | undefined;
    return r ? [{ r, act: e.p.decision as Decision, by: e.actor, at: e.at, reason: String(e.p.reason ?? ""), suggested: e.p.recommended as Action, rules: [...new Set((seen?.checks ?? []).filter((c) => c.result === "refer" || c.result === "decline").map((c) => c.id))].map((id) => ({ id, title: GUIDELINES.find((g) => g.id === id)?.title ?? id })) }] : [];
  }).sort((a, b) => b.at.localeCompare(a.at));

  /* What stands in the way, across open submissions that have been read */
  const read = open.flatMap((r) => { const s = sub.get(r.id)!; return s.run_status === "done" && s.result ? [{ r, result: s.result }] : []; });
  const tally = (pick: (x: RunResult) => string[]) => { const m = new Map<string, Row[]>(); for (const x of read) for (const k of new Set(pick(x.result))) m.set(k, [...(m.get(k) ?? []), x.r]); return [...m].map(([label, list]) => ({ label, rows: list })).sort((a, b) => b.rows.length - a.rows.length || a.label.localeCompare(b.label)); };
  const missing = tally((x) => [...missingFacts(x.facts).map((m) => cap(noun(m.key))), ...conflictsIn(x.facts).map((c) => `${cap(noun(c.key))}, where documents disagree`), ...(x.checks.some((c) => c.id === "G-07" && c.result === "missing") && !missingFacts(x.facts).some((m) => m.key === "loss_run_valued") ? ["Enough recent claims history"] : []), ...(x.unreadable?.length ? ["A file that can’t be read"] : [])]);
  const rules = tally((x) => x.checks.filter((c) => c.result === "refer" || c.result === "decline").map((c) => c.title));

  /* Brokers: what they sent, and how long they took to answer our questions */
  const asked = events.filter((e) => e.type === "broker_asked").flatMap((e) => {
    const r = find.get(e.id), back = events.filter((x) => x.type === "reply_added" && x.id === e.id && x.at > e.at).sort((a, b) => a.at.localeCompare(b.at))[0];
    return r ? [{ r, by: e.actor, at: e.at, days: back ? workingDays(new Date(e.at), new Date(back.at)) : null, soFar: workingDays(new Date(e.at), now) }] : [];
  }).sort((a, b) => b.at.localeCompare(a.at));
  const replied = asked.filter((a) => a.days !== null) as (typeof asked[number] & { days: number })[];
  const brokers = [...new Set(rows.map((r) => r.broker))].map((name) => {
    const mine = rows.filter((r) => r.broker === name), emails = asked.filter((a) => a.r.broker === name);
    return { name, rows: mine, short: mine.filter((r) => r.gap.n > 0 || r.asks || r.settle || emails.some((a) => a.r.id === r.id)), asked: emails, reply: mean(replied.filter((a) => a.r.broker === name).map((a) => a.days)) };
  }).sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name));

  /* The policy system: the newest entry for each submission, and the decisions that nobody has sent on yet */
  const newest = (type: string, id: string) => events.findLast((e) => e.type === type && e.id === id), real = decided.filter((r) => !r.decided.earlier && sub.get(r.id)?.result);
  const upToDate = (id: string) => { const sent = newest("sent_to_policy_system", id), d = newest("decided", id); return !!sent && !!d && events.indexOf(sent) > events.indexOf(d); };
  const policy = {
    sent: rows.flatMap((r) => { const e = newest("sent_to_policy_system", r.id); return e ? [{ r, at: e.at, by: e.actor, ref: String(e.p.ref), fields: e.p.fields as Record<string, string>, reopened: !r.decided || !upToDate(r.id) }] : []; }).sort((a, b) => b.at.localeCompare(a.at)),
    waiting: real.filter((r) => !upToDate(r.id)).map((r) => ({ r, before: newest("sent_to_policy_system", r.id)?.p.ref as string | undefined, missing: Object.entries(policyMessage(sub.get(r.id)!, { decision: r.decided.act, reason: r.decided.reason, by: r.decided.by, at: r.decided.at }, sub.get(r.id)!.result!)).filter(([k, v]) => k !== "Reason" && k !== "Suggested conditions" && (!v || /\bmissing\b/.test(v))).map(([k]) => k) })),
    short: decided.filter((r) => !real.includes(r)),
  };

  /* The agents */
  const work = agentWork(subs), done = work.done.map((s) => ({ r: find.get(s.id)!, result: s.result! })), all = <T>(f: (x: RunResult) => T[]) => done.flatMap((x) => f(x.result));
  const reads: Read[] = work.done.map((s): Read => ({ r: find.get(s.id)!, result: s.result!, at: s.result!.saved?.readAt ?? new Date(s.run_finished ?? s.run_started ?? s.received_at).toISOString(), secs: isLive(s.result) ? secondsOf(s.result!) : null, kind: kindOfRead(s.result!), points: pointsIn(s.result!) })).sort((a, b) => b.at.localeCompare(a.at) || a.r.insured.localeCompare(b.r.insured));
  const points = (set: Row[]) => reads.filter((x) => x.points && set.some((r) => r.id === x.r.id)).map((x): Counted => ({ r: x.r, n: x.points })).sort((a, b) => b.n - a.n);
  const stage = (name: AgentName) => { const s = done.filter((x) => isLive(x.result)).flatMap((x) => x.result.stages.filter((y) => y.name === name)); return { secs: mean(s.map((x) => x.ms / 1000)), models: [...new Set(s.map((x) => x.model))] }; };
  const values = all((x) => x.facts.filter((f) => !f.enteredBy)), entered = done.flatMap(({ r, result: x }) => [...x.facts, ...x.losses, ...x.premiums].flatMap((f) => (f.enteredBy ? [{ r, by: f.enteredBy }] : [])));
  return {
    now, open, decided, week, late, held, value: total(open), answers, average, inTime, against, matched, deciders, outcomes, turned, missing, rules, asked, replied, reply: mean(replied.map((a) => a.days)), brokers, policy, unread: decided.filter((r) => SHUT.read[1](r, NOBODY)), work, reads, points, withUnderwriters: open.filter(withUnderwriter),
    team: {
      intake: { ...stage("intake"), values: values.length, matched: values.filter((f) => f.verified).length, changed: entered.filter((e) => e.by.previous !== undefined), added: entered.filter((e) => e.by.previous === undefined) },
      guide: { applied: all((x) => x.checks).length, flagged: all((x) => x.checks.filter((c) => c.result !== "pass")).length },
      verification: { ...stage("verification"), records: all((x) => x.records).length, findings: all((x) => x.findings).length }, risk: { ...stage("risk"), factors: all((x) => x.risk.factors).length },
      triage: { ...stage("triage"), suggestions: done.filter((x) => x.result.recommendation).length, overruled: done.filter((x) => x.result.recommendation?.adjusted).length },
    },
  };
}
export type Figures = ReturnType<typeof figures>;
