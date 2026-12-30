import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth";
import { statusLabel } from "@/lib/copy";
import { ACTION_LABEL } from "@/lib/domain";
import { when } from "@/lib/priority";
import { getDocs, getRecord, getSubmission } from "@/lib/submissions";

export default async function Record({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params, s = await getSubmission(id);
  if (!s) notFound();
  const [{ events, check }, docs] = await Promise.all([getRecord(id), getDocs(id)]);
  const items = events.map((e) => ({ ...e, p: JSON.parse(e.payload) }));
  const decision = items.findLast((e) => e.type === "decided");
  return (
    <div className="page narrow record">
      <p className="crumb"><Link href="/records">Records</Link></p>
      <div className="head"><h1>{s.insured}</h1><div className="actions"><Link className="btn" href={`/submissions/${id}`}>Open the file</Link><a className="btn" href={`/api/records/${id}`}>Download</a><PrintButton /></div></div>
      <p className="muted lead">{id}. {s.broker}. {statusLabel(s.status)}.</p>
      <p className={check.ok ? "seal ok" : "seal bad"}>{check.ok ? `This record is complete. None of its ${events.length} entries has been changed since it was written.` : `Entry ${check.brokenAt} does not match what was first written. Tell the compliance lead.`}</p>
      {decision && <section><h2>Decision</h2><p><strong>{decision.summary}</strong> by {decision.actor}, {decision.role}, on {when(decision.at)}.</p><blockquote>{decision.p.reason}</blockquote><p className="muted">The recommendation was: {ACTION_LABEL[decision.p.recommended as keyof typeof ACTION_LABEL].toLowerCase()}. {decision.p.differs ? "The person decided differently." : "The person agreed."}</p></section>}
      <section><h2>Information used</h2><ul className="plain">{docs.map((d) => <li key={d.id}><a href={`/api/documents/${d.id}`}>{d.filename}</a> <span className="muted small">added {when(d.added_at)}</span><br /><code className="small muted" title="Fingerprint of the file as received">{d.sha256}</code></li>)}</ul></section>
      <section><h2>What happened</h2><ol className="timeline">{items.map((e) => (
        <li key={e.idx} className={e.role === "agent" || e.role === "system" ? "machine" : "human"}>
          <p>{e.summary}</p>
          {e.p.reason && e.type !== "decided" && <p className="muted">Reason: {e.p.reason}</p>}
          <p className="small muted">{e.actor}{e.role !== "agent" && e.role !== "system" ? `, ${e.role}` : ""} · {when(e.at)}{e.p.run && ` · ${e.p.run.model}`}</p>
          <details><summary className="small">Everything recorded</summary><pre>{JSON.stringify(e.p, null, 2)}</pre></details>
        </li>))}</ol></section>
    </div>
  );
}
