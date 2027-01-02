import { InboxView, type Conversation, type Letter } from "@/components/inbox-view";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { getDesk } from "@/lib/desk";
import { DONE, count, suggests } from "@/lib/format";
import { when } from "@/lib/priority";
import { needs, nextStep } from "@/lib/view";

export const metadata = { title: "Shared inbox" };
type Doc = { ref: string; filename: string; sha256: string };
const short = (d: Date, now: Date) => { const f = (o: Intl.DateTimeFormatOptions) => (x: Date) => x.toLocaleString("en-US", { timeZone: "America/New_York", ...o }), day = f({ month: "short", day: "numeric" }); return day(d) === day(now) ? f({ hour: "numeric", minute: "2-digit" })(d) : day(d); };

/** One line for each submission, with the whole conversation beside it: what the broker sent, what the agents made of it, and what happens next. */
export default async function Inbox({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const user = await requireUser(), { id: start } = await searchParams, { subs, rows, now } = await getDesk();
  const real = subs.filter((s) => s.sample !== "earlier"), ids = real.map((s) => s.id);
  const [events, texts] = await Promise.all([
    q<{ id: string; at: string; actor: string; type: string; payload: string }>("select submission_id as id, at, actor, type, payload from events where submission_id = any($1) and type in ('received','broker_asked','reply_added') order by at, idx", [ids]),
    q<{ id: string; ref: string; sha256: string; aside: boolean; filename: string; lines: { text: string }[] }>("select submission_id as id, ref, sha256, aside is not null as aside, filename, case when filename = 'Broker''s reply' then lines else '[]'::jsonb end as lines from documents where submission_id = any($1)", [ids]),
  ]);
  const order = needs(user, rows).map((r) => r.id);
  const all = real.map((s): Conversation & { last: number } => {
    const r = rows.find((x) => x.id === s.id)!, mine = order.includes(s.id), docs = texts.filter((d) => d.id === s.id), href = user.role === "compliance" && r.decided ? `/records/${s.id}` : `/submissions/${s.id}`;
    // A file can be opened while it is still on the submission. One that was set aside is only in the record.
    const files = (list: Doc[] = []) => list.filter((d) => !/^Broker's /.test(d.filename) && docs.some((x) => !x.aside && x.ref === d.ref && x.sha256 === d.sha256)).map((d) => ({ name: d.filename, href: `/submissions/${s.id}?src=${d.ref}` }));
    const mail = events.filter((e) => e.id === s.id).map((e): Letter => { const p = JSON.parse(e.payload), at = when(e.at);
      return e.type === "broker_asked" ? { out: true, who: e.actor, to: s.contact, at, subject: p.subject, body: p.body, files: [] }
        : { out: false, who: s.contact, to: "the shared inbox", at, subject: e.type === "received" ? s.subject : `Re: ${s.subject}`, files: files(p.documents), body: e.type === "received" ? s.body : (p.documents ?? []).filter((d: Doc) => d.filename === "Broker's reply").map((d: Doc) => docs.find((x) => x.sha256 === d.sha256 && x.ref.split("-")[0] === d.ref)?.lines.map((l) => l.text).join("\n\n") ?? "").join("\n") }; });
    const values = s.result?.facts.filter((f) => !f.enteredBy).length ?? 0, step = mine ? nextStep(user, [r]) : null, decided = r.decided;
    const found = r.reading ? r.line : r.holder === "u1" || r.holder === "broker" ? `${r.gap.missing ? "Missing: " : ""}${r.gap.title || r.why}`.replace(/\.$/, "") : r.why.replace(/\.$/, ""), also = !r.reading && r.holder === "u1" ? r.gap.note.replace(/\.$/, "") : "", draft = r.asks ? s.result?.recommendation?.broker_email : undefined;
    const next = decided ? `${DONE[decided.act]} by ${decided.by}` : r.reading === "running" || r.reading === "waiting" ? "The agents are reading it" : r.reading === "failed" ? (/free limit/i.test(r.error ?? "") ? "Not read yet. The free limit was used up" : "The agents stopped before the end") : r.holder === "broker" ? `Waiting for ${r.first} to reply` : r.asks ? `The email to ${r.first} is ready to check` : r.holder === "u1" ? (r.settle ? `${r.first} replied. Choose the right answer` : r.gap.check ? `${count(r.gap.check, "value")} to check` : "Ready to pass on") : mine ? `Your decision. Suggested: ${suggests(r.act, r.first)}` : `With ${r.holderName}. Suggested: ${suggests(r.act, r.first)}`;
    return { id: s.id, name: s.insured || s.subject, contact: s.contact, broker: s.broker, decided: !!decided, group: mine ? "Needs you" : decided ? "Decided" : "With others", last: +new Date(events.findLast((e) => e.id === s.id)?.at ?? s.received_at), time: "", late: r.late, waited: r.holder === "broker" || decided ? "" : r.waited,
      found, also, line: mine && !r.reading ? found : next, next, read: r.reading ? count(s.docs, "document") : `${count(s.docs, "document")}, ${count(values, "value")}`, done: !r.reading, mail, draft: draft && { to: s.contact, subject: draft.subject, body: draft.body }, step: step ? { href: step.path, text: r.asks && user.role === "assistant" ? "Check and send" : user.role === "assistant" ? r.step : user.role === "compliance" ? "Read the record" : "Review and decide" } : null, href };
  }).map((c) => ({ ...c, time: short(new Date(c.last), now) }));
  // What needs this person comes in the same order as everywhere else. The rest follows the newest email.
  const rank = (c: Conversation) => ["Needs you", "With others", "Decided"].indexOf(c.group);
  all.sort((a, b) => rank(a) - rank(b) || (a.group === "Needs you" ? order.indexOf(a.id) - order.indexOf(b.id) : b.last - a.last));
  return <InboxView key={user.id} list={all} start={start} />;
}
