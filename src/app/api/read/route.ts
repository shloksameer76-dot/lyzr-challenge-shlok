import { currentUser } from "@/lib/auth";
import { MAY_PREPARE } from "@/lib/domain";
import { SYSTEM, asActor } from "@/lib/record";
import { BusyError, LimitError, UserError, getRun, mayTryAgain, getSubmission, stageSample } from "@/lib/submissions";
import { NoKeyError, sampleMode } from "@/lib/gemini";
import { QuotaError, takeShare } from "@/lib/limits";
import { applySaved, couldNotStart, runPipeline, savedFor } from "@/lib/agents/orchestrator";
import { longDate } from "@/lib/schedule";

export const maxDuration = 300;
/** Runs the agents on one submission. The work carries on if the person closes the page. { more } means the page should ask again for the rest. */
export async function POST(req: Request) {
  const { id, reread, saved, again } = await req.json().catch(() => ({}));
  if (typeof id !== "string") return Response.json({ error: "Unknown submission." }, { status: 400 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Your session ended. Choose who you are again." }, { status: 401 });
  const s = await getSubmission(id);
  if (!s) return Response.json({ error: "This submission no longer exists." }, { status: 404 });
  const run = await getRun(id), setup = !!s.sample && !run, going = run?.status === "running" && !!run.quiet;
  // Anyone's page may set the samples off, or carry on a read that lost its server. Everything else is for people who prepare files.
  if (!setup && !going && !MAY_PREPARE.includes(user.role)) return Response.json({ error: "Your role can view submissions but not change them." }, { status: 403 });
  const by = setup ? SYSTEM : asActor(user);
  try {
    // Without a key a saved run of the same files is used where there is one. With a key it is only used when a person asks for it, or when the free limit is gone.
    if (saved === true || (sampleMode() && (await savedFor(id)))) await applySaved(id, by, saved === true);
    else {
      // A step that stopped because Gemini was busy is tried again without counting as another read.
      if (!going && !sampleMode() && !(again === true && (await mayTryAgain(id)))) await takeShare("read");
      if ((await runPipeline(id, by, reread === true)) === "more") return Response.json({ more: true });
    }
    if (s.sample && (await getRun(id))?.version === 1) await stageSample(id);
    return Response.json({});
  } catch (e) {
    if (e instanceof QuotaError || e instanceof LimitError) {
      // Nothing was started, so the read that is there stays as it is.
      if (reread === true && (await getRun(id))?.status === "done") return Response.json({ error: `${e.message} The read on this file is unchanged.`, limit: true }, { status: 429 });
      const kept = await savedFor(id);
      if (kept) { await applySaved(id, by); if (setup) await stageSample(id); return Response.json({ note: `${e.message} This uses the saved run of the same files from ${longDate(kept.readAt.slice(0, 10))}.` }); }
      await couldNotStart(id, e.message);
      return Response.json({ error: e.message, limit: true }, { status: 429 });
    }
    if (e instanceof BusyError) {
      const more = await mayTryAgain(id), kept = !more && reread !== true ? await savedFor(id) : undefined;
      // Gemini stayed busy. A first read of files we have a saved run for does not have to end there.
      if (kept) { await applySaved(id, by); if (setup) await stageSample(id); return Response.json({ note: `${e.message} This uses the saved run of the same files from ${longDate(kept.readAt.slice(0, 10))}.` }); }
      return Response.json({ error: e.message, again: more }, { status: 503 });
    }
    if (e instanceof NoKeyError) return Response.json({ error: e.message }, { status: 409 });
    if (!(e instanceof UserError)) console.error(e);
    return Response.json({ error: e instanceof UserError ? e.message : "The read did not finish. Try again." }, { status: 422 });
  }
}
