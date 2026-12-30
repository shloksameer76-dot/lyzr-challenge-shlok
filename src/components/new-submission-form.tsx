"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createAction } from "@/app/actions";
import { tooBig } from "./ui";

export function NewSubmissionForm({ brokers }: { brokers: string[] }) {
  const router = useRouter(), [error, setError] = useState(""), [busy, start] = useTransition();
  return (
    <form className="stack" action={(f) => { const big = tooBig(f); if (big) return setError(big); start(async () => { const r = await createAction(f); if (r.error) return setError(r.error); router.push(`/submissions/${r.id}`); }); }}>
      <label className="field"><span>Business</span><input name="insured" required maxLength={120} /></label>
      <div className="two">
        <label className="field"><span>Broker</span><input name="broker" list="brokers" required maxLength={120} /><datalist id="brokers">{brokers.map((b) => <option key={b} value={b} />)}</datalist></label>
        <label className="field"><span>Contact</span><input name="contact" required maxLength={120} /></label>
      </div>
      <label className="field"><span>Contact email</span><input name="email" type="email" maxLength={200} /></label>
      <label className="field"><span>Covering message</span><textarea name="body" rows={5} maxLength={8000} /></label>
      <label className="field"><span>Documents</span><input name="files" type="file" multiple required accept=".pdf,.xlsx,.csv,.txt,.eml" /><span className="small muted">PDF, Excel, CSV or text. Up to 4 MB in total. Use fictional details only, because Google may use what is sent on the free plan.</span></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div><button className="btn primary" disabled={busy}>{busy ? "Adding" : "Add and start reading"}</button></div>
    </form>
  );
}
