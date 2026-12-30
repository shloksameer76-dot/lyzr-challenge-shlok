"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { askBrokerAction } from "@/app/actions";
import { BROKER, TODAY } from "@/lib/copy";

/** The drafted email, sent from the top of the desk once it has been read. */
export function QuickSend({ id, first, subject, body }: { id: string; first: string; subject: string; body: string }) {
  const router = useRouter(), [open, setOpen] = useState(false), [text, setText] = useState(body), [error, setError] = useState(""), [busy, start] = useTransition();
  if (!open) return <button className="btn primary" onClick={() => setOpen(true)}>{TODAY.readDraft}</button>;
  return (
    <form className="quick stack" action={() => start(async () => { const r = await askBrokerAction(id, subject, text); if (r.error) setError(r.error); else router.replace(`/?sent=${id}`, { scroll: false }); })}>
      <label className="field"><span>{subject}</span><textarea autoFocus rows={11} value={text} onChange={(e) => setText(e.target.value)} maxLength={6000} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><button className="btn primary" disabled={busy}>{BROKER.send(first)}</button><span className="small muted">{BROKER.demo}</span></div>
    </form>
  );
}
