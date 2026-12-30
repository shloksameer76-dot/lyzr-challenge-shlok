import Link from "next/link";
import { Av } from "@/components/bits";
import { Bars, Behind, Open, type Line, type Set_ } from "@/components/behind";
import { AgreeChart, WaitChart } from "@/components/chart";
import { requireUser } from "@/lib/auth";
import { INGRID, MAYA, ROB, getFigures } from "@/lib/desk";
import { total } from "@/lib/figures";
import { DONE, count, money, span, suggests, type Row } from "@/lib/view";

export const metadata = { title: "Reports" };
const days = (n: number) => `${+n.toFixed(1)} ${+n.toFixed(1) === 1 ? "day" : "days"}`, was = { quote: "quoting", decline: "declining", refer: "referring", ask_broker: "asking the broker" };

export default async function Reports() {
  await requireUser();
  const F = await getFigures(), sets: Record<string, Set_> = {}, whole = F.week.length;
  const href = (r: Row) => (r.decided ? `/records/${r.id}` : `/submissions/${r.id}`);
  const state = (r: Row) => (r.decided ? `${DONE[r.decided.act]} by ${r.decided.by}` : r.holder === "broker" ? `Waiting for ${r.holderName}` : `With ${r.holderName}, waiting ${r.waited}`);
  const put = (k: string, title: string, sum: string, lines: Line[]) => { sets[k] = { title, sum, lines }; return k; };
  const rowsOf = (k: string, title: string, rows: Row[], text: (r: Row) => string = state) => put(k, title, `${count(rows.length, "submission")}, ${money(total(rows))} insured`, [...rows].sort((a, b) => b.value - a.value).map((r) => ({ id: r.id, href: href(r), name: r.insured, text: text(r), end: r.value ? money(r.value) : "Not read", hot: r.limit })));

  const answered = (a: typeof F.answers, k: string, title: string) => put(k, title, a.length ? `${count(a.length, "submission")}. A first answer is a decision, or an email that asks the broker for what is missing. The target is 1 working day.` : "Nobody has had a first answer this week.", [...a].sort((x, y) => y.days - x.days).map(({ r, days: d }) => ({ id: r.id, href: href(r), name: r.insured, text: r.decided ? `${DONE[r.decided.act]} by ${r.decided.by}` : `${r.first} was asked for what is missing`, end: days(d), hot: +d.toFixed(1) > 1 })));
  answered(F.answers, "answers", "First answers this week"); answered(F.inTime, "intime", "Answered within 1 day");
  rowsOf("late", "Waiting over a day", F.late); rowsOf("week", "Decided this week", F.week, (r) => `${state(r)}. ${r.decided!.reason}`);
  const went = (r: Row) => `Agents suggested ${was[r.decided!.suggested]}. ${r.decided!.by} ${DONE[r.decided!.act].toLowerCase()} it: “${r.decided!.reason}”`;
  rowsOf("against", "Went against the agents this week", F.against, went); rowsOf("matched", "Went with the agents this week", F.matched, went);
  F.outcomes.forEach((o) => rowsOf(`o-${o.key}`, o.label, o.rows));
  F.deciders.forEach((d) => rowsOf(`d-${d.user.id}`, `Decided by ${d.user.name} this week`, d.rows, went));
  F.brokers.forEach((b, i) => { rowsOf(`b-${i}`, b.name, b.rows); rowsOf(`s-${i}`, `${b.name}, arrived incomplete`, b.short); });
  put("emails", "Emails to brokers", count(F.asked.length, "email"), F.asked.map((a) => ({ id: a.r.id, href: `/submissions/${a.r.id}?tab=emails`, name: a.r.insured, text: `${a.by} asked ${a.r.contact}`, end: a.days === null ? `Waiting ${span(a.soFar)}` : `Answered in ${span(a.days)}` })));
  F.way.forEach((w) => rowsOf(`w-${w.key}`, w.label, w.rows));
  const team = [MAYA, ROB, INGRID].map((u) => { const rows = F.held(u.id), mine = F.deciders.find((d) => d.user.id === u.id)?.rows ?? []; return { u, k: rowsOf(`p-${u.id}`, `With ${u.name}`, rows), rows, late: rows.filter((r) => r.late).length, mine, against: mine.filter((r) => r.decided.differs).length }; });
  const all = F.outcomes.reduce((n, o) => n + o.value, 0);

  return <main className="pg" id="main"><div className="in"><h1>Reports</h1><p className="mut">Counted from the submissions and records on this desk. Choose any figure to see what is behind it.</p>
    <nav className="nums" aria-label="This week">
      <Open k="answers"><b>{F.average === null ? "None yet" : days(F.average)}</b><span>First answer this week</span></Open><Open k="intime"><b>{F.inTime.length} of {F.answers.length}</b><span>Answered within 1 day</span></Open>
      <Open k="late" className={F.late.length ? "hot" : ""}><b>{F.late.length}</b><span>Waiting over a day now</span></Open><Open k="against" className={F.against.length ? "hot" : ""}><b>{F.against.length} of {whole}</b><span>Went against the agents</span></Open></nav>
    <div className="pair"><WaitChart average={F.average} now={F.now} more={<Open k="answers" className="lk">See which</Open>} /><AgreeChart ok={F.matched.length} against={F.against.length} now={F.now} /></div>

    <section><div className="hh rule"><h2>Insured value by outcome</h2><span className="mut sm">{money(all)} in all, {money(F.value)} still open</span></div>
      <Bars rows={F.outcomes.map((o) => ({ k: `o-${o.key}`, label: o.label, size: o.value, value: o.rows.length ? money(o.value) : "None", note: o.rows.length ? count(o.rows.length, "submission") : "" }))} /></section>

    <section><div className="hh"><h2>What stands in the way</h2><span className="mut sm">{count(F.open.length, "open submission")}, each counted once</span></div>
      <div className="lanes">{F.way.filter((w) => w.key !== "unread" || w.rows.length).map((w) => <div className="gc" key={w.key}><header><h3>{w.label}</h3></header><div className="figs"><Open k={`w-${w.key}`}>Submissions<b>{w.rows.length}</b></Open><span>Insured value<b>{w.rows.length ? money(w.value) : "None"}</b></span></div>
        <div className="lane">{w.rows.map((r) => <Link key={r.id} href={href(r)}><span className="nm">{r.insured}</span><span className="num">{r.value ? money(r.value) : ""}</span><span className="mut sm">{r.holder === "broker" ? `We asked ${r.first} and wait for a reply.` : w.key === "missing" ? `${r.gap.n && !/^The documents|can’t be read$/.test(r.gap.title) ? `Missing: ${r.gap.title.charAt(0).toLowerCase()}${r.gap.title.slice(1)}` : r.gap.title}${r.gap.n > 1 ? `, and ${count(r.gap.n - 1, "more thing")}` : ""}.` : w.key === "unread" ? "The agents have not finished it." : r.why}</span></Link>)}{!w.rows.length && <p className="mut sm">None right now.</p>}</div></div>)}</div></section>

    <section><div className="hh rule"><h2>Decisions worth reading</h2><span className="mut sm">Referred, declined, or against the agents</span></div>
      {F.notable.map((t, i) => <div className="why" key={i}><span><Link className="nm" href={href(t.r)}>{t.r.insured}</Link><span className="mut sm">{DONE[t.act]} by {t.by}</span></span><span>“{t.reason}”{t.rules.length > 0 && <span className="mut sm nt">Guide: {t.rules.map((g, j) => <span key={g.id}>{j > 0 && ", "}<Link className="src" href={`/guide#${g.id}`}>{g.title}</Link></span>)}</span>}</span><span className="mut">{t.suggested === t.act ? "As suggested" : <span className="tag a">Agents: {suggests(t.suggested)}</span>}</span></div>)}
      {!F.notable.length && <p className="empty">Nothing has been declined, referred or decided against the agents yet.</p>}</section>

    <div className="pair"><div className="gc"><header><h2>The team</h2><span className="mut sm">Open now, and decided this week</span></header><div className="who2">{team.map((t) => <div key={t.u.id}><Av name={t.u.name} /><span><b>{t.u.name}</b><span className="mut sm">{t.u.title}</span></span>
        <Open k={t.k} className="fg"><b>{t.rows.length}</b><span className={t.late ? "red" : "mut"}>{t.late ? `open, ${t.late} over a day` : "open"}</span></Open>{t.u === MAYA ? <span className="fg mut">Prepares, does not decide</span> : t.mine.length ? <Open k={`d-${t.u.id}`} className="fg"><b>{t.mine.length}</b><span className={t.against ? "red" : "mut"}>{t.against ? `decided, ${t.against} against the agents` : "decided"}</span></Open> : <span className="fg"><b>0</b><span className="mut">decided</span></span>}</div>)}</div></div>
      <div className="gc"><header><h2>Brokers</h2><span className="mut sm">{F.asked.length ? <><Open k="emails" className="src">{count(F.asked.length, "email")} sent</Open>, {F.replied.length} answered{F.reply !== null ? `, usually in ${span(F.reply)}` : ""}</> : "What arrived, and what arrived incomplete"}</span></header>
        <div className="brk">{F.brokers.map((b, i) => { const most = Math.max(...F.brokers.map((x) => x.rows.length)); return <Open k={`${b.short.length ? "s" : "b"}-${i}`} key={b.name}><span>{b.name}</span><i><u style={{ width: `${((b.rows.length - b.short.length) / most) * 100}%` }} /><u className="or" style={{ width: `${(b.short.length / most) * 100}%` }} /></i><span className="mut">{b.short.length ? `${b.short.length} of ${b.rows.length} incomplete` : `${b.rows.length} complete`}{b.reply !== null ? `, replies in ${span(b.reply)}` : ""}</span></Open>; })}</div>
        <footer className="lg"><em style={{ "--c": "#a9bfe0" } as React.CSSProperties}>Complete</em><em style={{ "--c": "var(--or)" } as React.CSSProperties}>Arrived incomplete</em>{F.replied.length > 0 && <span style={{ marginLeft: "auto" }}>Sample brokers answer within seconds</span>}</footer></div></div>
    <p className="mut sm" style={{ marginTop: 24 }}>The seven earlier weeks in the two graphs are sample history. {count(F.decided.filter((d) => d.decided.earlier).length, "decision is", "decisions are")} short sample records with no documents behind them.</p></div><Behind sets={sets} /></main>;
}
