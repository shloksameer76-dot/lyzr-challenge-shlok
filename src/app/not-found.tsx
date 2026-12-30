import Link from "next/link";
import { Plain } from "@/components/plain";
export const metadata = { title: "Not found" };
/** Any address that leads nowhere, whether it was mistyped or belongs to someone else's desk. */
export default function NotFound() {
  return <Plain title="There’s nothing at this address"><p>It may be mistyped, or the submission may be on a desk that was set out before you started over.</p><p style={{ display: "flex", gap: 8 }}><Link className="btn k" href="/submissions">Open Submissions</Link><Link className="btn" href="/">Go to Home</Link></p></Plain>;
}
