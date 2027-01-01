import Link from "next/link";
import { cookies } from "next/headers";
import { WaitBar } from "@/components/bits";
import { Digest, type Did, type News, type Stage } from "@/components/digest";
import { Flow, type FlowItem } from "@/components/flow";
import { AgreeChart, WaitChart } from "@/components/chart";
import { DropBar, Remind } from "@/components/desk";
import { Ai, Ic } from "@/components/icons";
import { Seen } from "@/components/seen";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { withUnderwriter } from "@/lib/filters";
import { HELEN, INGRID, MAYA, ROB, getDesk, getFigures, time } from "@/lib/desk";
import type { Action, User } from "@/lib/domain";
import { total as sum } from "@/lib/figures";
import { getRecord } from "@/lib/submissions";
import { DONE, cap, count, list, money, worth, monthDay, needs, nextStep, suggests, word, type Row } from "@/lib/view";

export const metadata = { title: "Home" };
type Line = [name: string, value: string, href: string, hot?: boolean];
type Ev = { id: string; insured: string; at: string; actor: string; type: string; decision: string | null; reason: string | null };
const href = (r: Row) => `/submissions/${r.id}`, short = (r: Row) => r.insured.split(" ")[0];
const greeting = () => { const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" })) % 24; return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

export default async function Home({ searchParams }: { searchParams: Promise<{ look?: string }> }) {
  const look = (await searchParams).look ?? "G";
  const user = await requireUser(), { subs, rows, now } = await getDesk(), F = await getFigures(), { open, week, late, work, average, held } = F, mine = needs(user, rows), next = nextStep(user, rows), top = mine[0], n = mine.length, first = user.name.split(" ")[0];
  const key = `seen_${user.id}`, left = Number((await cookies()).get(key)?.value) || Date.now() - 86_400_000;
  const ids = subs.map((s) => s.id);
  const events = await q<Ev>(`select e.submission_id as id, s.insured, e.at, e.actor, e.type, case when e.type = 'decided' then e.payload::jsonb->>'decision' end as decision, case when e.type = 'decided' then e.payload::jsonb->>'reason' end as reason
    from events e join submissions s on s.id = e.submission_id where e.submission_id = any($1) and e.type in ('passed_on','decided','reply_added','reminded','broker_asked') and e.at > $2 order by e.at desc`, [ids, new Date(left).toISOString()]);
  const news = events.filter((e) => e.actor !== user.name), find = (id: string) => rows.find((r) => r.id === id)!;
  const line = (r: Row): Line => [r.insured, r.reading === "running" || r.reading === "waiting" ? "Being read" : r.waited, href(r), r.late], sent = held("broker").map((r): Line => [r.insured, "Email sent", href(r)]);
  const cover = [...open].filter((r) => r.starts && Date.parse(r.starts) - now.getTime() < 31 * 86_400_000).sort((a, b) => a.starts!.localeCompare(b.starts!)).map((r): Line => [r.insured, monthDay(r.starts!), href(r)]);

  const above = user.role !== "assistant" && user.role !== "compliance";
  /* What changed, from the record, and what the agents did, from their runs. */
  const people = change(user, news, find);
  // Counted from the stored results: gaps and disagreements in the documents, and the points the agents raised.
  const caught = new Map(F.points(open).map((x) => [x.r.id, x.n])), all = [...caught.values()].reduce((a, x) => a + x, 0), mails = open.filter((r) => r.asks), steps = open.filter(withUnderwriter);
  const ready = new Map<string, string>(user.role === "assistant" ? mails.map((r) => [r.id, r.contact]) : user.role === "compliance" ? steps.map((r) => [r.id, r.insured]) : mine.map((r) => [r.id, r.insured]));
  const read = new Map(F.reads.map((x) => [x.r.id, x.result.facts.filter((f) => !f.enteredBy).length]));
  const did = work.done.filter((s) => s.docs > 0).map((s): Did => ({ id: s.id, name: s.insured ?? "New submission", href: `/${find(s.id)?.decided ? "records" : "submissions"}/${s.id}`, docs: s.docs, values: read.get(s.id) ?? 0, caught: caught.get(s.id) ?? 0, end: ready.get(s.id), then: !ready.has(s.id) ? "" : user.role === "assistant" ? `The email to ${ready.get(s.id)} is ready` : user.role === "compliance" ? "The next step is suggested" : "It is ready for you" }));
  const last: Stage = user.role === "assistant" ? { icon: "email", n: mails.length, label: `${mails.length === 1 ? "Email" : "Emails"} ready`, sub: "Sent only if you approve", unit: `for you to approve`, href: "/submissions?show=emails" }
    : user.role === "compliance" ? { icon: "steps", n: steps.length, label: `${steps.length === 1 ? "Step" : "Steps"} suggested`, sub: "An underwriter decides", unit: `waiting for a person`, href: "/submissions?show=uw" }
    : { icon: "decide", n: mine.length, label: "Ready for you", sub: "The decision is yours", unit: mine.length === 1 ? "decision to make" : "decisions to make", href: "/submissions?show=mine" };
  const stages: Stage[] = [{ icon: "files", n: work.documents, label: `${work.documents === 1 ? "Document" : "Documents"} read`, sub: `${count(work.done.length, "submission")}${work.average ? `, about ${time(work.average)} each` : ""}`, href: "/submissions" },
    { icon: "caught", n: all, label: `${all === 1 ? "Thing" : "Things"} caught`, sub: `In ${count(caught.size, "submission")}`, href: "/submissions?show=missing" }, last];
  const sentBy = user.role === "compliance" ? F.asked.slice(0, 1).map((x): News => ({ who: MAYA.name, text: `Maya sent an email to ${x.r.contact}, about ${x.r.insured}`, href: "/inbox" })) : [];
  const told = [...people.slice(0, 2), ...sentBy];

  const total: [string | number, string, string, boolean?][] = [[open.length, "Open", "/submissions"], [money(sum(open)), "Insured value", "/submissions"], [money(sum(late)), "Value waiting over a day", "/submissions?show=over", late.length > 0], [week.length, "Decided this week", "/records?show=week"]];
  /** Says why the first one comes first, in the terms the order is worked out from. */
  const start = (r: Row) => <>Start with {r.insured}. {r.reading === "failed" ? "The agents could not finish reading it" : user.role === "assistant" && r.replied ? `${r.first} has replied, ${r.settle ? "and one answer is yours to choose" : "so it can move on"}` : <>The broker has waited {r.waited}{r.reasons.length ? `${r.reasons.length > 1 ? "," : " and"} ${list(r.reasons)}` : ""}</>}.</>;
  let h = "", day: React.ReactNode = "", btn: [string, string] | null = null, nums = total, body: React.ReactNode = null, groups: [string, Line[]][] = [];
  const row = (r: Row, text: React.ReactNode, button: React.ReactNode) => <div className="it" key={r.id}><div><Link className="nm" href={href(r)}>{r.insured}</Link><div className="wt"><span className={r.late ? "red" : "mut"}>{r.value ? `${worth(r)}, ` : ""}waiting {r.waited}</span><WaitBar days={r.days} /></div>{above && <span className="mut sm" style={{ display: "block" }}>{r.broker}{r.starts ? `, cover starts ${monthDay(r.starts)}` : ""}</span>}<p>{text}{r.nudged && <> <span className="tag a">{r.holder === user.id ? "You were reminded" : "Reminder sent"}</span></>}</p></div>{button}</div>;
  const higher: [string, Line[]][] = [HELEN, INGRID].map((u) => [`With ${u.name}`, held(u.id).map(line)]);
  const open_ = (r: Row, t: string) => <Link className="btn" href={`${href(r)}${user.role !== "assistant" ? "" : r.settle ? "?go=settle" : r.tab === "emails" ? "?tab=emails" : ""}`}>{t}</Link>;
  const idea = (r: Row) => r.referredBy && r.act === "refer" ? <>{r.referredBy.split(" ")[0]} referred it to you. {r.why}</> : <><Ai />Agents suggest: {suggests(r.act, r.first)}. {r.why}</>;

  if (user.role === "assistant") {
    h = n ? `${word(n)} ${n === 1 ? "needs" : "need"} you.` : open.some((r) => r.reading) ? "The agents are reading." : "You’re up to date."; day = n ? start(top) : open.some((r) => r.reading) ? "Submissions appear here as each one is read." : "Everything is with a broker or an underwriter."; btn = n ? [top.step, next.path] : null;
    body = mine.map((r) => row(r, r.line, open_(r, r.step)));
    groups = [["Being read", held(MAYA.id).filter((r) => r.reading && r.reading !== "failed").map(line)], ["With brokers", sent], [`With ${ROB.name}`, held(ROB.id).map(line)], ...higher, ["Cover starting soon", cover.slice(0, 2)]];
  }
  if (user.role === "underwriter") {
    const by = week.filter((d) => d.decided.by === user.name), lates = mine.filter((r) => r.late);
    h = n ? `${word(n)} ${n === 1 ? "is" : "are"} ready for you.` : "Nothing is waiting for you."; day = n ? start(top) : "New submissions appear here once Maya has checked them."; btn = n ? ["Review and decide", next.path] : null;
    nums = [[n, "Ready to decide", "/submissions?show=mine"], [money(sum(mine)), "Insured value", "/submissions?show=mine"], [money(sum(lates)), "Value waiting over a day", "/submissions?show=minelate", lates.length > 0], [by.length, "You decided this week", "/records?show=bymine"]];
    body = mine.map((r) => row(r, idea(r), open_(r, "Review and decide")));
    groups = [[`With ${MAYA.name}, being prepared`, held(MAYA.id).map(line)], ["With brokers", sent], ...higher];
  }
  if (user.role === "senior" || user.role === "chief") {
    const others = late.filter((r) => r.holder !== user.id);
    h = n ? `${word(n)} ${n === 1 ? "needs" : "need"} your decision.` : "Nothing needs your decision."; day = <>{n ? start(top) : ""} {word(others.length)} {others.length === 1 ? "other has" : "others have"} waited over a day.</>; btn = n ? ["Review and decide", next.path] : null;
    body = <>{mine.map((r) => row(r, idea(r), open_(r, "Review and decide")))}{!n && <p className="empty">Nothing is waiting for your decision.</p>}
      {others.length > 0 && <><div className="hh rule" style={{ marginTop: 30 }}><h2>Waiting longest</h2><Link className="lk" href="/submissions?show=over">See all {late.length}</Link></div>{[...others].sort((a, b) => b.days - a.days).slice(0, 3).map((r) => row(r, `With ${r.holderName}. ${r.holder === MAYA.id ? r.line : r.why}`, <Remind id={r.id} name={r.holderName} done={r.nudged} key={r.id + r.nudged} />))}</>}</>;
    const person = (u: User): Line => [u.name, count(held(u.id).length, "submission"), `/submissions?show=${u.name.split(" ")[0].toLowerCase()}`];
    groups = [["By person", [MAYA, ROB, HELEN, INGRID].filter((u) => u.id !== user.id).map(person)], ["Cover starting soon", cover.slice(0, 3)]];
  }
  if (user.role === "compliance") {
    const { against } = F, broken = (await Promise.all(ids.map(async (id) => (await getRecord(id)).check.ok))).filter((ok) => !ok).length, t = top?.decided;
    h = n ? `${word(n)} ${n === 1 ? "record" : "records"} to read.` : "You’ve read everything."; day = t ? <>Start with {top.insured}. {t.by.split(" ")[0]} {DONE[t.act].toLowerCase()} it{t.differs ? <> when the agents suggested {({ quote: "quoting", decline: "declining", refer: "referring it", ask_broker: "asking the broker first" })[t.suggested]}</> : ""}.</> : "New decisions appear here as they are made."; btn = n ? ["Read the record", next.path] : null;
    nums = [[week.length, "Decided this week", "/records?show=week"], [against.length, "Went against the agents", "/records?show=againstweek", against.length > 0], [F.decided.filter((d) => !d.decided.reason).length, "Missing a reason", "/records?show=noreason"], [broken, "Altered after the decision", "/records?show=changed", broken > 0]];
    body = mine.map((r) => <div className="it" key={r.id}><div><Link className="nm" href={`/records/${r.id}`}>{r.insured}</Link> <span className="mut" style={{ marginLeft: 6 }}>{worth(r)}, {DONE[r.decided!.act].toLowerCase()} {r.decided!.on}</span><p><Ai />Agents suggested: {suggests(r.decided!.suggested)}. {r.decided!.by.split(" ")[0]} wrote: “{r.decided!.reason}”</p></div><Link className="btn" href={`/records/${r.id}`}>Read the record</Link></div>);
    groups = [[`With ${ROB.name}`, held(ROB.id).map(line)], ...higher];
  }
  /* The flow picture: where the open value sits, or, for compliance, how each decision compares with what the agents suggested. */
  const people_ = [MAYA, ROB, HELEN, INGRID].map((u) => u.name), act = (a: Action | null): string => (a ? { quote: "Quote", decline: "Decline", refer: "Refer", ask_broker: "Ask the broker" }[a] : "Being read"), nexts = ["Ask the broker", "Quote", "Refer", "Decline", "Being read"];
  const lead = (list: FlowItem[], say: (g: FlowItem[], k: string, i: number) => string) => Object.fromEntries([0, 1].flatMap((i) => [...new Set(list.map((x) => x.to[i]))].map((k) => [`${i}${k}`, say(list.filter((x) => x.to[i] === k), k, i)])));
  const least = sum(open) * 0.03 || 1, openFlow = open.map((r): FlowItem => ({ id: r.id, name: r.insured, href: href(r), n: Math.max(r.value, least), tag: r.value ? money(r.value) : "", hot: r.late, to: [r.holder === "broker" ? "With the broker" : r.holderName, act(r.act)], note: `${r.insured}${r.value ? `, ${money(r.value)}` : ""}. ${r.holder === "broker" ? "With the broker" : `With ${r.holderName.split(" ")[0]}, waiting ${r.waited}`}. ${r.act ? `Agents suggest: ${suggests(r.act, r.first)}.` : ""}` }));
  const doneFlow = F.decided.map((r): FlowItem => ({ id: r.id, name: r.insured, href: `/records/${r.id}`, n: 1, tag: r.decided.by.split(" ")[0], hot: r.decided.differs, to: [act(r.decided.suggested), DONE[r.decided.act]], note: `${r.insured}. Agents suggested: ${suggests(r.decided.suggested)}. ${r.decided.by.split(" ")[0]} ${DONE[r.decided.act].toLowerCase()} it.` }));
  const flow = user.role === "compliance" ? doneFlow.length > 1 && <Flow title="From suggestion to decision" sub="Each decision, what the agents suggested, and what the person did." heads={["Decided", "Agents suggested", "A person"]} order={[nexts, [DONE.quote, DONE.refer, DONE.decline]]} items={doneFlow} hot="Went against the agents" lead={lead(doneFlow, (g, k, i) => (i ? `${k}: ${count(g.length, "decision")}.` : `The agents suggested this ${count(g.length, "time")}: ${k.toLowerCase()}. ${g.filter((x) => x.hot).length || "None"} went another way.`))} />
    : openFlow.length > 1 && <Flow title={`Where the ${money(sum(open))} is`} sub="Each open submission, who has it, and what the agents suggest." heads={["Submission", "Who has it", "Agents suggest"]} order={[[...people_, "With the broker"], nexts]} items={openFlow} hot="Waiting over a day" lead={lead(openFlow, (g, k, i) => `${i ? `Agents suggest: ${k.toLowerCase()}` : k}. ${count(g.length, "submission")}, ${money(sum(open.filter((r) => g.some((x) => x.id === r.id))))}.`)} />;
  const others = groups.filter((g) => g[1].length);
  return <main className="home" id="main"><Seen name={key} /><div className="top"><div className="in"><h1>{greeting()}, {first}. {h}</h1><p className="day"><span>{day}</span>{btn && <Link className="btn k" href={btn[1]}>{btn[0]}</Link>}</p>{user.role === "assistant" && <DropBar />}</div></div>
    <div className="in"><nav className="nums" aria-label="At a glance">{nums.map((x) => <Link key={x[1]} href={x[2]} className={x[3] ? "hot" : ""}><b>{x[0]}</b><span>{x[1]}</span></Link>)}</nav>
      {did.length > 0 && <section className="ag"><div className="hh"><h2><Ai />Since you last looked</h2><span className="mut sm">{work.live ? "Counted from the agents’ own runs" : "Sample results. No live reads yet."}</span></div><Digest look={look} every={work.average ? `About ${time(work.average)} each` : count(work.done.length, "submission")} mine={user.role === "compliance" ? "With an underwriter" : "Waiting for you"} tail={user.role === "assistant" ? `${last.n === 1 ? "email" : "emails"} for you to approve` : user.role === "compliance" ? `next ${last.n === 1 ? "step" : "steps"} for a person` : `${last.n === 1 ? "decision" : "decisions"} to you`} did={did} stages={stages} ends="Each line on the left is a document. Point at one to follow its submission." news={told} /></section>}
      <div className="cols"><div><div className="hh rule"><h2>Needs you</h2></div>{n || user.role === "senior" || user.role === "chief" ? body : <p className="empty">Nothing right now.</p>}{flow}</div>
        <aside>{user.role === "compliance" ? <AgreeChart ok={F.matched.length} against={F.against.length} now={now} /> : <WaitChart average={average} now={now} more={<Link className="lk" href="/reports">See reports</Link>} />}
          <section className="soon"><h2 className="rule">Waiting on others</h2>{others.map(([g, lines]) => <div key={g}><h3>{g}</h3>{lines.map((l) => <Link key={l[0] + l[2]} href={l[2]}>{l[0]}<span className={l[3] ? "red" : "mut"}>{l[1]}</span></Link>)}</div>)}{!others.length && <p className="empty">Nobody is holding anything.</p>}</section></aside></div></div></main>;
}

/** What other people did that this person will care about, newest first. */
function change(user: User, news: Ev[], find: (id: string) => Row): News[] {
  const out: News[] = [], seen = new Set<string>(), one = (e: Ev, c: News) => { if (!seen.has(e.id)) { seen.add(e.id); out.push(c); } };
  const passed = news.filter((e) => e.type === "passed_on" && find(e.id)?.holder === ROB.id);
  for (const e of news) {
    const r = find(e.id); if (!r) continue;
    const go = r.decided ? `/records/${r.id}` : href(r), who = e.actor.split(" ")[0];
    if (e.type === "reminded" && r.holder === user.id && r.nudged) one(e, { who: e.actor, text: `${who} asked you to look at ${r.insured}`, href: go });
    if (e.type === "reply_added" && user.role === "assistant" && r.holder === user.id) one(e, { who: r.contact, text: `${r.contact} replied about ${r.insured}. ${r.gap.n || r.asks ? r.gap.title : "Nothing is missing now"}`, href: go });
    if (e.type === "decided" && (user.role === "senior" || user.role === "chief") && e.decision === "refer" && r.holder === user.id) one(e, { who: e.actor, text: `${who} referred ${r.insured} to you. ${r.why.replace(/\.$/, "")}`, href: go });
    if (e.type === "decided" && user.role === "underwriter" && r.decided) one(e, { who: e.actor, text: `${who} ${DONE[r.decided.act].toLowerCase()} ${r.insured}. The record has the reason`, href: go });
  }
  if (user.role === "underwriter" && passed.length) out.push({ who: MAYA.name, text: `Maya checked ${passed.length === 1 ? passed[0].insured : count(new Set(passed.map((e) => e.id)).size, "submission")} and passed ${passed.length === 1 ? "it" : "them"} to you`, href: passed.length === 1 ? `/submissions/${passed[0].id}` : "/submissions?show=mine" });
  return out;
}
