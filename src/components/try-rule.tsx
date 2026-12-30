"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

type T = { key: string; label: string; unit: string; min: number; max: number; idea: number; now: number };
/** Picks one limit and a new value for it. The answer is worked out on the server and shown on the same page. */
export function TryRule({ tries, rule, to }: { tries: T[]; rule: string; to?: number }) {
  const router = useRouter(), [busy, go] = useTransition(), [key, setKey] = useState(rule), t = tries.find((x) => x.key === key)!, [n, setN] = useState(String(to ?? t.idea));
  return <form className="tryr" onSubmit={(e) => { e.preventDefault(); go(() => router.push(`/guide?rule=${key}&to=${encodeURIComponent(n)}`, { scroll: false })); }}>
    <label>Rule<select value={key} onChange={(e) => { setKey(e.target.value); setN(String(tries.find((x) => x.key === e.target.value)!.idea)); }}>{tries.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
    <label>Now, {t.unit}<input value={t.now.toLocaleString("en-US")} readOnly tabIndex={-1} /></label>
    <label>Try, {t.unit}<input type="number" step="any" min={t.min} max={t.max} required value={n} onChange={(e) => setN(e.target.value)} /></label>
    <button className="btn k" disabled={busy}>{busy ? "Trying it" : "Try it"}</button>{to !== undefined && <button type="button" className="btn" onClick={() => router.push("/guide", { scroll: false })}>Clear</button>}</form>;
}
