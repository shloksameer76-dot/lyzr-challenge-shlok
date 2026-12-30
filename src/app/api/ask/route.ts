import { currentUser } from "@/lib/auth";
import { explain } from "@/lib/gemini";
import { intelligenceAgent, logQuestion, questionsToday } from "@/lib/agents/intelligence";

export const maxDuration = 120;
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in again." }, { status: 401 });
  const { question, current, before } = await req.json().catch(() => ({}));
  if (typeof question !== "string" || question.trim().length < 3 || question.length > 500) return Response.json({ error: "Ask a question in up to 500 characters." }, { status: 400 });
  if ((await questionsToday(user.name)) >= 40) return Response.json({ error: "You have reached today's limit of 40 questions." }, { status: 429 });
  const text = (x: unknown) => typeof x === "string" && x.length > 0, last = before && text(before.question) && text(before.answer) ? { question: before.question.slice(0, 500), answer: before.answer.slice(0, 2000) } : undefined;
  try {
    const a = await intelligenceAgent(question.trim(), typeof current === "string" && /^TF-\d+$/.test(current) ? current : undefined, last);
    await logQuestion(user.name, question, a);
    return Response.json(a);
  } catch (e) {
    console.error(e);
    await logQuestion(user.name, question, null);
    return Response.json({ error: explain(e).replace(" What was already read is kept.", "").replace(" Your documents are safe.", "") }, { status: 422 });
  }
}
