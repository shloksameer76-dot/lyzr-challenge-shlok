import Link from "next/link";
import { Plain } from "@/components/plain";
/** Each visitor has a desk of their own, so a link copied from another one does not open here. */
export default function NotFound() {
  return <Plain title="That submission isn’t on this desk"><p>Check the number. If you started over, the samples have new numbers now, and they are all in the list.</p><p style={{ display: "flex", gap: 8 }}><Link className="btn k" href="/submissions">Open Submissions</Link></p></Plain>;
}
