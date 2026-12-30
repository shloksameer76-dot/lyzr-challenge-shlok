import { currentUser } from "@/lib/auth";
import { explain, sampleMode } from "@/lib/gemini";
import { DayError, QuotaError, takeShare } from "@/lib/limits";
import { answerTo, logQuestion, withoutGemini } from "@/lib/agents/intelligence";

export const maxDuration = 120;
const STILL = " Every page, figure and saved read still works.";
/** Answers as a stream of lines: first what is being checked, each as { note }, then { answer } or { error }. It stops working when the person does. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in again." }, { status: 401 });
  const { question, current, before, chat: page } = await req.json().catch(() => ({}));
  if (typeof question !== "string" || question.trim().length < 3 || question.length > 500) return Response.json({ error: "Ask a question in up to 500 characters." }, { status: 400 });
  const about = typeof current === "string" && /^TF-\d+$/.test(current) ? current : undefined, chat = typeof page === "string" && /^[\da-f-]{36}$/.test(page) ? page : undefined;
  try { if (!sampleMode()) await takeShare("question"); } catch (e) { if (!(e instanceof QuotaError)) throw e; const own = await withoutGemini(question, e instanceof DayError ? "today’s free Gemini limit is used up" : "you have used your questions to Gemini for today"); const shown = own ? { a: own } : { error: `${e.message}${STILL}` }; await logQuestion(user.name, question, shown, chat, about); if (own) return Response.json({ answer: own }); return Response.json({ error: `${e.message}${STILL}` }, { status: 429 }); }
  const text = (x: unknown) => typeof x === "string" && x.length > 0, last = before && text(before.question) && text(before.answer) ? { question: before.question.slice(0, 500), answer: before.answer.slice(0, 2000) } : undefined;
  const stop = new AbortController(), halt = () => stop.abort(new Error("Stopped by the person who asked."));
  req.signal.addEventListener("abort", halt, { once: true });
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      const put = (x: unknown) => { if (!stop.signal.aborted) try { c.enqueue(new TextEncoder().encode(JSON.stringify(x) + "\n")); } catch { halt(); } };
      try {
        const a = await answerTo(question.trim(), { user, current: about, before: last, note: (n) => put({ note: n }), signal: stop.signal });
        await logQuestion(user.name, question, { a }, chat, about); put({ answer: a });
      } catch (e) {
        if (!stop.signal.aborted) console.error(e);
        const error = stop.signal.aborted ? "You stopped this one." : explain(e).replace(" What was already read is kept.", "").replace(" Your documents are safe.", "") + (e instanceof DayError ? STILL : "");
        await logQuestion(user.name, question, { error }, chat, about); put({ error });
      }
      try { c.close(); } catch { /* the person has already gone */ }
    },
    cancel: halt,
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
