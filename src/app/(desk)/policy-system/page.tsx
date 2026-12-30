import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { when } from "@/lib/priority";
import { policySystemData as d } from "@/standins/policy-system";
export const metadata = { title: "Policy system" };
export default async function PolicySystem() {
  await requireUser();
  const entries = await q<{ ref: string; submission_id: string; entered_at: Date; entered_by: string; fields: Record<string, string>; decision: string | null; decided_by: string | null }>("select * from policy_entries order by entered_at desc");
  return (
    <div className="page">
      <h1>Policy system</h1>
      <p className="muted lead">A stand-in for Tarnfield's own policy system, so you can see what the product reads from it and writes to it.</p>
      <section><h2>Entered from this product</h2>
        {entries.length ? entries.map((e) => <article key={e.ref} className="card"><p><strong>{e.ref}</strong> <Link href={`/submissions/${e.submission_id}`}>{e.fields.Insured}</Link></p><dl className="facts">{Object.entries(e.fields).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "Missing"}</dd></div>)}</dl><p className="small muted">Entered by {e.entered_by}, {when(e.entered_at)}.{e.decision && ` Decision: ${e.decision}, by ${e.decided_by}.`}</p></article>) : <p className="empty">Nothing yet. Details appear here when an assistant passes a file to an underwriter.</p>}
      </section>
      <section><h2>Policies</h2><ul className="plain">{d.policies.map((p) => <li key={p.ref}><strong>{p.insured}</strong> <span className="muted">{p.ref}</span><br />{p.line}. {p.period}. {p.status}. {p.note}</li>)}</ul></section>
      <section><h2>Earlier submissions</h2><ul className="plain">{d.submissions.map((p) => <li key={p.ref}><strong>{p.insured}</strong> <span className="muted">{p.ref}</span><br />Via {p.broker}. {p.status}. {p.note}</li>)}</ul></section>
    </div>
  );
}
