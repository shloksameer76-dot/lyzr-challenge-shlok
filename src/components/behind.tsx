"use client";
/** Every figure on Reports opens the submissions it was counted from. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Panel } from "./panel";

export type Line = { id: string; href: string; name: string; text: string; end?: string; hot?: boolean };
export type Set_ = { title: string; sum: string; lines: Line[] };
const show = (k: string) => dispatchEvent(new CustomEvent("cr-behind", { detail: k }));
export const Open = ({ k, children, className = "" }: { k: string; children: React.ReactNode; className?: string }) => <button className={className} onClick={() => show(k)}>{children}</button>;
/** One bar for each line. The longest fills the row. */
export function Bars({ rows }: { rows: { k: string; label: string; size: number; value: string; note?: string }[] }) {
  const max = Math.max(...rows.map((r) => r.size), 1e-9);
  return <div className="bars">{rows.map((r) => <button key={r.k} onClick={() => show(r.k)} disabled={!r.size}><span>{r.label}</span><i><u style={{ width: `${(r.size / max) * 100}%` }} /></i><b className="num">{r.value}</b><span className="mut sm">{r.note}</span></button>)}</div>;
}
export function Behind({ sets }: { sets: Record<string, Set_> }) {
  const [k, setK] = useState<string | null>(null), close = useCallback(() => setK(null), []), s = k ? sets[k] : undefined;
  useEffect(() => { const on = (e: Event) => setK((e as CustomEvent<string>).detail); addEventListener("cr-behind", on); addEventListener("cr-ask", close); return () => { removeEventListener("cr-behind", on); removeEventListener("cr-ask", close); }; }, [close]);
  if (!s) return null;
  return <Panel title={s.title} close={close}><p className="mut">{s.sum}</p><div className="blist">{s.lines.map((l, i) => <Link key={l.id + i} href={l.href}><span><b>{l.name}</b><span className="mut">{l.text}</span></span>{l.end && <span className={`num ${l.hot ? "red" : ""}`}>{l.end}</span>}</Link>)}{!s.lines.length && <p className="empty">Nothing here yet.</p>}</div></Panel>;
}
