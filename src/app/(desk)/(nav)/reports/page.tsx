import Link from "next/link";
import { Bars, Behind, Open, type Line, type Set_ } from "@/components/behind";
import { AgreeChart, WaitChart } from "@/components/chart";
import { requireUser } from "@/lib/auth";
import { INGRID, MAYA, ROB, getFigures } from "@/lib/desk";
import { total } from "@/lib/figures";
import { DONE, cap, count, money, span, suggests, type Row } from "@/lib/view";

export const metadata = { title: "Reports" };
const days = (n: number) => `${+n.toFixed(1)} ${+n.toFixed(1) === 1 ? "day" : "days"}`, was = { quote: "quoting", decline: "declining", refer: "referring", ask_broker: "asking the broker" };

export default async function Reports() {
  await requireUser();
  const F = await getFigures(), sets: Record<string, Set_> = {}, whole = F.week.length;
  const href = (r: Row) => (r.decided ? `/records/${r.id}` : `/submissions/${r.id}`);
  const state = (r: Row) => (r.decided ? `${DONE[r.decided.act]} by ${r.decided.by}` : r.holder === "broker" ? `Waiting for ${r.holderName}` : `With ${r.holderName}, waiting ${r.waited}`);
  const put = (k: string, title: string, sum: string, lines: Line[]) => { sets[k] = { title, sum, lines }; return k; };
  const rowsOf = (k: string, title: string, rows: Row[], text: (r: Row) => string = state) => put(k, title, `${count(rows.length, "submission")}, ${money(total(rows))} insured`, [...rows].sort((a, b) => b.value - a.value).map((r) => ({ id: r.id, href: href(r), name: r.insured, text: text(r), end: r.value ? money(r.value) : "Not read", hot: r.limit })));

  const answered = (a: typeof F.answers, k: string, title: string) => put(k, title, a.length ? `${count(a.length, "submission")}. The target is 1 working day.` : "Nobody has had a first answer this week.", [...a].sort((x, y) => y.days - x.days).map(({ r, days: d }) => ({ id: r.id, href: href(r), name: r.insured, text: r.decided ? `${DONE[r.decided.act]} by ${r.decided.by}` : `${r.first} was asked for what is missing`, end: days(d), hot: +d.toFixed(1) > 1 })));
  answered(F.answers, "answers", "First answers this week"); answered(F.inTime, "intime", "Answered within 1 day");
  rowsOf("late", "Waiting over a day", F.late); rowsOf("week", "Decided this week", F.week, (r) => `${state(r)}. ${r.decided!.reason}`);
  const went = (r: Row) => `Agents suggested ${was[r.decided!.suggested]}. ${r.decided!.by} ${DONE[r.decided!.act].toLowerCase()} it: “${r.decided!.reason}”`;
  rowsOf("against", "Went against the agents this week", F.against, went); rowsOf("matched", "Went with the agents this week", F.matched, went);
  F.outcomes.forEach((o) => rowsOf(`o-${o.key}`, o.label, o.rows));
  F.deciders.forEach((d) => rowsOf(`d-${d.user.id}`, `Decided by ${d.user.name} this week`, d.rows, went));
  F.brokers.forEach((b, i) => { rowsOf(`b-${i}`, b.name, b.rows); rowsOf(`s-${i}`, `${b.name}, arrived incomplete`, b.short); });
  put("emails", "Emails to brokers", count(F.asked.length, "email"), F.asked.map((a) => ({ id: a.r.id, href: `/submissions/${a.r.id}?tab=emails`, name: a.r.insured, text: `${a.by} asked ${a.r.contact}`, end: a.days === null ? `Waiting ${span(a.soFar)}` : `Answered in ${span(a.days)}` })));
  const people = [MAYA, ROB, INGRID].map((u) => { const rows = F.held(u.id), l = rows.filter((r) => r.late).length; return { k: rowsOf(`p-${u.id}`, `With ${u.name}`, rows), label: u.name, size: rows.length, value: String(rows.length), note: rows.length ? `${money(total(rows))}${l ? `, ${l} over a day` : ""}` : "Nothing waiting" }; });
  const all = F.outcomes.reduce((n, o) => n + o.value, 0);

  return <main className="pg" id="main"><div className="in"><h1>Reports</h1><p className="mut">Counted from the submissions and records on this desk. Choose any figure to see what is behind it.</p>
    <nav className="nums" aria-label="This week">
      <Open k="answers"><b>{F.average === null ? "None yet" : days(F.average)}</b><span>First answer this week</span></Open><Open k="intime"><b>{F.inTime.length} of {F.answers.length}</b><span>Answered within 1 day</span></Open>
      <Open k="late" className={F.late.length ? "hot" : ""}><b>{F.late.length}</b><span>Waiting over a day now</span></Open><Open k="against" className={F.against.length ? "hot" : ""}><b>{F.against.length} of {whole}</b><span>Went against the agents</span></Open></nav>
    <div className="pair"><WaitChart average={F.average} now={F.now} /><AgreeChart ok={F.matched.length} against={F.against.length} now={F.now} /></div>

    <section><div className="hh rule"><h2>Insured value by outcome</h2><span className="mut sm">{money(all)} in all, {money(F.value)} still open</span></div>
      <Bars rows={F.outcomes.map((o) => ({ k: `o-${o.key}`, label: o.label, size: o.value, value: o.rows.length ? money(o.value) : "None", note: o.rows.length ? count(o.rows.length, "submission") : "" }))} /></section>

    <section><div className="hh rule"><h2>Why we declined or referred</h2><span className="mut sm">{count(F.turned.length, "decision")}, in each person’s own words</span></div>
      {F.turned.map((t, i) => <div className="why" key={i}><span><Link className="nm" href={href(t.r)}>{t.r.insured}</Link><span className="mut sm">{DONE[t.act]} by {t.by}</span></span><span>“{t.reason}”{t.rules.length > 0 && <span className="mut sm nt">Guide: {t.rules.map((g, j) => <span key={g.id}>{j > 0 && ", "}<Link className="src" href={`/guide#${g.id}`}>{g.title}</Link></span>)}</span>}</span><span className="mut">{t.suggested === t.act ? "As suggested" : <span className="tag a">Agents: {suggests(t.suggested)}</span>}</span></div>)}
      {!F.turned.length && <p className="empty">Nothing has been declined or referred yet.</p>}</section>

    <section><div className="hh rule"><h2>With or against the agents</h2><span className="mut sm">This week</span></div>
      {F.deciders.length ? <table className="tb"><thead><tr><th>Decided by</th><th>Decisions</th><th>Went with them</th><th>Went against them</th></tr></thead><tbody>{F.deciders.map((d) => { const n = d.rows.filter((r) => r.decided.differs); return <tr key={d.user.id}><td><b>{d.user.name}</b><span className="mut sm">{d.user.title}</span></td><td><Open k={`d-${d.user.id}`} className="src num">{d.rows.length}</Open></td><td className="num">{d.rows.length - n.length}</td><td>{n.length ? n.map((r) => <span key={r.id} style={{ display: "block" }}><Link className="nm" href={`/records/${r.id}`}>{r.insured}</Link>, {was[r.decided.suggested]} was suggested<span className="mut nt">“{r.decided.reason}”</span></span>) : <span className="mut">None</span>}</td></tr>; })}</tbody></table> : <p className="empty">Nothing has been decided this week.</p>}</section>

    <section><div className="hh rule"><h2>Brokers</h2><span className="mut sm">{F.asked.length ? <><Open k="emails" className="src">{count(F.asked.length, "email")} sent</Open>, {F.replied.length} answered{F.reply !== null ? `, usually in ${span(F.reply)}` : ""}</> : "No emails sent yet, so there are no reply times"}</span></div>
      <table className="tb"><thead><tr><th>Broker</th><th>Submissions</th><th>Arrived incomplete</th><th>Time to reply to us</th></tr></thead><tbody>{F.brokers.map((b, i) => <tr key={b.name}><td><b>{b.name}</b></td><td><Open k={`b-${i}`} className="src num">{b.rows.length}</Open></td><td>{b.short.length ? <Open k={`s-${i}`} className="src num">{b.short.length}</Open> : <span className="mut">None</span>}</td><td>{b.reply !== null ? cap(span(b.reply)) : b.asked.length ? "Waiting for a reply" : <span className="mut">Not asked yet</span>}</td></tr>)}</tbody></table>
      {F.replied.length > 0 && <p className="mut sm" style={{ marginTop: 10 }}>The brokers in the samples answer within seconds. Real ones will take longer.</p>}</section>

    <section><div className="hh rule"><h2>Open work by person</h2><span className="mut sm">{count(F.open.length, "submission")} open</span></div><Bars rows={people} /></section>
    <div className="pair"><section><h2>What is missing or contradicted</h2><Names rows={F.missing} none="Nothing is missing from the open submissions." /></section>
      <section><h2>Rules that point to refer or decline</h2><Names rows={F.rules} none="No open submission runs into a rule." /></section></div>
    <p className="mut sm" style={{ marginTop: 24 }}>The seven earlier weeks in the two graphs are sample history. {count(F.decided.filter((d) => d.decided.earlier).length, "decision is", "decisions are")} short sample records with no documents behind them.</p></div><Behind sets={sets} /></main>;
}
/** A short list says more than a graph when most lines count one or two. */
const Names = ({ rows, none }: { rows: { label: string; rows: Row[] }[]; none: string }) => rows.length ? <>{rows.map((m) => <div className="nms" key={m.label}><span>{m.label}</span><span>{m.rows.map((r, i) => <span key={r.id}>{i > 0 && ", "}<Link className="src" href={`/submissions/${r.id}`}>{r.insured}</Link></span>)}</span></div>)}</> : <p className="empty">{none}</p>;
