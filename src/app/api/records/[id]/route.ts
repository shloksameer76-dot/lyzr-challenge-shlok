import { currentUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { getDocs, getRecord, getSubmission } from "@/lib/submissions";

/** The whole record as one file, including the instructions each agent was given. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Sign in first.", { status: 401 });
  const { id } = await params, s = await getSubmission(id);
  if (!s) return new Response("Not found.", { status: 404 });
  const { events, check } = await getRecord(id);
  const parsed = events.map((e) => ({ ...e, payload: JSON.parse(e.payload) }));
  const hashes = [...new Set(parsed.flatMap((e) => (e.payload.run?.promptHash ? [e.payload.run.promptHash] : [])))];
  const instructions = await q("select hash, stage as agent, body from prompts where hash = any($1)", [hashes]);
  const body = { submission: { id: s.id, insured: s.insured, broker: s.broker, received_at: s.received_at, status: s.status }, integrity: check, documents: (await getDocs(id)).map(({ ref, filename, sha256, lines, added_at, added_by }) => ({ ref, filename, sha256, added_at, added_by, lines })), agent_instructions: instructions, events: parsed };
  return new Response(JSON.stringify(body, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${s.id}-record.json"` } });
}
