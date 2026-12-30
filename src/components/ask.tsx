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

type Turn = { q: string; notes?: string[]; a?: Answer; error?: string };
/** Reads the answer as it is worked out: a line for each thing being checked, then the answer. */
async function answerFrom(r: Response, note: (n: string) => void): Promise<{ answer?: Answer; error?: string }> {
  if (!r.ok || !r.body) return r.json();
  const from = r.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let rest = ""; ; ) {
    const { value, done } = await from.read(), lines = (rest + (value ?? "")).split("\n");
    rest = done ? "" : lines.pop()!;
    for (const l of lines.filter(Boolean)) { const x = JSON.parse(l); if (x.note) note(x.note); else return x; }
    if (done) return {};
  }
}
export function AskPanel() {
  const [open, setOpen] = useState(false), [turns, setTurns] = useState<Turn[]>([]), [q, setQ] = useState(""), path = usePathname(), end = useRef<HTMLDivElement>(null), box = useRef<HTMLInputElement>(null), stop = useRef<AbortController>(null);
  const busy = turns.some((t) => !t.a && !t.error), here = /TF-\d+/.exec(path)?.[0];
  const ask = async (text: string, from = turns) => {
    const question = text.trim();
    if (question.length < 3 || busy) return;
    const last = from.findLast((t) => t.a), put = (t: Omit<Turn, "q">) => setTurns((x) => x.map((y, i) => (i === x.length - 1 ? { q: question, ...t } : y)));
    setTurns([...from, { q: question }]); setQ("");
    const c = (stop.current = new AbortController());
    try {
      const r = await fetch("/api/ask", { method: "POST", signal: c.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, current: here, before: last && { question: last.q, answer: last.a!.answer } }) });
      const x = await answerFrom(r, (n) => setTurns((t) => t.map((y, i) => (i === t.length - 1 && y.notes?.at(-1) !== n ? { ...y, notes: [...(y.notes ?? []), n] } : y))));
      put(x.answer ? { a: x.answer } : { error: x.error ?? "No answer came back. Try again." });
    } catch { put({ error: c.signal.aborted ? "You stopped this one." : "The connection dropped. Try again." }); }
  };
  const run = useRef(ask);
  useEffect(() => { run.current = ask; });
  useEffect(() => { const on = (e: Event) => { const text = (e as CustomEvent<string>).detail; setOpen(true); if (text) void run.current(text); else setTimeout(() => box.current?.focus(), 0); }; addEventListener("cr-ask", on); return () => removeEventListener("cr-ask", on); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns]);
  if (!open) return null;
  return <Panel title="Answers" close={() => setOpen(false)} foot={<form className="pask" onSubmit={(e) => { e.preventDefault(); void ask(q); }}><input ref={box} value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} aria-label="Ask another question" placeholder={turns.length ? "Ask another question" : "Ask about a submission, broker or decision"} />{busy ? <button type="button" className="btn" onClick={() => stop.current?.abort()}>Stop</button> : <button className="btn k" disabled={q.trim().length < 3}>Ask</button>}</form>}>
    <p className="mut sm">The Intelligence agent reads your files and records to answer. It can’t change anything.</p>
    {turns.map((t, i) => <div className="turn" key={i}><b>{t.q}</b>
      {t.a ? <div aria-live="polite"><p style={{ whiteSpace: "pre-line" }}>{t.a.answer}</p>{t.a.sources.length > 0 ? <ul className="srcs">{t.a.sources.map((s) => <li key={s.ref}><span>{s.href ? <Link className="src" href={s.href}>{s.label}</Link> : s.label}{s.text && <span className="mut sm nt">{s.text}</span>}</span><span className="mut sm">{s.ref}</span></li>)}</ul> : !t.a.unsure && <p className="mut sm">Nothing in the files or records covers this.</p>}<p className="mut sm">{!t.a.instead && <Ai />}{t.a.model === "sample results" ? "A written sample answer, not Gemini" : t.a.instead ? `Worked out from today’s figures by code, because ${t.a.instead}.` : `${t.a.model}, ${time(t.a.secs)}`}</p></div>
        : t.error ? <div role="alert"><p className="error">{t.error}</p><button className="btn" style={{ marginTop: 10 }} onClick={() => void ask(t.q, turns.slice(0, i))}>Try again</button></div>
        : <Doing notes={t.notes ?? []} />}</div>)}
    <div ref={end} /></Panel>;
}

/** What is being checked while someone waits, and for how long. */
function Doing({ notes }: { notes: string[] }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setSecs((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const now = notes.at(-1) ?? "Checking today’s desk";
  return <ul className="doing" role="status">{notes.slice(0, -1).map((n, i) => <li key={i} className="mut"><Ic n="circle-check" s={13} />{n}</li>)}<li><Ic n="loader" s={13} /><span className="pulse">{now}</span><span className="mut sm">{secs > 2 ? `${secs}s` : ""}</span></li></ul>;
}

/** The question bar on Intelligence, with questions that fit what is on the desk today. */
export function AskBar({ ideas }: { ideas: string[] }) {
  const [q, setQ] = useState("");
  return <><form className="drop askbar" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 2) { openAsk(q); setQ(""); } }}><Ai flush /><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} aria-label="Ask a question" placeholder="Ask about any submission, broker or decision" /><button className="btn k" disabled={q.trim().length < 3}>Ask</button></form>
    <div className="ideas">{ideas.map((x) => <button key={x} className="ch" onClick={() => openAsk(x)}>{x}</button>)}</div></>;
}
