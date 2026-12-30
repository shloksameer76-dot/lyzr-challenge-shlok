import { currentUser } from "@/lib/auth";
import { MAY_PREPARE } from "@/lib/domain";
import { SYSTEM, asActor } from "@/lib/record";
import { UserError, getRun, getSubmission, stageSample } from "@/lib/submissions";
import { runPipeline } from "@/lib/agents/orchestrator";

export const maxDuration = 300;
/** Runs the agents on one submission. The work carries on if the person closes the page. */
export async function POST(req: Request) {
  const { id, reread } = await req.json().catch(() => ({}));
  if (typeof id !== "string") return Response.json({ error: "Unknown submission." }, { status: 400 });
  const user = await currentUser(), s = await getSubmission(id), first = !(await getRun(id));
  // The first page anyone sees starts the samples off, once each. Everything else needs someone signed in.
  const setup = !!s?.sample && first;
  if (!setup && !user) return Response.json({ error: "Your session ended. Choose who you are again." }, { status: 401 });
  if (!setup && !MAY_PREPARE.includes(user!.role)) return Response.json({ error: "Your role can view submissions but not change them." }, { status: 403 });
  try {
    await runPipeline(id, setup || !user ? SYSTEM : asActor(user), reread !== false);
    if (setup) await stageSample(id);
    return Response.json({});
  } catch (e) { if (!(e instanceof UserError)) console.error(e); return Response.json({ error: e instanceof UserError ? e.message : "The read did not finish. Try again." }, { status: 422 }); }
}
