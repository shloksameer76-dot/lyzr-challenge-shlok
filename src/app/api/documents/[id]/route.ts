import { currentUser } from "@/lib/auth";
import { q } from "@/lib/db";

/** The original file, exactly as received. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Sign in first.", { status: 401 });
  const [d] = await q<{ filename: string; bytes: Uint8Array }>("select filename, bytes from documents where id = $1", [(await params).id]);
  if (!d) return new Response("Not found.", { status: 404 });
  const name = /\.\w+$/.test(d.filename) ? d.filename : `${d.filename}.txt`;
  return new Response(new Uint8Array(d.bytes), { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` } });
}
