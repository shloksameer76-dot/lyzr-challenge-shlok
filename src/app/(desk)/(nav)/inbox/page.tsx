import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { getDesk } from "@/lib/desk";
import { when } from "@/lib/priority";
import { count } from "@/lib/format";

export const metadata = { title: "Shared inbox" };
export default async function Inbox() {
  await requireUser();
  const { subs } = await getDesk(), ids = subs.filter((s) => s.sample !== "earlier").map((s) => s.id), at = new Map(subs.map((s) => [s.id, s]));
  const events = await q<{ id: string; at: string; actor: string; type: string; payload: string }>("select submission_id as id, at, actor, type, payload from events where submission_id = any($1) and type in ('received','broker_asked','reply_added') order by at desc", [ids]);
  return <main className="pg" id="main"><div className="in"><h1>Shared inbox</h1><p className="mut">Every email is attached to its submission, and the agents read the files as they arrive.</p>
    <section>{events.map((e, i) => { const s = at.get(e.id)!, p = JSON.parse(e.payload), out = e.type === "broker_asked", files = (p.documents ?? []).filter((d: { filename: string }) => !/^Broker's /.test(d.filename)).length;
      return <Link className="ib" key={i} href={`/submissions/${e.id}?tab=emails`}><span><b>{out ? e.actor : s.contact}</b><br /><span className="mut sm">{out ? `To ${s.contact}` : s.broker}</span></span><span>{out ? p.subject : e.type === "received" ? s.subject : `Re: ${s.subject}`}</span><span className="mut">{out ? "Sent" : files ? count(files, "file") : "No files"}</span><span className="mut sm">{when(e.at)}</span></Link>; })}</section></div></main>;
}
