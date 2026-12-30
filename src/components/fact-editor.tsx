"use client";
import { useState } from "react";
import { FILE } from "@/lib/copy";
import { FACTS, type FactKey } from "@/lib/domain";

/** Reads the file again. It carries on if the person leaves. reread = false keeps the details and only updates the recommendation. */
export async function startRead(id: string, reread: boolean): Promise<string | undefined> {
  try {
    const x = await fetch("/api/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reread }) });
    if (!x.ok) return (await x.json()).error;
  } catch { /* the read continues on the server */ }
}

/** Every detail a person enters carries how they know it, because that goes on the record. */
export function FactEditor({ k, start = "", busy, save, cancel }: { k: FactKey; start?: string; busy: boolean; save: (v: string, why: string) => void; cancel: () => void }) {
  const options = { yesno: ["Yes", "No"], sprinkler: ["Full", "Partial", "None"] }[FACTS[k].type as string];
  const [v, setV] = useState(options ? (options.find((o) => start.toLowerCase().startsWith(o.toLowerCase())) ?? "") : start), [why, setWhy] = useState(""), t = FACTS[k].type;
  return <form className="editor" onSubmit={(e) => { e.preventDefault(); save(v, why); }}>
    <label className="field"><span>{FACTS[k].label}</span>{options ? <select autoFocus={!start} required value={v} onChange={(e) => setV(e.target.value)}><option value="" disabled>Choose</option>{options.map((o) => <option key={o}>{o}</option>)}</select> : <input autoFocus={!start} required value={v} onChange={(e) => setV(e.target.value)} type={t === "date" ? "date" : "text"} inputMode={t === "number" || t === "money" ? "numeric" : undefined} maxLength={300} />}</label>
    <label className="field"><span>{FILE.how}</span><input autoFocus={!!start} required minLength={5} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={FILE.howHint} /></label>
    <div className="actions"><button className="btn primary" disabled={busy}>{FILE.save}</button><button type="button" className="link" onClick={cancel}>{FILE.cancel}</button></div>
  </form>;
}
