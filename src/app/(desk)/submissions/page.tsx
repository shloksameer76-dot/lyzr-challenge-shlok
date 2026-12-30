import Link from "next/link";
import { Rows } from "@/components/rows";
import { requireUser } from "@/lib/auth";
import { NAV, statusLabel } from "@/lib/copy";
import { MAY_PREPARE, type Status } from "@/lib/domain";
import { listSubmissions } from "@/lib/submissions";

export const metadata = { title: NAV.submissions };
const STATUSES: Status[] = ["new", "review", "broker", "underwriter", "referred", "quoted", "declined"];
export default async function Submissions({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const user = await requireUser(), { q = "", status = "" } = await searchParams;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const all = (await listSubmissions()).reverse();
  const rows = all.filter((s) => (!status || s.status === status) && words.every((w) => `${s.id} ${s.insured} ${s.broker} ${s.subject}`.toLowerCase().includes(w)));
  return (
    <div className="page">
      <div className="head"><h1>{NAV.submissions}</h1>{MAY_PREPARE.includes(user.role) && <Link href="/submissions/new" className="btn">Add a submission</Link>}</div>
      <form className="filters" role="search">
        <input name="q" defaultValue={q} placeholder="Search by business, broker or number" aria-label="Search submissions" />
        <select name="status" defaultValue={status} aria-label="Status"><option value="">Every status</option>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select>
        <button className="btn">Search</button>
      </form>
      {rows.length ? <Rows rows={rows} status /> : <p className="empty">Nothing matches. <Link href="/submissions">See every submission</Link></p>}
    </div>
  );
}
