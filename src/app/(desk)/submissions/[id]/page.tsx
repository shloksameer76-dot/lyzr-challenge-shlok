import { notFound } from "next/navigation";
import { CaseView, type CaseProps } from "@/components/case-view";
import { requireUser } from "@/lib/auth";
import { statusLabel } from "@/lib/copy";
import { MAY_DECIDE, MAY_PREPARE, isClosed, type Decision } from "@/lib/domain";
import { allowedActions, conflictsIn, guidelineHit, lossSummary, missingFacts, totalInsuredValue } from "@/lib/guidelines";
import { whatChanged } from "@/lib/changes";
import { ago, queueFor, urgency, waiting, when } from "@/lib/priority";
import { getDocs, getEarlierResult, getRecord, getRun, getSubmission, listSubmissions, mayReopen, policyEntryFields, sampleMeta, twinsOf, unreadable, whyNot } from "@/lib/submissions";
import { hazardFor } from "@/standins/policy-system";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) { return { title: (await getSubmission((await params).id))?.insured ?? "Submission" }; }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(), { id } = await params;
  const s = await getSubmission(id);
  if (!s) notFound();
  const [docs, run, record, rows] = await Promise.all([getDocs(id), getRun(id), getRecord(id), listSubmissions()]);
  const result = run?.result, facts = result?.facts ?? [];
  const row = rows.find((r) => r.id === id)!;
  const last = record.events.findLast((e) => e.type === "decided");
  const asked = record.events.findLast((e) => e.type === "broker_asked");
  const guide = [...new Set((result?.checks ?? []).map((c) => c.id).concat((result?.risk.factors ?? []).flatMap((f) => f.appetite)))].flatMap((g) => guidelineHit(g) ?? []);
  const hazards = (result?.checks ?? []).flatMap((c) => c.sources).filter((x) => x.startsWith("H-"));
  const known = new Set((result?.records ?? []).map((r) => r.ref));
  const extra = facts.filter((f) => f.key === "address").flatMap((f) => { const h = hazardFor(f.value); return h && hazards.includes(h.ref) && !known.has(h.ref) ? [{ ref: h.ref, kind: "hazard" as const, title: h.address, body: `Flood zone ${h.flood_zone}. Fire protection class ${h.fire_protection_class}.` }] : []; });
  const closed = isClosed(s.status);
  const earlier = run && run.version > 1 && run.status === "done" && !run.stale ? await getEarlierResult(id, run.version) : undefined;
  const queue = queueFor(user, rows), here = queue.findIndex((r) => r.id === id), after = queue[here + 1] ?? queue.find((r) => r.id !== id);
  const props: CaseProps = {
    s: { id, insured: s.insured, subject: s.subject, broker: s.broker, contact: s.contact, email: s.email, status: s.status, statusText: statusLabel(s.status), received: ago(s.received_at), waiting: closed ? null : (waiting(s) ?? null), entryRef: s.entry_ref, mine: s.owner_id === user.id, why: closed ? [] : urgency(row).why },
    docs: docs.map(({ id: docId, ref, filename, lines }) => ({ id: docId, ref, filename, lines })),
    run: run ? { version: run.version, status: run.status, stage: run.stage, stale: run.stale, error: run.error } : null,
    result: result ?? null,
    records: [...(result?.records ?? []), ...extra, ...guide.filter((g) => !known.has(g.ref))],
    conflicts: conflictsIn(facts), missing: facts.length ? missingFacts(facts) : [],
    totals: { tiv: totalInsuredValue(facts).total, ...lossSummary(result?.losses ?? [], result?.premiums ?? []) },
    changes: earlier && result ? whatChanged(earlier, result) : [],
    unreadable: unreadable(docs),
    twins: closed ? [] : twinsOf(s, rows).map((r) => ({ id: r.id, broker: r.broker })),
    reopen: closed && mayReopen(user, last?.actor),
    next: after ? { id: after.id, insured: after.insured } : null,
    history: record.events.filter((e) => e.type !== "looked_up").map((e) => ({ idx: e.idx, summary: e.summary, by: e.actor, at: when(e.at), person: e.role !== "agent" && e.role !== "system" })).reverse(),
    entry: result ? policyEntryFields(result) : {},
    rulesAllow: result ? allowedActions(result.checks) : [],
    can: {
      prepare: MAY_PREPARE.includes(user.role) && !closed,
      decide: MAY_DECIDE[user.role].length > 0 && !closed && (s.status === "underwriter" || s.status === "referred"),
      blocked: Object.fromEntries((["quote", "decline", "refer"] as Decision[]).map((d) => [d, result ? whyNot(d, user, s, result, twinsOf(s, rows).length) ?? null : null])) as CaseProps["can"]["blocked"],
    },
    role: user.role,
    sampleReply: !!s.sample && !!sampleMeta(s.sample).reply && !docs.some((d) => d.filename === "Broker's reply"),
    decided: last ? { summary: last.summary, by: `${last.actor}, ${last.role}`, at: when(last.at), reason: JSON.parse(last.payload).reason, differs: JSON.parse(last.payload).differs } : null,
    asked: asked && s.status === "broker" ? { at: when(asked.at), by: asked.actor, body: JSON.parse(asked.payload).body } : null,
  };
  return <CaseView {...props} />;
}
