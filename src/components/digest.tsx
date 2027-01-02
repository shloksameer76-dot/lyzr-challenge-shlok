"use client";
/** What the agents did since this person last looked: the documents they read, what they caught in them, and what is now ready for this person. */
import Link from "next/link";
import { useState } from "react";
import { Ic } from "./icons";

export type Did = { id: string; name: string; href: string; docs: number; /** Values read from the documents. */ values: number; caught: number; /** What it left for this person, if anything. */ end?: string; then?: string };
export type Stage = { n: number; label: string; sub: string; href: string; /** What one of them is, after the number. */ unit?: string };
export type News = { who: string; text: string; href: string };
const note = (d: Did) => `${d.name}: ${d.docs} ${d.docs === 1 ? "document" : "documents"} read, ${d.caught ? `${d.caught} ${d.caught === 1 ? "thing" : "things"} caught` : "nothing caught"}${d.then ? `. ${d.then}` : ""}`;

/** Many small squares become a few large ones: a square for each value read, each thing caught, and each thing now ready. Pointing at one lights up its submission in all three. */
export function Digest({ did, stages, every, mine, news }: { did: Did[]; stages: Stage[]; every: string; mine: string; news: News[] }) {
  const [on, setOn] = useState<string | null>(null), all = [...did].sort((a, b) => Number(!!b.end) - Number(!!a.end) || b.caught - a.caught), d = all.find((x) => x.id === on), values = all.reduce((a, x) => a + x.values, 0), ends = all.filter((x) => x.end);
  const cols = [{ t: "Read", r: every, n: d ? d.values : values, u: d ? `values in ${d.docs} ${d.docs === 1 ? "document" : "documents"}` : `values in ${stages[0].n} documents`, href: stages[0].href, each: (x: Did) => x.values },
    { t: "Caught", r: stages[1].sub, n: d ? d.caught : stages[1].n, u: (d ? d.caught : stages[1].n) === 1 ? "thing to look at" : "things to look at", href: stages[1].href, each: (x: Did) => x.caught }];
  const c = (x: Did) => `${x.end ? "yo" : ""} ${on ? (on === x.id ? "on" : "off") : ""}`, // The gaps between squares keep the last submission, so the totals don't jump back on the way to the next square.
    over = (e: React.SyntheticEvent) => { const t = e.target as HTMLElement, s = t.closest<HTMLElement>("[data-s]")?.dataset.s; if (s || !t.closest(".fq")) setOn(s ?? null); };
  const ready = d ? (d.end ? 1 : 0) : stages[2].n;
  return <><div className="fw" onPointerOver={over} onPointerLeave={(e) => { if (e.pointerType !== "touch") setOn(null); }} onFocus={over} onBlur={() => setOn(null)}>
    {cols.map((k, i) => <div key={k.t}><div className="ft"><b>{k.t}</b><span>{k.r}</span></div><Link href={k.href} className="fv_"><b>{k.n}</b><span>{k.u}</span></Link>
      <div className={`fq q${i}`} aria-hidden="true">{all.flatMap((x) => Array.from({ length: k.each(x) }, (_, j) => <i key={x.id + j} data-s={x.id} className={c(x)} />))}</div></div>)}
    <div><div className="ft"><b>{stages[2].label}</b><span>{stages[2].sub}</span></div><Link href={stages[2].href} className="fv_"><b>{ready}</b><span>{stages[2].unit?.replace(/^decisions?/, ready === 1 ? "decision" : "decisions")}</span></Link>
      <div className="fq q2" style={{ "--n": Math.max(ends.length, 3) } as React.CSSProperties}>{ends.map((x) => <Link key={x.id} href={x.href} data-s={x.id} className={c(x)} aria-label={note(x)}><b>{x.name.split(" ")[0]}</b>{x.end !== x.name && <span>{x.end}</span>}</Link>)}</div></div>
    <p className="fk_" role="status">{d ? <b>{note(d)}</b> : <><i className="yo" />{mine}<i />Everything else</>}</p></div>
    {news.length > 0 && <ul className="dw">{news.map((x) => <li key={x.text}><Link href={x.href}><span className="av">{x.who.split(" ").map((w) => w[0]).join("")}</span><span>{x.text}</span><Ic n="arrow-right" s={14} /></Link></li>)}</ul>}</>;
}
