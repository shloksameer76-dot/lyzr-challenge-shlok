import { currentUser } from "@/lib/auth";
import { explain } from "@/lib/gemini";
import { intelligenceAgent, logQuestion, questionsToday } from "@/lib/agents/intelligence";

export const maxDuration = 120;
/** Answers as a stream of lines: first what is being checked, each as { note }, then { answer } or { error }. It stops working when the person does. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in again." }, { status: 401 });
  const { question, current, before } = await req.json().catch(() => ({}));
  if (typeof question !== "string" || question.trim().length < 3 || question.length > 500) return Response.json({ error: "Ask a question in up to 500 characters." }, { status: 400 });
  if ((await questionsToday(user.name)) >= 40) return Response.json({ error: "You have reached today's limit of 40 questions." }, { status: 429 });
  const text = (x: unknown) => typeof x === "string" && x.length > 0, last = before && text(before.question) && text(before.answer) ? { question: before.question.slice(0, 500), answer: before.answer.slice(0, 2000) } : undefined;
  const stop = new AbortController(), halt = () => stop.abort(new Error("Stopped by the person who asked."));
  req.signal.addEventListener("abort", halt, { once: true });
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      const put = (x: unknown) => { if (!stop.signal.aborted) try { c.enqueue(new TextEncoder().encode(JSON.stringify(x) + "\n")); } catch { halt(); } };
      try {
        const a = await intelligenceAgent(question.trim(), { user, current: typeof current === "string" && /^TF-\d+$/.test(current) ? current : undefined, before: last, note: (n) => put({ note: n }), signal: stop.signal });
        await logQuestion(user.name, question, a); put({ answer: a });
      } catch (e) {
        if (!stop.signal.aborted) console.error(e);
        await logQuestion(user.name, question, null);
        put({ error: explain(e).replace(" What was already read is kept.", "").replace(" Your documents are safe.", "") });
      }
      try { c.close(); } catch { /* the person has already gone */ }
    },
    cancel: halt,
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
