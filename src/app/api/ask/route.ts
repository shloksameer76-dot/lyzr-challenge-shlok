import { currentUser } from "@/lib/auth";
import { QuotaError } from "@/lib/limits";
import { intelligenceAgent, logQuestion, questionsToday } from "@/lib/agents/intelligence";

export const maxDuration = 120;
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in again." }, { status: 401 });
  const { question, current } = await req.json().catch(() => ({}));
  if (typeof question !== "string" || question.trim().length < 3 || question.length > 500) return Response.json({ error: "Ask a question in up to 500 characters." }, { status: 400 });
  if ((await questionsToday(user.name)) >= 40) return Response.json({ error: "You have reached today's limit of 40 questions." }, { status: 429 });
  try {
    const a = await intelligenceAgent(question.trim(), typeof current === "string" && /^TF-\d+$/.test(current) ? current : undefined);
    await logQuestion(user.name, question, a);
    return Response.json(a);
  } catch (e) {
    console.error(e);
    await logQuestion(user.name, question, null);
    return Response.json({ error: e instanceof QuotaError ? e.message : "No answer came back. Try again." }, { status: 422 });
  }
}
