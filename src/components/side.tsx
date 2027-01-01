"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { Role } from "@/lib/domain";
import { Av } from "./bits";
import { Brand, Ic, type IconName } from "./icons";

/** Each person sees the links they use. A page that is left out still opens from a link on another page. */
export function Side({ name, title, open, mine, brokers, unread, waiting, compliance, role }: { role: Role; name: string; title: string; open: number; mine: number; brokers: number; unread: number; waiting: number; compliance: boolean }) {
  const path = usePathname(), show = useSearchParams().get("show") ?? "";
  const big = (href: string, i: IconName, t: string, n = 0, on = href === "/" ? path === "/" : path.startsWith(href)) => <Link href={href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}><Ic n={i} s={14} />{t}{n > 0 && <span className="n due">{n}</span>}</Link>;
  const sub = (key: string, t: string, n?: number) => { const on = path === "/submissions" && show === key; return <Link href={key ? `/submissions?show=${key}` : "/submissions"} className={`sub ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>{t}{n !== undefined && <span className={n && key === "mine" ? "n due" : "n"}>{n}</span>}</Link>; };
  return <aside className="side"><Link href="/" className="brand" style={{ color: "var(--nv)", height: "auto", padding: "4px 8px 14px" }}><Brand /></Link><div className="co">Tarnfield Commercial</div>
    {big("/", "house", "Home")}{big("/intelligence", "workflow", "Intelligence", 0, path.startsWith("/intelligence") || path === "/ask")}{big("/inbox", "mail", "Shared inbox")}<hr />
    <div className="grp"><Link href="/submissions"><Ic n="inbox" s={14} />Submissions</Link>{sub("", "All open", open)}{!compliance && sub("mine", "Needs you", mine)}{sub("brokers", "With brokers", brokers)}</div><hr />
    {big("/records", "scroll-text", "Decision records", compliance ? unread : 0)}{(role === "assistant" || compliance) && big("/policy", "send", "Policy system", compliance ? 0 : waiting)}{role !== "assistant" && big("/reports", "chart-column", "Reports")}{big("/guide", "book-open", "Appetite guide")}
    <div className="me"><Av name={name} /><span>{name}<br /><span className="mut sm">{title}</span></span></div></aside>;
}
