"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";
export function NavLinks({ links }: { links: { href: string; label: string; icon: IconName; count?: number }[] }) {
  const at = usePathname();
  return <nav aria-label="Main">{links.map((l) => { const on = l.href === "/" ? at === "/" : at.startsWith(l.href); return <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined}><Icon name={l.icon} /><span>{l.label}</span>{!!l.count && <span className="n">{l.count}</span>}</Link>; })}</nav>;
}
