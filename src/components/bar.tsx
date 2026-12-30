"use client";
/** Search or ask. Names are found here, in the browser. Only a question goes to the Intelligence agent, and its answer opens in a new tab. */
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { asksSomething } from "@/lib/format";
import { openAsk } from "./ask";
import { Ai, Ic } from "./icons";

export type Found = { id: string; name: string; broker: string; kind: string; state: string; href: string };
export function Bar({ rows }: { rows: Found[] }) {
  const [q, setQ] = useState(""), [open, setOpen] = useState(false), [at, setAt] = useState<number | null>(null), router = useRouter(), path = usePathname(), box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test((e.target as Element).tagName)) || ((e.metaKey || e.ctrlKey) && e.key === "k")) { e.preventDefault(); box.current?.focus(); box.current?.select(); } };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, []);
  useEffect(() => { setOpen(false); setQ(""); }, [path]);
  const text = q.trim(), words = text.toLowerCase().split(/\s+/).filter(Boolean), hits = words.length ? rows.filter((r) => words.every((w) => `${r.name} ${r.broker} ${r.kind} ${r.id}`.toLowerCase().includes(w))).slice(0, 6) : [];
  const may = text.length > 2, last = hits.length + (may ? 1 : 0), on = Math.min(at ?? (asksSomething(text) ? hits.length : 0), Math.max(0, last - 1)), show = open && text.length > 0;
  const go = (i: number) => {
    if (i < hits.length) { setOpen(false); setQ(""); router.push(hits[i].href); }
    else if (may) { setOpen(false); setQ(""); box.current?.blur(); openAsk(text); }
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setOpen(false); box.current?.blur(); }
    if (!last || !(e.key === "ArrowDown" || e.key === "ArrowUp")) return;
    e.preventDefault(); setOpen(true); setAt((on + (e.key === "ArrowDown" ? 1 : last - 1)) % last);
  };
  const row = (i: number, children: React.ReactNode) => <button type="button" key={i} id={`bar-${i}`} role="option" aria-selected={on === i} tabIndex={-1} className={on === i ? "on" : ""} onMouseMove={() => on !== i && setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => go(i)}>{children}</button>;
  return <form className="bar" role="search" onSubmit={(e) => { e.preventDefault(); go(on); }}>
    <Ic n="search" s={15} /><input ref={box} value={q} maxLength={500} placeholder="Search or ask" role="combobox" aria-label="Search or ask" aria-expanded={show} aria-controls="bar-list" aria-activedescendant={show && last ? `bar-${on}` : undefined} autoComplete="off" onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onChange={(e) => { setQ(e.target.value); setAt(null); setOpen(true); }} onKeyDown={keys} /><kbd>/</kbd>
    {show && <div className="found" id="bar-list" role="listbox" aria-label="Results">
      {hits.map((h, i) => row(i, <><b>{h.name}</b><span className="mut ell">{h.broker}</span><span className="mut">{h.state}</span></>))}
      {!hits.length && <p className="mut sm">No business or broker matches.</p>}
      {may ? row(hits.length, <><span className="ell"><Ai />Ask the agents: “{text}”</span><span className="mut">Opens in a new tab</span></>) : null}</div>}
  </form>;
}
