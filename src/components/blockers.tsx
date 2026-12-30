"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setFactAction } from "@/app/actions";
import { FILE, TODAY } from "@/lib/copy";
import type { FactKey } from "@/lib/domain";
import { FactEditor, startRead } from "./fact-editor";

export type Blocker = { key: FactKey; location: number; label: string; options: { value: string; doc: string }[] };
/** What stands between this file and an underwriter, settled without leaving the desk. When the last one goes, the recommendation is written again. */
export function Blockers({ id, items }: { id: string; items: Blocker[] }) {
  const router = useRouter(), [edit, setEdit] = useState<{ at: string; value?: string } | null>(null), [error, setError] = useState(""), [busy, start] = useTransition();
  const save = (b: Blocker, v: string, why: string) => start(async () => {
    const x = await setFactAction(id, b.key, b.location, v, why);
    if (x.error) return setError(x.error);
    setEdit(null); setError("");
    router.replace(`/?file=${id}`, { scroll: false });
    if (items.length === 1) { void startRead(id, false).then((e) => { if (e) setError(e); router.refresh(); }); setTimeout(() => router.refresh(), 500); }
  });
  return <>
    <p className="label">{TODAY.blocking}</p>
    <ul className="blockers">{items.slice(0, 4).map((b) => { const at = b.key + b.location; return (
      <li key={at}><strong>{b.label}</strong>
        {edit?.at === at ? <FactEditor key={edit.value ?? ""} k={b.key} start={edit.value} busy={busy} cancel={() => setEdit(null)} save={(v, why) => save(b, v, why)} />
          : b.options.length ? <span className="pick">{b.options.map((o) => <button key={o.value} onClick={() => setEdit({ at, value: o.value })}><b>{o.value.split(/[,.;]/)[0]}</b><span>{o.doc}</span></button>)}</span>
          : <span><span className="warn-text">Missing</span> <button className="link" onClick={() => setEdit({ at })}>{FILE.add}</button></span>}
      </li>); })}
      {items.length > 4 && <li className="muted">{TODAY.more(items.length - 4)}</li>}
    </ul>
    {error && <p className="error" role="alert">{error}</p>}
  </>;
}
export function Reread({ id, reread, label }: { id: string; reread: boolean; label: string }) {
  const router = useRouter(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <><button className="btn primary" disabled={busy} onClick={() => { setBusy(true); router.replace(`/?file=${id}`, { scroll: false }); setTimeout(() => router.refresh(), 500); void startRead(id, reread).then((e) => { setBusy(false); setError(e ?? ""); router.refresh(); }); }}>{label}</button>{error && <p className="error" role="alert">{error}</p>}</>;
}
