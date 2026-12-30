import Link from "next/link";
import { signOutAction } from "@/app/actions";
import { Ask } from "@/components/ask";
import { Mark } from "@/components/icons";
import { NavLinks } from "@/components/nav-links";
import { ThemeSwitch } from "@/components/theme-switch";
import { requireUser } from "@/lib/auth";
import { NAV, PRODUCT, SAMPLE_NOTE } from "@/lib/copy";
import { isClosed } from "@/lib/domain";
import { sampleMode } from "@/lib/gemini";
import { queueFor } from "@/lib/priority";
import { listSubmissions } from "@/lib/submissions";

export const dynamic = "force-dynamic";
export default async function Desk({ children }: { children: React.ReactNode }) {
  const user = await requireUser(), all = await listSubmissions();
  const yours = all.filter((s) => s.owner_id === user.id && !isClosed(s.status)).slice(0, 6);
  const today = { href: "/", label: NAV.today, icon: "today" as const, count: queueFor(user, all).length };
  return (
    <div className="shell">
      <a href="#main" className="skip">Skip to content</a>
      <aside className="side">
        <Link href="/" className="brand"><Mark />{PRODUCT}</Link>
        <Ask />
        <p className="label">Your desk</p>
        <NavLinks links={[...(user.role === "compliance" ? [] : [today]), { href: "/submissions", label: NAV.submissions, icon: "submissions" }, { href: "/records", label: NAV.records, icon: "records" }, { href: "/guide", label: NAV.guide, icon: "guide" }]} />
        {yours.length > 0 && <div className="yours"><p className="label">Your files</p>{yours.map((s) => <Link key={s.id} href={`/submissions/${s.id}`}>{s.insured}</Link>)}</div>}
        <div className="me"><span className="initials" aria-hidden>{user.name.split(" ").map((x) => x[0]).join("")}</span><span className="me-name"><strong>{user.name}</strong><span>{user.title}</span></span><ThemeSwitch /><form action={signOutAction}><button className="link small">Switch desk</button></form></div>
      </aside>
      <main id="main">{sampleMode() && <p className="sample-note">{SAMPLE_NOTE}</p>}{children}</main>
    </div>
  );
}
