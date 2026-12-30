import Link from "next/link";
import { cookies } from "next/headers";
import { WaitBar } from "@/components/bits";
import { AgreeChart, WaitChart } from "@/components/chart";
import { DropBar, Remind } from "@/components/desk";
import { Ai, Ic } from "@/components/icons";
import { Seen } from "@/components/seen";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { INGRID, MAYA, ROB, agentWork, getDesk, time } from "@/lib/desk";
import type { User } from "@/lib/domain";
import { getRecord } from "@/lib/submissions";
import { DONE, cap, count, list, money, monthDay, needs, suggests, word, type Row } from "@/lib/view";

export const metadata = { title: "Home" };
type Card = [label: string, title: string, text: string, href: string];
type Line = [name: string, value: string, href: string, hot?: boolean];
type Ev = { id: string; insured: string; at: string; actor: string; type: string; decision: string | null; reason: string | null };
const href = (r: Row) => `/submissions/${r.id}`, short = (r: Row) => r.insured.split(" ")[0], sum = (rows: Row[]) => rows.reduce((n, r) => n + r.value, 0);
const greeting = () => { const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" })) % 24; return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

export default async function Home() {
  const user = await requireUser(), { subs, rows, open, decided, now } = await getDesk(), mine = needs(user, rows), top = mine[0], n = mine.length, first = user.name.split(" ")[0];
  const key = `seen_${user.id}`, left = Number((await cookies()).get(key)?.value) || Date.now() - 86_400_000;
  const ids = subs.map((s) => s.id);
  const events = await q<Ev>(`select e.submission_id as id, s.insured, e.at, e.actor, e.type, case when e.type = 'decided' then e.payload::jsonb->>'decision' end as decision, case when e.type = 'decided' then e.payload::jsonb->>'reason' end as reason
    from events e join submissions s on s.id = e.submission_id where e.submission_id = any($1) and e.type in ('passed_on','decided','reply_added','reminded','broker_asked') and e.at > $2 order by e.at desc`, [ids, new Date(left).toISOString()]);
  const news = events.filter((e) => e.actor !== user.name), find = (id: string) => rows.find((r) => r.id === id)!;
  const week = decided.filter((d) => now.getTime() - Date.parse(d.decided.at) < 7 * 86_400_000), late = open.filter((r) => r.late), work = agentWork(subs);
  const answers = rows.filter((r) => r.firstAnswer !== null).map((r) => r.firstAnswer!), average = answers.length ? answers.reduce((a, b) => a + b, 0) / answers.length : null;
  const held = (id: string) => open.filter((r) => r.holder === id), line = (r: Row): Line => [r.insured, r.reading === "running" || r.reading === "waiting" ? "Being read" : r.waited, href(r), r.late], sent = held("broker").map((r): Line => [r.insured, "Email sent", href(r)]);
  const cover = [...open].filter((r) => r.starts && Date.parse(r.starts) - now.getTime() < 31 * 86_400_000).sort((a, b) => a.starts!.localeCompare(b.starts!)).map((r): Line => [r.insured, monthDay(r.starts!), href(r)]);

  /* What changed, from the record, and what the agents did, from their runs. */
  const people = change(user, news, find);
  // Counted from the stored results: gaps and disagreements in the documents, and the points the agents raised.
  const caughtIn = (set: Row[]) => set.map((r) => ({ r, n: r.gap.n + (subs.find((s) => s.id === r.id)?.result?.findings.filter((f) => f.severity !== "info").length ?? 0) })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const caughtCard = (set: Row[], go: string): Card | null => { const c = caughtIn(set), all = c.reduce((a, x) => a + x.n, 0); return c.length ? ["Caught", `${count(all, "thing")} to look at`, c.length === 1 ? `In ${c[0].r.insured}` : `In ${count(c.length, "submission")}, most in ${short(c[0].r)}`, c.length === 1 ? href(c[0].r) : go] : null; };
  const readCard: Card | null = work.done.length ? ["Read", count(work.done.length, "submission"), `${count(work.documents, "document")}${work.average ? `, about ${time(work.average)} each` : ". Prepared, not a live read"}`, "/submissions"] : null;
  const mails = open.filter((r) => r.asks), asked = events.filter((e) => e.type === "broker_asked");
  const mailCard: Card = ["Ready to approve", mails.length ? `${count(mails.length, "email")} to brokers` : "No emails", mails.length ? "Nothing is sent until you approve it" : "You have checked them all", "/submissions?show=emails"];
  const may = open.filter((r) => r.holder !== INGRID.id && r.holder !== "broker" && r.act === "refer").map((r): Card => ["May reach you next", r.insured, r.why.replace(/\.$/, ""), href(r)]);
  const cards = ({
    assistant: [...people.slice(0, 1), caughtCard(mine, "/submissions?show=missing"), mailCard, readCard], underwriter: [...people.slice(0, 2), caughtCard(mine, "/submissions?show=mine"), readCard], senior: [...people.slice(0, 2), ...may, readCard],
    compliance: [readCard && [...readCard.slice(0, 2), "Every value links to its source", readCard[3]] as Card, ["Suggested", count(open.filter((r) => r.holder === ROB.id || r.holder === INGRID.id).length, "next step"), "An underwriter decides each one", "/submissions?show=uw"], asked.length ? ["Sent by a person", count(asked.length, "email"), "Approved before it was sent", "/inbox"] : ["Sent", "Nothing", `${count(mails.length, "email")} ${mails.length === 1 ? "waits" : "wait"} for approval`, "/submissions?show=emails"]],
  }[user.role] as (Card | null)[]).filter((c): c is Card => !!c).slice(0, 3);

  const total: [string | number, string, string, boolean?][] = [[open.length, "Open", "/submissions"], [money(sum(open)), "Insured value", "/submissions"], [money(sum(late)), "Waiting over a day", "/submissions?show=over", late.length > 0], [week.length, "Decided this week", "/submissions?show=decided"]];
  /** Says why the first one comes first, in the terms the order is worked out from. */
  const start = (r: Row) => <>Start with {r.insured}. {r.reading === "failed" ? "The agents could not finish reading it" : <>{r.broker} has waited {r.waited}{r.reasons.length ? `${r.reasons.length > 1 ? "," : " and"} ${list(r.reasons)}` : ""}</>}.</>;
  let h = "", day: React.ReactNode = "", btn: [string, string] | null = null, nums = total, body: React.ReactNode = null, groups: [string, Line[]][] = [];
  const row = (r: Row, text: React.ReactNode, button: React.ReactNode) => <div className="it" key={r.id}><div><Link className="nm" href={href(r)}>{r.insured}</Link> <span className={r.late ? "red" : "mut"} style={{ marginLeft: 6 }}>{r.value ? `${money(r.value)}, ` : ""}waiting {r.waited}</span><WaitBar days={r.days} /><p>{text}{r.nudged && <> <span className="tag a">{r.holder === user.id ? "You were reminded" : "Reminder sent"}</span></>}</p></div>{button}</div>;
  const open_ = (r: Row, t: string) => <Link className="btn" href={`${href(r)}${r.tab === "emails" && user.role === "assistant" ? "?tab=emails" : ""}`}>{t}</Link>;
  const idea = (r: Row) => <><Ai />Suggested: {suggests(r.act, r.first)}. {r.why}</>;

  if (user.role === "assistant") {
    h = n ? `${word(n)} ${n === 1 ? "needs" : "need"} you.` : open.some((r) => r.reading) ? "The agents are reading." : "You’re up to date."; day = n ? start(top) : open.some((r) => r.reading) ? "Submissions appear here as each one is read." : "Everything is with a broker or an underwriter."; btn = n ? [top.step, `${href(top)}${top.tab === "emails" ? "?tab=emails" : ""}`] : null;
    body = mine.map((r) => row(r, r.line, open_(r, r.step)));
    groups = [["Being read", held(MAYA.id).filter((r) => r.reading && r.reading !== "failed").map(line)], ["With brokers", sent], [`With ${ROB.name}`, held(ROB.id).map(line)], [`With ${INGRID.name}`, held(INGRID.id).map(line)], ["Cover starting soon", cover.slice(0, 2)]];
  }
  if (user.role === "underwriter") {
    const by = week.filter((d) => d.decided.by === user.name), lates = mine.filter((r) => r.late);
    h = n ? `${word(n)} ${n === 1 ? "is" : "are"} ready for you.` : "Nothing is waiting for you."; day = n ? start(top) : "New submissions appear here once Maya has checked them."; btn = n ? ["Review and decide", href(top)] : null;
    nums = [[n, "Ready to decide", "/submissions?show=mine"], [money(sum(mine)), "Insured value", "/submissions?show=mine"], [money(sum(lates)), "Waiting over a day", "/submissions?show=minelate", lates.length > 0], [by.length, "You decided this week", "/submissions?show=bymine"]];
    body = mine.map((r) => row(r, idea(r), open_(r, "Review and decide")));
    groups = [[`With ${MAYA.name}, being prepared`, held(MAYA.id).map(line)], ["With brokers", sent], [`With ${INGRID.name}`, held(INGRID.id).map(line)]];
  }
  if (user.role === "senior") {
    const others = late.filter((r) => r.holder !== user.id);
    h = n ? `${word(n)} ${n === 1 ? "needs" : "need"} your authority.` : "Nothing needs your authority."; day = <>{n ? start(top) : ""} {word(others.length)} {others.length === 1 ? "other has" : "others have"} waited over a day.</>; btn = n ? ["Review and decide", href(top)] : null;
    body = <>{mine.map((r) => row(r, idea(r), open_(r, "Review and decide")))}{!n && <p className="empty">Nothing is waiting for your decision.</p>}
      {others.length > 0 && <><div className="hh rule" style={{ marginTop: 30 }}><h2>Waiting longest</h2><Link className="lk" href="/submissions?show=over">See all {late.length}</Link></div>{[...others].sort((a, b) => b.days - a.days).slice(0, 3).map((r) => row(r, `With ${r.holderName}. ${r.holder === MAYA.id ? r.line : r.why}`, <Remind id={r.id} name={r.holderName} done={r.nudged} key={r.id + r.nudged} />))}</>}</>;
    const person = (u: User): Line => [u.name, count(held(u.id).length, "submission"), `/submissions?show=${u === MAYA ? "maya" : "rob"}`];
    groups = [["By person", [person(MAYA), person(ROB)]], ["Cover starting soon", cover.slice(0, 3)]];
  }
  if (user.role === "compliance") {
    const against = week.filter((d) => d.decided.differs), broken = (await Promise.all(ids.map(async (id) => (await getRecord(id)).check.ok))).filter((ok) => !ok).length, t = top?.decided;
    h = n ? `${word(n)} ${n === 1 ? "record" : "records"} to read.` : "You’ve read everything."; day = t ? <>Start with {top.insured}. {t.by.split(" ")[0]} {DONE[t.act].toLowerCase()} it{t.differs ? <> when the agents suggested {({ quote: "quoting", decline: "declining", refer: "referring it", ask_broker: "asking the broker first" })[t.suggested]}</> : ""}.</> : "New decisions appear here as they are made."; btn = n ? ["Read the record", `/records/${top.id}`] : null;
    nums = [[week.length, "Decided this week", "/submissions?show=decided"], [against.length, "Went against the agents", "/submissions?show=against", against.length > 0], [week.filter((d) => !d.decided.reason).length, "Missing a reason", "/submissions?show=noreason"], [broken, "Changed after signing", "/submissions?show=changed", broken > 0]];
    body = mine.map((r) => <div className="it" key={r.id}><div><Link className="nm" href={`/records/${r.id}`}>{r.insured}</Link> <span className="mut" style={{ marginLeft: 6 }}>{money(r.value)}, {DONE[r.decided!.act].toLowerCase()} {r.decided!.on}</span><p><Ai />Suggested: {suggests(r.decided!.suggested)}. {r.decided!.by.split(" ")[0]} wrote: “{r.decided!.reason}”</p></div><Link className="btn" href={`/records/${r.id}`}>Read the record</Link></div>);
    groups = [[`With ${ROB.name}`, held(ROB.id).map(line)], [`With ${INGRID.name}`, held(INGRID.id).map(line)]];
  }
  const against = week.filter((d) => d.decided.differs).length, others = groups.filter((g) => g[1].length);
  return <main className="home" id="main"><Seen name={key} /><div className="top"><div className="in"><h1>{greeting()}, {first}. {h}</h1><p className="day"><span>{day}</span>{btn && <Link className="btn k" href={btn[1]}>{btn[0]}</Link>}</p>{user.role === "assistant" && <DropBar />}</div></div>
    <div className="in"><nav className="nums" aria-label="At a glance">{nums.map((x) => <Link key={x[1]} href={x[2]} className={x[3] ? "hot" : ""}><b>{x[0]}</b><span>{x[1]}</span></Link>)}</nav>
      {cards.length > 0 && <section className="ag"><div className="hh"><h2><Ai />Since you last looked</h2><span className="mut sm">{work.live ? "Counted from the agents’ own runs" : "Sample results. No live reads yet."}</span></div><div className="cards">{cards.map((c, i) => <Link key={c[0] + c[1]} href={c[3]} style={{ "--g": ["#fbe3da", "#d3e1f3", "#f8e2cd"][i] } as React.CSSProperties}><span><small>{c[0]}</small><b>{c[1]}</b></span><span>{cap(c[2])}<Ic n="arrow-right" s={14} /></span></Link>)}</div></section>}
      <div className="cols"><div><div className="hh rule"><h2>Needs you</h2></div>{n || user.role === "senior" ? body : <p className="empty">Nothing right now.</p>}</div>
        <aside>{user.role === "compliance" ? <AgreeChart ok={week.length - against} against={against} now={now} /> : <WaitChart average={average} now={now} />}
          <section className="soon"><h2 className="rule">Waiting on others</h2>{others.map(([g, lines]) => <div key={g}><h3>{g}</h3>{lines.map((l) => <Link key={l[0] + l[2]} href={l[2]}>{l[0]}<span className={l[3] ? "red" : "mut"}>{l[1]}</span></Link>)}</div>)}{!others.length && <p className="empty">Nobody is holding anything.</p>}</section></aside></div></div></main>;
}

/** What other people did that this person will care about, newest first. */
function change(user: User, news: Ev[], find: (id: string) => Row): Card[] {
  const out: Card[] = [], seen = new Set<string>(), one = (e: Ev, c: Card) => { if (!seen.has(e.id)) { seen.add(e.id); out.push(c); } };
  const passed = news.filter((e) => e.type === "passed_on" && find(e.id)?.holder === ROB.id);
  for (const e of news) {
    const r = find(e.id); if (!r) continue;
    const go = r.decided ? `/records/${r.id}` : href(r), who = e.actor.split(" ")[0];
    if (e.type === "reminded" && r.holder === user.id && r.nudged) one(e, ["Reminder", r.insured, `${who} asked you to look at it`, go]);
    if (e.type === "reply_added" && user.role === "assistant" && r.holder === user.id) one(e, ["New reply", `${r.contact}, about ${short(r)}`, r.gap.n || r.asks ? r.gap.title : "Nothing is missing now", go]);
    if (e.type === "decided" && user.role === "senior" && e.decision === "refer" && r.holder === user.id) one(e, ["Referred to you", r.insured, `${who} asked for your decision. ${r.why.replace(/\.$/, "")}`, go]);
    if (e.type === "decided" && user.role === "underwriter" && r.decided) one(e, [`${DONE[r.decided.act]} by ${who}`, r.insured, "The record has the reason", go]);
  }
  if (user.role === "underwriter" && passed.length) out.push(["Passed to you", passed.length === 1 ? passed[0].insured : count(new Set(passed.map((e) => e.id)).size, "submission"), `Checked by ${MAYA.name}`, passed.length === 1 ? `/submissions/${passed[0].id}` : "/submissions?show=mine"]);
  return out;
}
