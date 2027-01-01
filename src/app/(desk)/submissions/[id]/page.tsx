import { NAME } from "@/lib/copy";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { FileView, type FileProps } from "@/components/file-view";
import { Top } from "@/components/top";
import { requireUser } from "@/lib/auth";
import { whatChanged } from "@/lib/changes";
import { getDesk, hasReply } from "@/lib/desk";
import { MAY_PREPARE, isClosed, type Decision } from "@/lib/domain";
import { canGoOn, getRuns, savedFor } from "@/lib/agents/orchestrator";
import { inPlaces, longDate } from "@/lib/schedule";
import { DayError, usedUpToday } from "@/lib/limits";
import { sampleMode } from "@/lib/gemini";
import { conflictsIn, guidelineHit, lossSummary, missingFacts, refersTo, totalGap, totalInsuredValue, unmatchedFacts } from "@/lib/guidelines";
import { when } from "@/lib/priority";
import { getAside, sampleReplyFor, unreadReply, getDocs, getEarlierResult, getRecord, getRun, getSubmission, isLive, listSubmissions, mayReopen, policyMessage, twinsOf, whyNot } from "@/lib/submissions";
import { docWords } from "@/lib/words";
import { wayToQuote } from "@/lib/barriers";
import { guideRows, tabName, toRow } from "@/lib/view";
import { hazardFor } from "@/standins/policy-system";

type Params = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; src?: string; send?: string; go?: string }> };
export async function generateMetadata({ params }: Params) { return { title: (await getSubmission((await params).id))?.insured || "Submission" }; }

export default async function Page({ params, searchParams }: Params) {
  const user = await requireUser(), { id } = await params, { tab, src, send, go } = await searchParams, desk = await getDesk(), s = desk.subs.find((x) => x.id === id);
  if (!s) notFound();
  const [docs, run, record, aside] = await Promise.all([getDocs(id), getRun(id), getRecord(id), getAside(id)]), result = run?.result ?? null, facts = result?.facts ?? [], row = toRow(s, desk.subs, desk.now);
  // Nobody has to watch a slow read when there is a finished one of the same files.
  const slow = run?.status === "running" && Date.now() - +new Date(run.started_at) > 20_000;
  const saved = !run || run.status === "failed" || slow ? await savedFor(id) : undefined;
  const p = record.events.map((e) => ({ ...e, p: JSON.parse(e.payload) })), name = (ref: string) => tabName(docs.find((d) => d.ref === ref)?.filename ?? ref, row.first);
  const known = new Set((result?.records ?? []).map((r) => r.ref));
  const hazards = facts.filter((f) => f.key === "address").flatMap((f) => { const h = hazardFor(f.value); return h && !known.has(h.ref) && known.add(h.ref) ? [{ ref: h.ref, kind: "hazard" as const, title: h.address, body: `Flood zone ${h.flood_zone}. Fire protection class ${h.fire_protection_class}, where 1 is best and 10 is worst.` }] : []; });
  const cited = [...new Set([...(result?.findings ?? []), ...(result?.recommendation?.reasons ?? []), ...(result?.recommendation?.counterpoints ?? []), ...(result?.risk.factors ?? [])].flatMap((x) => x.sources))].flatMap((g) => guidelineHit(g) ?? []).filter((g) => !known.has(g.ref));
  const decisions = p.filter((e) => e.type === "decided"), last = decisions.at(-1), closed = isClosed(s.status), sent = p.findLast((e) => e.type === "sent_to_policy_system"), sentNow = sent && last && sent.idx > last.idx ? sent : undefined;
  const earlier = run && run.version > 1 && run.status === "done" && !run.stale ? await getEarlierResult(id, run.version) : undefined, twins = closed ? [] : twinsOf(s, desk.subs);
  const files = (list: { ref: string; filename: string }[]) => (list ?? []).filter((d) => !/^Broker's /.test(d.filename)).map((d) => ({ ref: d.ref, name: d.filename }));
  const unread = unreadReply(docs, result?.read).length > 0, edited = [...facts, ...(result?.losses ?? []), ...(result?.premiums ?? [])].some((x) => x.enteredBy);
  // The sample reply is offered while the broker's answer is awaited, or when one is here that nothing could read. Someone's correction would be lost, so then it is not.
  const swap = !closed && !edited && run?.status !== "running" && (s.status === "broker" || unread) && !!sampleReplyFor(docs);
  const gap = totalGap(facts), props: FileProps = {
    row, me: { id: user.id, name: user.name, role: user.role }, start: { tab: tab === "emails" || tab === "record" ? tab : "overview", src, send: !!send, settle: go === "settle" ? randomUUID() : undefined },
    docs: docs.map(({ id: key, ref, filename, lines }) => ({ id: key, ref, filename, lines, name: name(ref) })),
    run: run ? { version: run.version, status: run.status, stage: run.stage, stale: run.stale, error: run.error, note: run.note } : null, goOn: !!run && (run.status === "failed" || run.stale) && !!canGoOn(await getRuns(id), docs), again: !closed && run?.status === "done" && !sampleMode() && MAY_PREPARE.includes(user.role), noKey: !run && sampleMode() && !s.sample, live: isLive(result), result, saved: saved ? longDate(saved.readAt.slice(0, 10)) : null,
    records: [...(result?.records ?? []), ...hazards, ...cited], conflicts: conflictsIn(facts), missing: facts.length ? missingFacts(facts) : [], check: unmatchedFacts(facts), way: result && run?.status === "done" && !run.stale ? wayToQuote(result, row.broker) : null, guide: result ? guideRows(result, (ref) => docWords(docs, ref, row.first)) : [],
    totals: { value: totalInsuredValue(facts).total, ...lossSummary(result?.losses ?? [], result?.premiums ?? []) }, changes: earlier && result ? whatChanged(earlier, result) : [], twins: twins.map((t) => ({ id: t.id, broker: t.broker })),
    refer: (({ id, name }) => ({ id, name }))(refersTo(user.role === "senior" ? "senior" : "underwriter", totalInsuredValue(facts).total)), gap: gap && { stated: gap.stated, sum: gap.sum, doc: gap.fact.doc, line: gap.fact.line, quote: gap.fact.quote },
    blocked: Object.fromEntries((["quote", "decline", "refer"] as Decision[]).map((d) => [d, result ? (whyNot(d, user, s, result, twins.length) ?? null) : null])) as FileProps["blocked"],
    mail: p.flatMap((e): FileProps["mail"] => e.type === "received" ? [{ who: `${s.contact}, ${s.broker}`, at: when(e.at), subject: s.subject, body: s.body, files: files(e.p.documents) }]
      : e.type === "broker_asked" ? [{ who: `${e.actor} to ${s.contact}`, at: when(e.at), subject: e.p.subject, body: e.p.body, files: [] }]
      : e.type === "reply_added" ? [{ who: `${s.contact}, ${s.broker}`, at: when(e.at), subject: "", body: (e.p.documents ?? []).filter((d: { filename: string }) => d.filename === "Broker's reply").map((d: { ref: string; sha256: string }) => [...docs, ...aside].find((x) => x.sha256 === d.sha256 && x.ref.split("-")[0] === d.ref)?.lines.map((l) => l.text).join("\n\n")).join("\n"), files: files((e.p.documents ?? []).filter((d: { ref: string; sha256: string }) => docs.some((x) => x.ref === d.ref && x.sha256 === d.sha256))) }]
      : e.type === "reply_set_aside" ? [{ who: e.actor, at: when(e.at), subject: "", body: `${e.summary}.`, files: [] }] : []),
    log: p.filter((e) => e.type !== "looked_up").map((e) => ({ at: when(e.at), who: e.role === "system" ? NAME : e.actor, what: inPlaces(e.summary, facts), why: e.p.reason ?? "", before: e.type === "detail_changed" && e.p.before && !e.p.confirmed ? String(e.p.before) : "" })),
    referral: (s.status === "referred" || s.status === "escalated") && last ? { by: last.actor, reason: last.p.reason } : null, sampleReply: s.status === "broker" && hasReply(s) && !s.replied_at, unread, swap, out: !sampleMode() && (await usedUpToday()) ? new DayError().message : null,
    decided: closed && last ? { by: last.actor, reason: last.p.reason, act: last.p.decision } : null, reopen: closed && mayReopen(user, last?.actor),
    send: closed && last && result && MAY_PREPARE.includes(user.role) ? { fields: policyMessage(s, { decision: last.p.decision, reason: last.p.reason, by: last.actor, at: last.at }, result) } : null, sent: sentNow ? { ref: sentNow.p.ref, by: sentNow.actor, at: when(sentNow.at) } : null,
  };
  return <Top><FileView key={id + user.id} {...props} /></Top>;
}
