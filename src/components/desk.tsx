"use client";
/** What stays in place while people move around: messages, the add dialog, answers, and keeping the agents at work on new files. */
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createAction, remindAction, sampleReplyAction, startOverAction, trySampleAction } from "@/app/actions";
import { Ic } from "./icons";
import { inYourTime, reason, useLimit } from "./limits";

type Say = { text: string; action?: [label: string, run: () => void] };
const send = (name: string, detail?: unknown) => dispatchEvent(new CustomEvent(name, { detail }));
/** Shows a short message at the bottom right. */
export const say = (text: string, action?: Say["action"]) => send("cr-say", { text: inYourTime(text), action });
export const openAdd = (files: File[] = []) => send("cr-add", files);

export async function startRead(id: string, reread = false, saved = false): Promise<string | undefined> {
  try {
    // A long read is done in turns, because a server may only work for a few minutes at a time.
    // A step that stopped because Gemini was busy is tried again, twice at most, while this page is open.
    for (let turn = 0, tries = 0; turn < 6; turn++) {
      const x = await fetch("/api/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reread: reread && !tries, saved, again: tries > 0 }) }), said = await x.json().catch(() => ({}));
      if (x.status === 504) return; // its server ran out of time, and the page carries it on
      if (said.again && tries < 2) { tries++; say(`Gemini was busy, so that step is tried again in a few seconds. Finished steps are kept.`); await new Promise((r) => setTimeout(r, tries * 5000)); continue; }
      if (!x.ok) return said.error ?? "The read did not finish. Try again.";
      if (said.note) say(said.note);
      if (!said.more) return;
    }
  } catch { /* the read carries on at the server, and the page shows how far it got */ }
}

export function Desk({ who, next, active, replies, brokers }: { who: string; next: { id: string; key: string }[]; active: boolean; replies: { id: string; from: string }[]; brokers: string[] }) {
  const router = useRouter(), path = usePathname(), started = useRef(new Set<string>()), busy = useRef(false);
  const [msg, setMsg] = useState<Say | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const on = (e: Event) => { const m = (e as CustomEvent<Say>).detail; clearTimeout(timer.current); setMsg(m); timer.current = setTimeout(() => setMsg(null), m.action || m.text.length > 90 ? 9000 : 4000); };
    addEventListener("cr-say", on); return () => removeEventListener("cr-say", on);
  }, []);
  const told = useRef(0);
  useEffect(() => { told.current = Date.now(); }, [msg]);
  useEffect(() => { if (Date.now() - told.current > 1200) setMsg(null); }, [path]);
  // A notice that offers to go on as someone else is out of date once you have.
  useEffect(() => setMsg(null), [who]);
  // One new file at a time, so the free Gemini limit is not used up at once.
  useEffect(() => {
    if (busy.current) return;
    const one = next.find((x) => !started.current.has(x.key)), id = one?.id;
    if (!id) return;
    busy.current = true; started.current.add(one.key);
    void startRead(id).finally(() => { busy.current = false; router.refresh(); });
    setTimeout(() => router.refresh(), 800);
  }, [next, router]);
  useEffect(() => {
    if (!active && !next.length) return;
    // Quick at first. A tab left open asks less often after four minutes, and stops after half an hour, so it can't use up the free hosting.
    const from = Date.now(); let last = 0;
    const t = setInterval(() => { const now = Date.now(), on = now - from; if (on > 30 * 60_000) return clearInterval(t); if (document.visibilityState !== "visible" || (on > 4 * 60_000 && now - last < 30_000)) return; last = now; router.refresh(); }, 2500);
    return () => clearInterval(t);
  }, [active, next.length, router]);
  // The brokers in the samples answer a few seconds after the email is approved.
  const waiting = replies[0]?.id, from = replies[0]?.from;
  useEffect(() => {
    if (!waiting || started.current.has("reply" + waiting)) return;
    const t = setTimeout(async () => {
      started.current.add("reply" + waiting);
      if ((await sampleReplyAction(waiting)).error) return;
      // The page is kept up to date until the read is over, so it never looks as if nothing is happening.
      setTimeout(() => router.refresh(), 700);
      const t2 = setInterval(() => router.refresh(), 2500), bad = await startRead(waiting).finally(() => clearInterval(t2));
      router.refresh();
      say(bad ? `${from} replied. ${bad}` : `${from} replied, and it has been read.`, location.pathname === `/submissions/${waiting}` ? undefined : ["Open it", () => router.push(`/submissions/${waiting}`)]);
    }, 3500);
    return () => clearTimeout(t);
  }, [waiting, from, router]);
  return <>
    <Add brokers={brokers} />
    <div id="toast" aria-live="polite">{msg && <div className="toast" role="status">{msg.text}{msg.action && <button onClick={() => { setMsg(null); msg.action![1](); }}>{msg.action[0]}</button>}</div>}</div>
  </>;
}

/** Has the agents read a file again now, with Gemini. What people corrected is kept. */
export function ReadLive({ id, read }: { id: string; read?: () => Promise<unknown> }) {
  const router = useRouter(), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); if (read) await read(); else { setTimeout(() => router.refresh(), 600); const bad = await startRead(id, true); router.refresh(); if (bad) say(bad); } setBusy(false); };
  return <button className="btn" disabled={busy} onClick={() => void go()}>{busy ? "Reading now" : "Read it again live"}</button>;
}

/* Adding a submission */
/** One click for people who bring no files: the sample broker's email and documents are added, and the agents read them. */
export function TrySample({ children, done, cls = "lk" }: { children: React.ReactNode; done?: () => void; cls?: string }) {
  const router = useRouter(), [busy, start] = useTransition();
  return <button type="button" className={cls} disabled={busy} onClick={() => start(async () => { const r = await trySampleAction(); if (r.error) { say(r.error); return; } done?.(); router.push(`/submissions/${r.id}`); if (r.there) setTimeout(() => say("The sample is already on your desk, so here it is."), 900); })}>{busy ? "Adding the sample" : children}</button>;
}
const TYPES = ".pdf,.xlsx,.csv,.txt,.eml", squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
/** A saved email fills in the form. One with parts inside it is kept as a document instead. */
async function asEmail(f: File) {
  if (!/\.(eml|txt)$/i.test(f.name) || f.size > 200_000) return;
  const t = (await f.text()).replace(/\r/g, ""), head = t.split(/\n\n/)[0], get = (k: string) => new RegExp(`^${k}:\\s*(.+)$`, "im").exec(head)?.[1].trim();
  const who = get("From");
  if (!who || /multipart|base64|quoted-printable/i.test(head)) return;
  const m = /^"?(.*?)"?\s*<([^>]+)>$/.exec(who);
  return { contact: m?.[1] ?? who.split("@")[0], email: m?.[2] ?? who, subject: get("Subject") ?? "", body: t.slice(head.length).trim() };
}
function Add({ brokers }: { brokers: string[] }) {
  const router = useRouter(), limit = useLimit("read"), [open, setOpen] = useState(false), [files, setFiles] = useState<File[]>([]), [over, setOver] = useState(false), [error, setError] = useState(""), [busy, start] = useTransition();
  const blank = { insured: "", broker: "", contact: "", email: "", subject: "", body: "" }, [f, setF] = useState(blank), [used, setUsed] = useState("");
  const add = useCallback(async (more: File[]) => {
    setError("");
    for (const x of more) {
      const e = await asEmail(x);
      if (e) { setUsed(x.name); setF((v) => ({ ...v, ...e, broker: v.broker || (brokers.find((b) => squash(e.email.split("@")[1] ?? "").startsWith(squash(b))) ?? "") })); }
      else setFiles((v) => [...v.filter((y) => y.name !== x.name), x]);
    }
  }, [brokers]);
  useEffect(() => {
    const show = (e: Event) => { setOpen(true); void add((e as CustomEvent<File[]>).detail ?? []); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    // Files can be dropped anywhere on the page.
    const drag = (e: DragEvent) => { if (!e.dataTransfer?.types.includes("Files")) return; e.preventDefault(); document.getElementById("drop")?.classList.add("over"); };
    const drop = (e: DragEvent) => { if (!e.dataTransfer?.files.length || (e.target as Element).closest?.("[data-reply]")) return; e.preventDefault(); document.getElementById("drop")?.classList.remove("over"); setOpen(true); void add([...e.dataTransfer.files]); };
    addEventListener("cr-add", show); addEventListener("keydown", key); addEventListener("dragover", drag); addEventListener("drop", drop);
    return () => { removeEventListener("cr-add", show); removeEventListener("keydown", key); removeEventListener("dragover", drag); removeEventListener("drop", drop); };
  }, [add]);
  // The window takes the keyboard while it is open, and gives it back when it closes.
  const dlg = useRef<HTMLFormElement>(null);
  useEffect(() => { if (!open) return; const was = document.activeElement as HTMLElement | null; dlg.current?.focus(); return () => was?.focus?.(); }, [open]);
  const keep = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !dlg.current) return;
    const all = [...dlg.current.querySelectorAll<HTMLElement>("input,button,textarea,select,a[href]")].filter((x) => !(x as HTMLButtonElement).disabled && x.getClientRects().length), at = document.activeElement;
    if (e.shiftKey ? at === all[0] || at === dlg.current : at === all.at(-1)) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus(); }
  };
  if (!open) return null;
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));
  const submit = () => start(async () => {
    if (files.reduce((n, x) => n + x.size, 0) > 3_900_000) return setError("These files are larger than 4 MB together. Add fewer, or smaller copies.");
    const d = new FormData();
    for (const [k, v] of Object.entries(f)) d.set(k, v);
    files.forEach((x) => d.append("files", x));
    const r = await createAction(d);
    if (r.error) return setError(r.error);
    setOpen(false); setFiles([]); setF(blank); setUsed("");
    router.push(`/submissions/${r.id}`);
  });
  return <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}><form className="dlg wide" role="dialog" aria-modal="true" aria-label="Add a submission" ref={dlg} tabIndex={-1} style={{ outline: 0 }} onKeyDown={keep} onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <h2>Add a submission</h2>{limit ? <p className="mut"><b style={{ color: "var(--ink)", fontWeight: 500 }}>Your files will be stored now and read later.</b> {reason(limit, "agent reads")} The agents can read new files again {limit.when}. Use fictional details only.</p> : <p className="mut">The files are stored as they arrived, and the agents start reading as soon as you add them. Use fictional details only.</p>}
    <label className={`zone ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}><input type="file" multiple accept={TYPES} onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} /><span style={{ color: "var(--ink)" }}>Drop the broker’s files here, or choose them</span><br /><span className="sm">PDF, Excel, CSV, text or a saved email. Up to 4 MB together.</span></label>
    {!files.length && !used && <div className="try"><span><b>No files to hand?</b><br /><span className="mut sm">Alder Creek Brewing: a broker’s email and three documents, all made up. {limit ? "It has a saved read, so it works now." : "The agents start reading at once."}</span></span><TrySample cls="btn" done={() => setOpen(false)}>Try a sample</TrySample></div>}
    {(files.length > 0 || used) && <div className="files">{used && <span>{used}<span className="mut sm" style={{ border: 0, padding: 0 }}>Used as the broker’s email</span></span>}{files.map((x) => <span key={x.name}>{x.name}<button type="button" className="mut" aria-label={`Remove ${x.name}`} onClick={() => setFiles((v) => v.filter((y) => y !== x))}><Ic n="x" s={14} /></button></span>)}</div>}
    <div className="row2"><label>Business<input value={f.insured} onChange={set("insured")} maxLength={120} placeholder="Leave blank and the agents will read it" /></label><label>Broker<input value={f.broker} onChange={set("broker")} list="brokers" required maxLength={120} /><datalist id="brokers">{brokers.map((b) => <option key={b} value={b} />)}</datalist></label></div>
    <div className="row2"><label>Broker contact<input value={f.contact} onChange={set("contact")} maxLength={120} /></label><label>Their email<input value={f.email} onChange={set("email")} type="email" maxLength={200} /></label></div>
    <label>What the broker wrote<textarea value={f.body} onChange={set("body")} rows={4} maxLength={8000} placeholder="Paste the email here" /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="act" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn k" disabled={busy || !files.length}>{busy ? "Adding" : limit ? "Add and store" : "Add and start reading"}</button></div>
  </form></div>;
}

/* Small buttons */
export const AddButton = ({ children, k = false }: { children: React.ReactNode; k?: boolean }) => <button className={`btn ${k ? "k" : ""}`} onClick={() => openAdd()}>{children}</button>;
export function Remind({ id, name, done, soft = false }: { id: string; name: string; done: boolean; soft?: boolean }) {
  const [busy, start] = useTransition(), [on, setOn] = useState(done);
  return <button className={`btn ${soft ? "soft" : ""}`} disabled={busy || on} onClick={() => start(async () => { const r = await remindAction(id); if (r.error) { say(r.error); return; } setOn(true); say(`${name} will see a reminder on their Home.`); })}>{on ? "Reminded" : soft ? <><Ic n="bell" s={13} />Remind</> : `Remind ${name.split(" ")[0]}`}</button>;
}
export function StartOver() {
  const [sure, setSure] = useState(false), [busy, start] = useTransition();
  return sure ? <><span>Set the samples out again?</span><button className="p on" disabled={busy} onClick={() => start(async () => { const r = await startOverAction(); setSure(false); if (r?.error) say(r.error); })}>{busy ? "One moment" : "Yes"}</button><button className="p" onClick={() => setSure(false)}>No</button></> : <button className="p" onClick={() => setSure(true)}>Start over</button>;
}
/** The line on Home that takes files, or finds a business. Under it, a way in for people who bring none. */
export function DropBar() {
  const router = useRouter(), [q, setQ] = useState("");
  return <><form className="drop" id="drop" onSubmit={(e) => { e.preventDefault(); router.push(`/submissions?q=${encodeURIComponent(q.trim())}`); }}><Ic n="paperclip" s={18} /><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a business" placeholder="Drop a broker’s files here, or find a business" /><button type="button" className="btn" onClick={() => openAdd()}>Add submission</button></form><p className="tryline">No files to hand? <TrySample>Try a sample</TrySample> and watch the agents read it.</p></>;
}
