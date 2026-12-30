"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { Answer } from "@/lib/agents/intelligence";

const IDEAS = ["Have we seen this business before?", "Which files have other insurers looking at them?", "Why was the last submission declined?"];
export function Ask() {
  const dialog = useRef<HTMLDialogElement>(null), path = usePathname();
  const [question, setQuestion] = useState(""), [busy, setBusy] = useState(false), [answer, setAnswer] = useState<Answer & { q: string }>(), [error, setError] = useState("");
  const current = /^\/(?:submissions|records)\/(TF-\d+)/.exec(path)?.[1];
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); dialog.current?.showModal(); } };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, []);
  useEffect(() => dialog.current?.close(), [path]);
  async function ask(text: string) {
    if (busy || text.trim().length < 3) return;
    setBusy(true); setError(""); setAnswer(undefined); setQuestion(text);
    try {
      const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: text, current }) });
      const j = await r.json();
      if (r.ok) setAnswer({ ...j, q: text }); else setError(j.error);
    } catch { setError("The connection dropped. Try again."); }
    setBusy(false);
  }
  return (
    <>
      <button className="askbar" onClick={() => dialog.current?.showModal()}><Icon name="ask" /><span>Ask</span><kbd>⌘K</kbd></button>
      <dialog ref={dialog} className="ask" aria-label="Ask a question" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="askbody">
          <form onSubmit={(e) => { e.preventDefault(); ask(question); }}>
            <input autoFocus value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about any submission" aria-label="Your question" maxLength={500} />
            <button className="btn primary" disabled={busy || question.trim().length < 3}>{busy ? "Looking" : "Ask"}</button>
          </form>
          <div aria-live="polite">
            {busy && <p className="muted pulse">Looking through the files</p>}
            {error && <p className="error">{error}</p>}
            {answer && <div className="answer"><p className="pre">{answer.answer}</p>{answer.sources.length > 0 && <p className="sources">{answer.sources.map((s) => <Link key={s.ref} href={s.href} className="chip">{s.label}</Link>)}</p>}</div>}
          </div>
          {!busy && !answer && !error && <ul className="ideas">{IDEAS.map((i) => <li key={i}><button className="link" onClick={() => ask(i)}>{i}</button></li>)}</ul>}
        </div>
      </dialog>
    </>
  );
}
