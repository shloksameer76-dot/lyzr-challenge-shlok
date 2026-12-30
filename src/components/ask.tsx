"use client";
/** The fifth agent. Questions open here, beside the page, so nobody loses their place. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Answer } from "@/lib/agents/intelligence";
import { time } from "@/lib/format";
import { Ai, Ic } from "./icons";

export const openAsk = (question = "") => dispatchEvent(new CustomEvent("cr-ask", { detail: question }));

/** The panel on the right that both questions and the submissions behind a figure open in. */
export function Panel({ title, close, children, foot }: { title: React.ReactNode; close: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, [close]);
  return <aside className="panel" role="dialog" aria-label={typeof title === "string" ? title : "Answers"}><header><h2>{title}</h2><button className="ico" aria-label="Close" onClick={close}><Ic n="x" /></button></header><div className="pbody">{children}</div>{foot}</aside>;
}

type Turn = { q: string; a?: Answer; error?: string };
export function AskPanel() {
  const [open, setOpen] = useState(false), [turns, setTurns] = useState<Turn[]>([]), [q, setQ] = useState(""), path = usePathname(), end = useRef<HTMLDivElement>(null), box = useRef<HTMLInputElement>(null);
  const busy = turns.some((t) => !t.a && !t.error), here = /TF-\d+/.exec(path)?.[0];
  const ask = async (text: string, from = turns) => {
    const question = text.trim();
    if (question.length < 3 || busy) return;
    const last = from.findLast((t) => t.a), put = (t: Omit<Turn, "q">) => setTurns((x) => x.map((y, i) => (i === x.length - 1 ? { q: question, ...t } : y)));
    setTurns([...from, { q: question }]); setQ("");
    try {
      const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, current: here, before: last && { question: last.q, answer: last.a!.answer } }) }), j = await r.json();
      put(r.ok ? { a: j } : { error: j.error ?? "No answer came back. Try again." });
    } catch { put({ error: "The connection dropped. Try again." }); }
  };
  const run = useRef(ask);
  useEffect(() => { run.current = ask; });
  useEffect(() => { const on = (e: Event) => { const text = (e as CustomEvent<string>).detail; setOpen(true); if (text) void run.current(text); else setTimeout(() => box.current?.focus(), 0); }; addEventListener("cr-ask", on); return () => removeEventListener("cr-ask", on); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns]);
  if (!open) return null;
  return <Panel title="Answers" close={() => setOpen(false)} foot={<form className="pask" onSubmit={(e) => { e.preventDefault(); void ask(q); }}><input ref={box} value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} aria-label="Ask another question" placeholder={turns.length ? "Ask another question" : "Ask about a submission, broker or decision"} /><button className="btn k" disabled={busy || q.trim().length < 3}>Ask</button></form>}>
    <p className="mut sm">The Intelligence agent reads your files and records to answer. It can’t change anything.</p>
    {turns.map((t, i) => <div className="turn" key={i}><b>{t.q}</b>
      {t.a ? <div aria-live="polite"><p>{t.a.answer}</p>{t.a.sources.length > 0 ? <ul className="srcs">{t.a.sources.map((s) => <li key={s.ref}><Link className="src" href={s.href}>{s.label}</Link><span className="mut sm">{s.ref}</span></li>)}</ul> : <p className="mut sm">It gave no source, so check this yourself.</p>}<p className="mut sm"><Ai />{t.a.model === "sample results" ? "A written sample answer, not Gemini" : `${t.a.model}, ${time(t.a.secs)}`}</p></div>
        : t.error ? <div role="alert"><p className="error">{t.error}</p><button className="btn" style={{ marginTop: 10 }} onClick={() => void ask(t.q, turns.slice(0, i))}>Try again</button></div>
        : <p className="mut pulse" role="status">Looking through the files and records</p>}</div>)}
    <div ref={end} /></Panel>;
}

/** The question bar on Intelligence, with questions that fit what is on the desk today. */
export function AskBar({ ideas }: { ideas: string[] }) {
  const [q, setQ] = useState("");
  return <><form className="drop askbar" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 2) { openAsk(q); setQ(""); } }}><Ai flush /><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} aria-label="Ask a question" placeholder="Ask about any submission, broker or decision" /><button className="btn k" disabled={q.trim().length < 3}>Ask</button></form>
    <div className="ideas">{ideas.map((x) => <button key={x} className="ch" onClick={() => openAsk(x)}>{x}</button>)}</div></>;
}
