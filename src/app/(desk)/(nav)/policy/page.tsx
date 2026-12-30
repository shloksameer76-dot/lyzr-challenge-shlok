import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getFigures } from "@/lib/desk";
import { MAY_PREPARE } from "@/lib/domain";
import { DONE, count, money } from "@/lib/format";
import { total } from "@/lib/figures";
import { when } from "@/lib/priority";
import { longDate } from "@/lib/schedule";

export const metadata = { title: "Policy system" };
/** What a person has sent on, and what is still waiting for someone to check and send it. */
export default async function Policy() {
  const user = await requireUser(), { policy: P } = await getFigures(), may = MAY_PREPARE.includes(user.role), low = (s: string) => s.toLowerCase();
  return <main className="pg" id="main"><div className="in"><div className="ttl"><h1>Policy system</h1><span className="sim">Simulated</span></div><p className="mut">Decided submissions go here with the details already filled in, so nobody types them again. Tarnfield’s real system isn’t connected, so CaseReady keeps each entry itself.</p>
    <div className="figs top3"><span>Waiting to be sent<b className={P.waiting.length ? "red" : ""}>{P.waiting.length}</b></span><span>Sent<b>{P.sent.length}</b></span><span>Insured value sent<b>{P.sent.length ? money(total(P.sent.map((x) => x.r))) : "None"}</b></span></div>
    <section><div className="hh rule"><h2>Waiting to be sent</h2><span className="mut sm">{may ? "Check each one before it goes" : "The assistant or an underwriter sends these"}</span></div>
      {P.waiting.map((w) => <div className="ps" key={w.r.id}><span><Link className="nm" href={`/records/${w.r.id}`}>{w.r.insured}</Link><span className="mut sm nt">{w.r.broker}</span></span><span>{DONE[w.r.decided.act]} by {w.r.decided.by}<span className="mut sm nt">{when(w.r.decided.at)}</span></span><span>{w.missing.length ? <span className="red">{w.missing.map((m, i) => (i ? low(m) : m)).join(", ")} missing</span> : "Every detail is filled in"}{w.before && <span className="mut sm nt">Sent before as {w.before}. This replaces it.</span>}</span>
        <Link className="btn" href={may ? `/submissions/${w.r.id}?send=1` : `/records/${w.r.id}`}>{may ? "Check and send" : "Open record"}</Link></div>)}
      {!P.waiting.length && <p className="empty">Nothing is waiting. A submission appears here as soon as it is quoted or declined.</p>}</section>
    <section><div className="hh rule"><h2>Sent</h2><span className="mut sm">{P.sent.length ? count(P.sent.length, "entry", "entries") : ""}</span></div>
      {P.sent.map((x) => <details className="psd" key={x.r.id}><summary className="ps"><span><b>{x.r.insured}</b><span className="mut sm nt">{x.ref}</span></span><span>{x.fields.Decision === "Quote" ? "Quoted" : "Declined"} by {x.fields["Decided by"]}<span className="mut sm nt">{x.fields["Insured value"]}</span></span><span>Sent by {x.by}<span className="mut sm nt">{when(x.at)}{x.reopened ? ". Reopened since, so it will be replaced" : ""}</span></span><span className="see" /></summary>
        <div className="sentf">{Object.entries(x.fields).map(([k, v]) => <div className="kv" key={k}><span>{k}</span><span>{v ? longDate(v) : <span className="red">Missing when it was sent</span>}</span></div>)}<Link className="lk" href={x.reopened ? `/submissions/${x.r.id}` : `/records/${x.r.id}`}>{x.reopened ? "Open the submission" : "Open the decision record"}</Link></div></details>)}
      {!P.sent.length && <p className="empty">Nothing has been sent yet.</p>}</section>
    {P.short.length > 0 && <p className="mut sm" style={{ marginTop: 24 }}>{count(P.short.length, "earlier decision is a short sample record", "earlier decisions are short sample records")} with no details to send, so {P.short.length === 1 ? "it isn’t" : "they aren’t"} counted here.</p>}</div></main>;
}
