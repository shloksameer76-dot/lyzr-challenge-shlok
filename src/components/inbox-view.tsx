"use client";
import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import { count } from "@/lib/format";
import { Ai, Ic } from "./icons";

export type Letter = { out: boolean; who: string; to: string; at: string; subject: string; body: string; files: { name: string; href: string }[] };
export type Conversation = {
  id: string; name: string; contact: string; broker: string; group: "Needs you" | "With others" | "Decided"; /** When the last email came or went. */ time: string; late: boolean; waited: string;
  decided: boolean; read: string; done: boolean; found: string; also: string; /** What the list says: what was found if it needs this person, or where it is. */ line: string; next: string; mail: Letter[]; draft?: { to: string; subject: string; body: string }; step: { href: string; text: string } | null; href: string;
};

/** The inbox as conversations. The list says what each one needs, and the pane beside it shows the emails and what the agents made of them. */
export function InboxView({ list, start }: { list: Conversation[]; start?: string }) {
  const [id, setId] = useState(start), [open, setOpen] = useState(!!start), [find, setFind] = useState(""), pane = useRef<HTMLElement>(null), rows = useRef<HTMLDivElement>(null);
  const words = find.trim().toLowerCase(), shown = list.filter((c) => `${c.name} ${c.contact} ${c.broker} ${c.id} ${c.mail.map((m) => m.subject).join(" ")}`.toLowerCase().includes(words)), c = shown.find((x) => x.id === id) ?? shown[0], mine = list.filter((x) => x.group === "Needs you").length;
  // The address keeps the open conversation, so coming back from a submission lands on the same one.
  const pick = (x: string, show = true) => { setId(x); if (show) setOpen(true); pane.current?.scrollTo({ top: 0 }); history.replaceState(null, "", `/inbox?id=${x}`); };
  const move = (e: React.KeyboardEvent) => { const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0, to = shown[shown.indexOf(c) + by]; if (!by) return; e.preventDefault(); if (to) { pick(to.id, false); rows.current?.querySelector<HTMLElement>(`[data-id="${to.id}"]`)?.focus(); } };
  return <main className={`nb ${open ? "nb-open" : ""}`} id="main">
    <header className="nb-top"><h1>Shared inbox</h1><p className="mut">{mine ? `${count(mine, "conversation")} ${mine === 1 ? "needs" : "need"} you.` : "Nothing here needs you."} The agents read the files as they arrive.</p></header>
    <div className="nb-list"><label className="nb-find"><Ic n="search" s={14} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a broker or business" aria-label="Find a broker or business" /></label>
      <div ref={rows} onKeyDown={move}>{shown.map((x, i) => <Fragment key={x.id}>{x.group !== shown[i - 1]?.group && <h2>{x.group}<span>{shown.filter((y) => y.group === x.group).length}</span></h2>}
        <button data-id={x.id} className={x === c ? "on" : ""} aria-current={x === c} onClick={() => pick(x.id)}><span className="nb-r"><b>{x.name}</b><span className="mut sm">{x.time}</span></span><span className="mut sm">{x.contact}, {x.broker}</span><span className="nb-n">{x.line}</span></button></Fragment>)}
        {!shown.length && <p className="mut">Nothing matches “{find}”.</p>}</div></div>
    {c && <section className="nb-pane" ref={pane} aria-label={c.name}><div className="nb-in">
      <button className="lk nb-back" onClick={() => setOpen(false)}>Back to the list</button>
      <div className="nb-h"><div><h2><Link href={c.href}>{c.name}</Link></h2><span className="mut">{c.contact}, {c.broker}{c.waited && <>. <span className={c.late ? "red" : ""}>Waiting {c.waited}</span></>}</span></div>{c.step ? <Link className="btn k" href={c.step.href}>{c.step.text}</Link> : <Link className="btn" href={c.href}>{c.href.startsWith("/records") ? "Open record" : "Open submission"}</Link>}</div>
      <dl className="nb-did"><div><dt><Ai />{c.done ? "Agents read" : "Received"}</dt><dd>{c.read}</dd></div><div><dt>{c.done ? "Found" : "Progress"}</dt><dd>{c.found}{c.also && <span className="mut sm">{c.also}</span>}</dd></div><div><dt>{c.decided ? "Outcome" : "Next"}</dt><dd>{c.next}</dd></div></dl>
      {c.mail.map((m, i) => <article key={i}><header><span><b>{m.who}</b> <span className="mut">to {m.to}</span></span><span className="mut sm">{m.at}</span></header><h3>{m.subject}</h3>{m.body && <p>{m.body}</p>}{m.files.length > 0 && <ul aria-label="Files">{m.files.map((f) => <li key={f.href}><Link href={f.href}><Ic n="paperclip" s={13} />{f.name}</Link></li>)}</ul>}</article>)}
      {c.draft && <article className="nb-draft"><header><span><Ai /><b>Draft to {c.draft.to}</b></span><span className="mut sm">Not sent. A person sends it</span></header><h3>{c.draft.subject}</h3><p>{c.draft.body}</p></article>}
    </div></section>}
  </main>;
}
