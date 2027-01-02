/**
 * Intelligence Agent: answers a question from the team's own files. It can read, but it has no tool that changes anything.
 * It starts from the figures the pages show. Code then checks the answer against what it read, and an answer that does not hold up is not shown.
 */
import { z } from "zod";
import { type RecordHit, type User } from "../domain";
import { q } from "../db";
import { visitor } from "../visitor";
import { getFigures } from "../desk";
import { DONE, tabName } from "../format";
import { AnswerError, defineTool, runAgent, waits } from "../gemini";
import { DayError, usedUpToday } from "../limits";
import { plainValue, totalInsuredValue } from "../guidelines";
import { inPlaces } from "../schedule";
import { deskNow, getDocs, getRecord, getRun } from "../submissions";
import { recordTools } from "../tools/records";
import { cite, deskFacts, linesOf, lossRun, ourRecords, queue, unfounded, type Line, type Seen } from "./desk-facts";
import { OVER, fromFigures } from "./from-figures";
import { COMMON } from "./shared";

export const INTELLIGENCE_PROMPT = `${COMMON}

You are the Intelligence Agent. Answer a question from a member of the underwriting team, using only <desk>, <opened> and what your tools return.
- <desk> holds every submission with who has it, how long the broker has waited, its value and its decision, already worked out. It is right. Copy its figures and its order. Do not calculate, estimate or compare dates yourself.
- Only open submissions wait for us. A closed one is decided, and nobody is waiting on it.
- Keep each reason with the thing it explains. A submission is over the limit only because of its insured value, so give the value. What the checks found on it is why the agents suggest something, not why it is over the limit.
- Look up only what <desk> and <opened> do not hold. Ask for everything you need in one turn.
- Check what the question assumes. If it takes something for granted that the records do not show, say that first. For example, if someone asks what we charged a business that Tarnfield never insured, say that we never insured it.
- A loss run belongs to the insurer that issued it. Its premiums and claims are that insurer's, not Tarnfield's. What Tarnfield did is only in tarnfield_records and the submission's own history.
- If the records do not hold the answer, set found to false, say plainly that you could not find it, and say what you looked at. Never fill a gap with something close.
- Answer first, in one to four short sentences. Use a short list only when there are several items. Call people, businesses and documents by name, not by code.
- sources: what the answer rests on. Cite the line that states the fact: every detail, claim and premium in <opened> has a source such as TF-2041/L1, and a line of a document is cited as TF-2041/D1:12. Beside those there are submission ids (TF-2041), for what is about the file as a whole, record refs (P-20417, S-6120), appetite guide ids (G-03), or DESK for a total or a ranking from <desk>. Each one has to support what you say.
- Do not make or predict a decision. If asked what to decide, set out what the file shows and say the decision belongs to the underwriter.
- If the question has nothing to do with submissions, underwriting or these records, say that you can only help with those.`;
const Output = z.object({ answer: z.string(), found: z.boolean(), sources: z.array(z.string()) });
export type Source = { ref: string; label: string; href?: string; text?: string };
export type Answer = { answer: string; sources: Source[]; model: string; secs: number; /** Set when no answer held up, so none is given. */ unsure?: boolean; /** Set when code answered from the figures, with why Gemini did not. */ instead?: string };
export type Before = { question: string; answer: string };
type Asked = { user: User; current?: string; before?: Before; /** Says what is being looked at, while the person waits. */ note?: (text: string) => void; signal?: AbortSignal; ms?: number };
/** The server may take 120 seconds. An answer takes 90 at most, so it is never cut off on the way. */
export const ASK_MS = 90_000;
const UNSURE = "I couldn’t back up an answer to this from the files and records, so I won’t guess. Try naming the submission, or ask it another way.";

/** For a question the figures can answer too, nobody waits longer than this for Gemini. */
const OWN_MS = 35_000;
/** Asks the agent. One of our own suggested questions always gets an answer: from the figures, and marked so, when the agent has none. */
export async function answerTo(question: string, asked: Asked): Promise<Answer> {
  const t0 = Date.now(), F = await getFigures(), own = fromFigures(question, F), instead = (why: string): Answer => ({ ...own!, model: "figures", secs: (Date.now() - t0) / 1000, instead: why });
  if (!own) return intelligenceAgent(question, asked);
  try {
    if (await usedUpToday()) throw new DayError();
    const a = await intelligenceAgent(question, { ...asked, ms: OWN_MS });
    return a.unsure ? instead("Gemini’s answer didn’t match the files") : a;
  } catch (e) {
    if (asked.signal?.aborted) throw e;
    console.error(e);
    return instead(e instanceof DayError ? "today’s free Gemini limit is used up" : "Gemini was too busy");
  }
}
/** The same, for someone who has used up their questions for today. */
export async function withoutGemini(question: string, why: string): Promise<Answer | undefined> {
  const own = fromFigures(question, await getFigures());
  return own && { ...own, model: "figures", secs: 0, instead: why };
}

export async function intelligenceAgent(question: string, { user, current, before, note = () => {}, signal, ms = ASK_MS }: Asked): Promise<Answer> {
  const t0 = Date.now(), slow = new AbortController(), timer = setTimeout(() => slow.abort(new AnswerError("This took too long, so it was stopped.")), ms), either = signal ? AbortSignal.any([signal, slow.signal]) : slow.signal;
  try {
    note("Checking today’s desk");
    const F = await getFigures(), rows = [...F.open, ...F.decided], find = (id: string) => rows.find((r) => r.id === id), records = new Map<string, RecordHit>(), texts = new Map<string, string>(), summaries: string[] = [], opened = new Map<string, unknown>(), lines: Line[] = [], names = new Map<string, string>(), queued = queue(F);
    let history = "";
    const seen: Seen = { text: "", premiums: [], open: F.open, closed: F.decided, longest: queued[0], ...(OVER.test(question.trim()) ? { over: F.open.filter((r) => r.limit).map((r) => r.insured) } : {}) };
    const keep = <T,>(x: T): T => { seen.text += `\n${JSON.stringify(x)}`; return x; }, none = "No submission has that id.";
    const open = async (id: string) => {
      const r = find(id); if (!r) return none;
      note(`Opening ${r.insured}`);
      const x = (await getRun(id))?.result, ours = ourRecords(r.insured, x); ours.forEach((h) => records.set(h.ref, h));
      if (x) seen.premiums.push({ insured: r.insured, items: x.premiums, ours: ours.some((h) => h.kind === "policy") });
      if (x) { lines.push(...linesOf(id, x)); for (const d of await getDocs(id)) { names.set(`${id} ${d.ref}`, tabName(d.filename, r.first)); d.lines.forEach((l) => texts.set(`${id} ${d.ref} ${l.n}`, l.text)); }
        const ls = lossRun(x, ours); summaries.push(JSON.stringify([ls.totals, ls.insured_value, x.checks.map((c) => c.detail)])); }
      const file = { id, insured: r.insured, broker: r.broker, contact: r.contact, state: r.decided ? `Closed. ${DONE[r.decided.act]} by ${r.decided.by}` : r.holder === "broker" ? "Open, with the broker" : `Open, with ${r.holderName}`,
        tarnfield_records: ours.length ? ours.map((h) => `${h.ref} ${h.kind}: ${h.title}. ${h.body}`) : "Tarnfield has never insured or quoted this business before, as far as our records show.", ...(x ? {
          details: x.facts.map((f) => ({ ...(f.enteredBy ? {} : { source: `${id}/${f.id}` }), detail: f.key, location: f.location || undefined, value: plainValue(f), from: f.enteredBy ? `entered by ${f.enteredBy.name}` : f.doc })), insured_value: totalInsuredValue(x.facts).total, loss_run: lossRun(x, ours, id), missing_or_conflicting: r.gap.n ? `${r.gap.title}. ${r.gap.note}` : "nothing",
          checks: x.checks.map((c) => `${c.id} ${c.title}: ${c.result}. ${c.detail}`), findings: x.findings.map((f) => `${f.title}. ${f.detail}`), risk: x.risk, recommendation: x.recommendation && { ...x.recommendation, broker_email: undefined } } : { details: "This is a short sample record with no documents, or the agents have not read it yet." }) };
      opened.set(id, file); return keep(file);
    };
    const says: Record<string, (i: any) => string> = { search_policy_system: (i) => `Searching our policies for ${i.name || i.address}`, get_broker: (i) => `Looking up ${i.name}`, lookup_hazard: (i) => `Checking the hazard data for ${String(i.address).split(",")[0]}`, search_appetite_guide: () => "Reading the appetite guide" };
    const tools = [
      ...recordTools(records).map((t) => ({ ...t, run: async (i: any) => { note(says[t.name](i)); return keep(await t.run(i)); } })),
      defineTool("open_submission", "Opens one submission: details, appetite guide checks, findings, risk factors, the loss run, what Tarnfield has on record, and the recommendation.", z.object({ id: z.string().describe("Submission id, such as TF-2041") }), (i) => opened.get(i.id) ?? open(i.id)),
      defineTool("read_documents", "Returns the full text of a submission's documents, as the broker sent them. A loss run in them was issued by another insurer.", z.object({ id: z.string() }), async (i) => { const r = find(i.id); if (!r) return none; note(`Reading ${r.insured}’s documents`); if (!opened.has(i.id)) await open(i.id); const docs = await getDocs(i.id);
        if (!lines.some((l) => l.ref.startsWith(`${i.id}/D`))) lines.push(...docs.flatMap((d) => d.lines.map((l) => ({ ref: `${i.id}/${d.ref}:${l.n}`, id: i.id, doc: d.ref, line: l.n, says: l.text }))));
        return keep(docs.map((d) => ({ document: d.ref, filename: d.filename, text: d.lines.map((l) => `${l.n}| ${l.text}`).join("\n").slice(0, 20_000) }))); }),
      defineTool("read_history", "Returns what happened to a submission: who did what, when, and the reasons given for decisions.", z.object({ id: z.string() }), async (i) => {
        const r = find(i.id); if (!r) return none;
        note(`Reading the record of ${r.insured}`);
        const facts = (await getRun(i.id))?.result?.facts ?? [];
        const told = (await getRecord(i.id)).events.filter((e) => e.type !== "looked_up").map((e) => { const p = JSON.parse(e.payload); return { at: e.at, who: `${e.actor}, ${e.role}`, what: inPlaces(e.summary, facts), reason: p.reason }; });
        history += JSON.stringify(told); return keep(told);
      }),
    ];
    // What the question is plainly about is opened before the agent starts, which saves it a request.
    const about = (text: string) => rows.filter((r) => r.insured.split(" ")[0].length > 3 && text.toLowerCase().includes(r.insured.split(" ")[0].toLowerCase())).slice(0, 2), now = about(question), named = now.length ? now : about(before?.question ?? "");
    for (const id of new Set([...(named.length ? named.map((r) => r.id) : current && find(current) ? [current] : [])])) await open(id);
    const desk = deskFacts(F, user); seen.text += `\n${desk}\n${question}\n${before?.question ?? ""}\n${before?.answer ?? ""}`;
    const textAt = (l: Line) => texts.get(`${l.id} ${l.doc} ${l.line}`)?.slice(0, 160);
    /** What the answer may rest on without a line of its own: the desk's figures, totals and checks, and our records that it cites. */
    const loose = (d: z.infer<typeof Output>) => [desk, question, before?.question, before?.answer, history, ...summaries, ...[...records].filter(([ref]) => d.sources.includes(ref)).map(([, h]) => `${h.title} ${h.body}`)].join("\n");
    const known = (refs: string[], answer: string): Source[] => {
      // A business the answer names is a source, whether or not the agent listed it.
      const all = [...new Set([...refs, ...rows.filter((r) => answer.toLowerCase().includes(r.insured.toLowerCase())).map((r) => r.id)])];
      return all.flatMap((ref): Source[] => {
        const line = lines.find((l) => l.ref === ref);
        if (line) return [{ ref, label: `${find(line.id)!.insured}, ${names.get(`${line.id} ${line.doc}`) ?? line.doc}, line ${line.line}`, href: `/submissions/${line.id}?src=${encodeURIComponent(ref.split("/")[1])}`, text: textAt(line) }];
        const r = find(ref), h = records.get(ref);
        if (r) return [{ ref, label: r.insured, href: r.decided ? `/records/${ref}` : `/submissions/${ref}` }];
        if (ref === "DESK") return [{ ref: "Desk", label: "Today’s figures", href: "/reports" }];
        return h ? [{ ref, label: h.title, ...(h.kind === "guideline" ? { href: `/guide#${ref}` } : { text: h.body }) }] : [];
      });
    };
    /** A line that states a figure in the answer is added when the agent left it out. */
    const full = (d: z.infer<typeof Output>) => cite(d.answer, d.sources, lines, loose(d));
    const faults = (d: z.infer<typeof Output>) => [...unfounded(question, d.answer, seen), ...(d.found && !known(d.sources, d.answer).length ? ["The answer names no source that exists. Give the ids it rests on, or set found to false."] : [])];
    note("Working out the answer");
    const r = await waits.run(async (n) => { if (n) note(n.replace(/^\S*gemini\S*/i, "Gemini")); }, () => runAgent({
      system: INTELLIGENCE_PROMPT, output: Output, tools, maxLookups: 4, signal: either,
      review: (d) => { note("Checking the answer against its sources"); const { left } = full(d); return [...faults(d), ...(left.length && d.found ? [`No source you gave shows ${left.join(", ")}. Cite the line that states it, such as TF-2041/L1 or TF-2041/D1:12, or leave it out.`] : [])].join(" ") || null; },
      user: `${desk}\n${opened.size ? `<opened>\n${JSON.stringify([...opened.values()])}\n</opened>\n` : ""}${current && find(current) ? `The person has ${find(current)!.insured} (${current}) open.\n` : ""}${before ? `Just before this they asked: ${before.question}\nYou answered: ${before.answer}\n` : ""}Question: ${question}`,
    }));
    const bad = faults(r.data).length > 0;
    return { answer: bad ? UNSURE : r.data.answer, sources: bad ? [] : known([...r.data.sources, ...full(r.data).add], r.data.answer), model: r.model, secs: (Date.now() - t0) / 1000, ...(bad ? { unsure: true } : {}) };
  } finally { clearTimeout(timer); }
}
/** What the page showed under a question: an answer, or why there was none. */
export type Shown = { a?: Answer; error?: string };
/** Keeps a question with what was shown. Only an answer the agent gave itself counts as answered. */
export async function logQuestion(user: string, question: string, shown: Shown, chat?: string, about?: string) {
  const a = shown.a;
  await q("insert into questions (asked_by, question, answer, visitor, chat, desk, about, shown) values ($1,$2,$3,$4,$5,$6,$7,$8)", [user, question, a && !a.unsure && !a.instead ? JSON.stringify(a) : null, await visitor(), chat ?? null, await deskNow(), about ?? null, JSON.stringify(shown)]);
}
/** How many questions this agent was asked, and how many it answered. */
export async function questionsSoFar() { return (await q<{ asked: number; answered: number }>("select count(*)::int as asked, count(answer)::int as answered from questions where $1::text is null or visitor = $1", [await visitor()]))[0]; }

export type Past = { chat: string; question: string; at: string; more: number };
const OURS = "asked_by = $1 and desk = $2 and ($3::text is null or visitor = $3) and chat is not null";
/** This person's earlier pages of questions on this desk, the newest first. */
export async function pastChats(user: string): Promise<Past[]> {
  const rows = await q<{ chat: string; question: string; at: Date; n: number }>(`select chat, (array_agg(question order by at))[1] as question, max(at) as at, count(*)::int as n from questions where ${OURS} group by chat order by max(at) desc limit 12`, [user, await deskNow(), await visitor()]);
  return rows.map((r) => ({ chat: r.chat, question: r.question, at: new Date(r.at).toISOString(), more: r.n - 1 }));
}
/** One page of questions, as it was shown. Empty when it is new, or belongs to someone else. */
export async function openChat(user: string, chat: string): Promise<{ turns: (Shown & { q: string })[]; about?: string }> {
  const rows = await q<{ question: string; shown: Shown | null; about: string | null }>(`select question, shown, about from questions where ${OURS} and chat = $4 order by at`, [user, await deskNow(), await visitor(), chat]);
  return { turns: rows.map((r) => ({ q: r.question, ...(r.shown ?? { error: "No answer was kept." }) })), about: rows.at(-1)?.about ?? undefined };
}
