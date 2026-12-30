/** Intelligence Agent: answers a question from the team's own files. It can read, but it has no tool that changes anything. */
import { z } from "zod";
import { ACTION_LABEL, type RecordHit } from "../domain";
import { q } from "../db";
import { defineTool, runAgent } from "../gemini";
import { getDocs, getRecord, getRun, getSubmission, listSubmissions } from "../submissions";
import { recordTools } from "../tools/records";
import { statusLabel } from "../copy";
import { COMMON } from "./shared";

export const INTELLIGENCE_PROMPT = `${COMMON}

You are the Intelligence Agent. Answer a question from a member of the underwriting team, using only what your tools return.
- Look things up before you answer. If the tools do not hold the answer, say so plainly and say what you looked at.
- Answer first, in one to four short sentences. Use a short list only when there are several items.
- sources: the submission ids (TF-2041), record refs (P-20417) and appetite guide ids (G-03) the answer rests on.
- Do not make or predict a decision. If asked what to decide, set out what the file shows and say the decision belongs to the underwriter.
- If the question has nothing to do with submissions, underwriting or these records, say that you can only help with those.`;
const Output = z.object({ answer: z.string(), sources: z.array(z.string()) });
export type Answer = { answer: string; sources: { ref: string; label: string; href: string }[]; model: string; secs: number };
export type Before = { question: string; answer: string };

export async function intelligenceAgent(question: string, current?: string, before?: Before): Promise<Answer> {
  const t0 = Date.now();
  const records = new Map<string, RecordHit>(), seen = new Map<string, string>();
  const tools = [
    ...recordTools(records),
    defineTool("list_submissions", "Lists every submission with its broker, status, recommendation and start date.", z.object({}), async () => (await listSubmissions()).map((s) => {
      seen.set(s.id, s.insured);
      return { id: s.id, insured: s.insured, broker: s.broker, status: statusLabel(s.status), received: s.received_at, cover_starts: s.effective_date, recommendation: s.result?.recommendation ? `${ACTION_LABEL[s.result.recommendation.action]}. ${s.result.recommendation.headline}` : "not ready" };
    })),
    defineTool("open_submission", "Opens one submission: details, appetite guide checks, findings, risk factors, claims and recommendation.", z.object({ id: z.string().describe("Submission id, such as TF-2041") }), async (i) => {
      const s = await getSubmission(i.id), r = s && (await getRun(s.id));
      if (!s) return "No submission has that id.";
      seen.set(s.id, s.insured);
      const x = r?.result;
      return { id: s.id, insured: s.insured, broker: s.broker, status: statusLabel(s.status), details: x?.facts.map((f) => ({ detail: f.key, location: f.location, value: f.value, from: f.enteredBy ? `entered by ${f.enteredBy.name}` : f.doc })), claims: x?.losses, checks: x?.checks.map((c) => ({ id: c.id, title: c.title, result: c.result, detail: c.detail })), findings: x?.findings, risk: x?.risk, recommendation: x?.recommendation && { ...x.recommendation, broker_email: undefined } };
    }),
    defineTool("read_documents", "Returns the full text of a submission's documents.", z.object({ id: z.string() }), async (i) => (await getDocs(i.id)).map((d) => ({ filename: d.filename, text: d.lines.map((l) => l.text).join("\n").slice(0, 20_000) }))),
    defineTool("read_history", "Returns what happened to a submission: who did what, when, and the reasons given for decisions.", z.object({ id: z.string() }), async (i) => {
      const s = await getSubmission(i.id);
      if (!s) return "No submission has that id.";
      seen.set(s.id, s.insured);
      return (await getRecord(i.id)).events.filter((e) => e.type !== "looked_up").map((e) => { const p = JSON.parse(e.payload); return { at: e.at, who: `${e.actor}, ${e.role}`, what: e.summary, reason: p.reason }; });
    }),
  ];
  const r = await runAgent({ system: INTELLIGENCE_PROMPT, user: `${current ? `The person has submission ${current} open.\n` : ""}${before ? `Just before this they asked: ${before.question}\nYou answered: ${before.answer}\n` : ""}Question: ${question}`, output: Output, tools });
  const sources = [...new Set(r.data.sources)].flatMap((ref) => {
    if (seen.has(ref)) return [{ ref, label: seen.get(ref)!, href: `/submissions/${ref}` }];
    const h = records.get(ref);
    return h ? [{ ref, label: h.title, href: h.kind === "guideline" ? `/guide#${ref}` : "/guide" }] : [];
  });
  return { answer: r.data.answer, sources, model: r.model, secs: (Date.now() - t0) / 1000 };
}
export async function logQuestion(user: string, question: string, a: Answer | null) {
  await q("insert into questions (asked_by, question, answer) values ($1,$2,$3)", [user, question, a && JSON.stringify(a)]);
}
export async function questionsToday(user: string) { return (await q<{ n: number }>("select count(*)::int as n from questions where asked_by = $1 and at > now() - interval '1 day'", [user]))[0].n; }
/** How many questions this agent was asked, and how many it answered. */
export async function questionsSoFar() { return (await q<{ asked: number; answered: number }>("select count(*)::int as asked, count(answer)::int as answered from questions"))[0]; }
