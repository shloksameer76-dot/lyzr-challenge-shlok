"use client";
/** The fifth agent. A question opens on a page of its own in a new tab, so nobody loses their place, and the page can be opened again. */
import { PRODUCT } from "@/lib/copy";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Answer, Past, Shown } from "@/lib/agents/intelligence";
import { time } from "@/lib/format";
import { when } from "@/lib/priority";
import { inYourTime, reason, useLimit } from "./limits";
import { Ai, Ic } from "./icons";

/** Opens the new tab at once, from the click itself, because a browser blocks one that opens later. The question waits for it in this browser, not in the address. */
export function openAsk(question: string) {
  const id = crypto.randomUUID(), about = /TF-\d+/.exec(location.pathname)?.[0] ?? /^TF-\d+$/.exec(new URLSearchParams(location.search).get("id") ?? "")?.[0];
  let to = `/ask?c=${id}`;
  try { localStorage.setItem(`ask ${id}`, JSON.stringify({ question, about })); } catch { to += `&q=${encodeURIComponent(question)}`; }
  if (!window.open(to, "_blank")) location.assign(to);
}

type Turn = Shown & { q: string; notes?: string[] };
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
type File = { id: string; name: string };
export function AskPage({ chat, first, about: from, draft, past, files, ideas }: { chat: string | null; first: Turn[]; about?: string; draft: string; past: Past[]; files: File[]; ideas: string[] }) {
  const limit = useLimit("question"), [turns, setTurns] = useState<Turn[]>(first), [q, setQ] = useState(draft), [about, setAbout] = useState(from), router = useRouter(), path = usePathname();
  const id = useRef(chat), end = useRef<HTMLDivElement>(null), box = useRef<HTMLInputElement>(null), stop = useRef<AbortController>(null);
  const busy = turns.some((t) => !t.a && !t.error), file = files.find((f) => f.id === about), mine = id.current;
  const ask = async (text: string, from = turns, current = about) => {
    const question = text.trim();
    if (question.length < 3 || busy) return;
    if (!id.current) { id.current = crypto.randomUUID(); history.replaceState(null, "", `${path}?c=${id.current}`); }
    const last = from.findLast((t) => t.a), put = (t: Omit<Turn, "q">) => setTurns((x) => x.map((y, i) => (i === x.length - 1 ? { q: question, ...t } : y)));
    setTurns([...from, { q: question }]); setQ("");
    const c = (stop.current = new AbortController());
    try {
      const r = await fetch("/api/ask", { method: "POST", signal: c.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, current, chat: id.current, before: last && { question: last.q, answer: last.a!.answer } }) });
      const x = await answerFrom(r, (n) => setTurns((t) => t.map((y, i) => (i === t.length - 1 && y.notes?.at(-1) !== n ? { ...y, notes: [...(y.notes ?? []), n] } : y))));
      put(x.answer ? { a: x.answer } : { error: x.error ?? "No answer came back. Try again." });
      router.refresh();
    } catch { put({ error: c.signal.aborted ? "You stopped this one." : "The connection dropped. Try again." }); }
    box.current?.focus({ preventScroll: true });
  };
  const run = useRef(ask);
  useEffect(() => { run.current = ask; });
  // The question that opened this tab is asked once. Opening the page again shows the answer that was kept.
  useEffect(() => {
    let left: { question: string; about?: string } | null = null;
    try { const key = `ask ${chat}`; left = JSON.parse(localStorage.getItem(key) ?? "null"); localStorage.removeItem(key); } catch { /* nothing was left for this tab */ }
    if (left?.question && !first.length) { setAbout(left.about); void run.current(left.question, [], left.about); } else box.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (turns[0]) document.title = `Intelligence: ${turns[0].q} | ${PRODUCT}`; }, [turns]);
  const n = turns.length;
  useEffect(() => { if (n > 1) end.current?.scrollIntoView({ block: "end" }); }, [n, busy]);
  return <main className="pg askp" id="main"><div className="in"><div className="ask2"><section><h1>Intelligence</h1>
    <p className="mut">{file ? <>Asked from <Link className="src" href={`/submissions/${file.id}`}>{file.name}</Link>. </> : ""}The Intelligence agent reads your files and records to answer. It can’t change anything.</p>
    {!n && <div className="ideas">{ideas.map((x) => <button key={x} className="ch" onClick={() => void ask(x)}>{x}</button>)}</div>}
    {turns.map((t, i) => <article className="turn" key={i}><h2>{t.q}</h2>
      {t.a ? <div aria-live="polite"><p>{t.a.answer}</p>{t.a.sources.length > 0 ? <ul className="srcs">{t.a.sources.map((s) => <li key={s.ref}><span>{s.href ? <Link className="src" href={s.href}>{s.label}</Link> : s.label}{s.text && <span className="mut sm nt">{s.text}</span>}</span><span className="mut sm">{s.ref.split("/")[0]}</span></li>)}</ul> : !t.a.unsure && <p className="mut sm">Nothing in the files or records covers this.</p>}<p className="mut sm">{!t.a.instead && <Ai />}{t.a.model === "sample results" ? "A written sample answer, not Gemini" : t.a.instead ? `Worked out from the desk’s figures by code, because ${t.a.instead}.` : `${t.a.model}, ${time(t.a.secs)}`}</p></div>
        : t.error ? <div role="alert"><p className={/free limit/i.test(t.error) ? "" : "error"}>{/free limit/i.test(t.error) && limit && i === n - 1 ? <><b style={{ fontWeight: 500 }}>{reason(limit, "questions")}</b> You can ask again {limit.when}. Every page, figure and saved read still works.</> : inYourTime(t.error)}</p>{i === n - 1 && !(limit && /free limit/i.test(t.error)) && <button className="btn" style={{ marginTop: 10 }} onClick={() => void ask(t.q, turns.slice(0, i))}>Try again</button>}</div>
        : <Doing notes={t.notes ?? []} />}</article>)}
    <form className="pask" onSubmit={(e) => { e.preventDefault(); void ask(q); }}><input ref={box} value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} aria-label={n ? "Ask a follow-up" : "Ask a question"} placeholder={n ? "Ask a follow-up" : "Ask about a submission, broker or decision"} />{busy ? <button type="button" className="btn" onClick={() => stop.current?.abort()}>Stop</button> : <button className="btn k" disabled={q.trim().length < 3}>Ask</button>}</form>
    <div ref={end} /></section>
    <aside><div className="hh"><h2>Your questions</h2>{n > 0 && <Link className="src sm" href="/ask">New question</Link>}</div>{past.length ? <ul className="pastq">{past.map((x) => <li key={x.chat}><Link href={`/ask?c=${x.chat}`} className={x.chat === mine ? "on" : ""} aria-current={x.chat === mine ? "page" : undefined}><span>{x.question}</span><span className="mut sm">{when(x.at)}{x.more ? `, ${x.more} more` : ""}</span></Link></li>)}</ul> : <p className="mut sm">The questions you ask on this desk are kept here.</p>}</aside></div></div></main>;
}

const WORDS = ["Thinking", "Computing", "Reading closely", "Weighing the facts", "Cross-checking", "Connecting the lines"];
/** A word that changes while someone waits. Under it stands what is really being checked, which is all that a screen reader hears. */
function Doing({ notes }: { notes: string[] }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setSecs((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const now = notes.at(-1) ?? "Checking today’s desk";
  const word = WORDS[Math.floor(secs / 2) % WORDS.length];
  return <div className="wait2"><p className="word" aria-hidden="true"><Ai flush /><span key={word}>{word}…</span><span className="mut sm">{secs > 2 ? `${secs}s` : ""}</span></p><ul className="doing" role="status">{notes.slice(0, -1).map((n, i) => <li key={i} className="mut"><Ic n="circle-check" s={13} />{n}</li>)}<li className="mut"><Ic n="loader" s={13} />{now}</li></ul></div>;
}

/** The question bar on Intelligence, with questions that fit what is on the desk today. */
export function AskBar({ ideas }: { ideas: string[] }) {
  const [q, setQ] = useState("");
  return <><form className="drop askbar" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 2) { openAsk(q); setQ(""); } }}><Ai flush /><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} aria-label="Ask a question" placeholder="Ask about any submission, broker or decision" /><button className="btn k" disabled={q.trim().length < 3}>Ask</button></form>
    <div className="ideas">{ideas.map((x) => <button key={x} className="ch" onClick={() => openAsk(x)}>{x}</button>)}</div></>;
}
