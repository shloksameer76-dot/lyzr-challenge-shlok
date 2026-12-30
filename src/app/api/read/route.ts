import { currentUser } from "@/lib/auth";
import { MAY_PREPARE } from "@/lib/domain";
import { SYSTEM, asActor } from "@/lib/record";
import { UserError, getRun, getSubmission, stageSample } from "@/lib/submissions";
import { NoKeyError, sampleMode } from "@/lib/gemini";
import { applySaved, runPipeline, savedFor } from "@/lib/agents/orchestrator";

export const maxDuration = 300;
/** Runs the agents on one submission. The work carries on if the person closes the page. */
export async function POST(req: Request) {
  const { id, reread, saved } = await req.json().catch(() => ({}));
  if (typeof id !== "string") return Response.json({ error: "Unknown submission." }, { status: 400 });
  const user = await currentUser(), s = await getSubmission(id), first = !(await getRun(id));
  // The first page anyone sees starts the samples off, once each. Everything else needs someone signed in.
  const setup = !!s?.sample && first;
  if (!setup && !user) return Response.json({ error: "Your session ended. Choose who you are again." }, { status: 401 });
  if (!setup && !MAY_PREPARE.includes(user!.role)) return Response.json({ error: "Your role can view submissions but not change them." }, { status: 403 });
  try {
    const by = setup || !user ? SYSTEM : asActor(user);
    // Without a key a saved run of the same files is used where there is one. With a key it is only used when a person asks for it.
    if ((saved === true && user) || (sampleMode() && (await savedFor(id)))) await applySaved(id, by); else await runPipeline(id, by, reread === true);
    if (setup) await stageSample(id);
    return Response.json({});
  } catch (e) { if (e instanceof NoKeyError) return Response.json({ error: e.message }, { status: 409 }); if (!(e instanceof UserError)) console.error(e); return Response.json({ error: e instanceof UserError ? e.message : "The read did not finish. Try again." }, { status: 422 }); }
}
