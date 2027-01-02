"use client";
/** Says plainly what a used-up limit means: what waits, until when in the reader's own time, and what still works. */
import { createContext, useContext, useEffect, useState } from "react";

type Share = { until: string; most: number; /** One visitor's share, or that of everyone on the same network. */ whose: "you" | "network" };
export type Limits = { /** When the limit everyone shares starts again, if it is used up. */ day: string | null; read: Share | null; question: Share | null };
const Now = createContext<Limits | null>(null);
export const LimitsProvider = ({ now, children }: { now: Limits | null; children: React.ReactNode }) => <Now.Provider value={now}>{children}</Now.Provider>;

/** "at 1:30 PM", or "at 1:30 PM tomorrow". */
export function clock(iso: string, now = new Date()) {
  const d = new Date(iso), t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === now.toDateString() ? `at ${t}` : `at ${t} tomorrow`;
}
/** Google's limit starts again at midnight in California. The server says it that way, and the page says it in the reader's own time. */
const nextDay = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts().map((x) => [x.type, Number(x.value)])); return new Date(Math.ceil((Date.now() + (24 * 60 - p.hour * 60 - p.minute - 1) * 60_000) / 60_000) * 60_000).toISOString(); };
export const inYourTime = (text: string) => text.replace(/at midnight Pacific time/, () => clock(nextDay()));

/** What holds the agents back from reading, or from answering, and the words for when that ends. Null when nothing does. */
export function useLimit(kind: "read" | "question") {
  const l = useContext(Now), [here, setHere] = useState(false);
  useEffect(() => setHere(true), []); // the server does not know the reader's clock
  const s = l?.[kind], until = l?.day ?? s?.until;
  return until ? { day: !!l!.day, share: l!.day ? null : s!, when: here ? clock(until) : l!.day ? "at midnight Pacific time" : "within a day" } : null;
}
const used = (s: Share, what: string) => s.whose === "you" ? `You’ve used your ${s.most} ${what} for today.` : `Your network has used its ${s.most} ${what} for today.`;
/** The reason in one sentence. */
export const reason = (x: NonNullable<ReturnType<typeof useLimit>>, what: "agent reads" | "questions") => x.share ? used(x.share, what) : "Everyone here shares a free daily Gemini limit, and today’s is used up.";

export function LimitBar() {
  const read = useLimit("read"), ask = useLimit("question");
  if (!read && !ask) return null;
  const WORKS = "Every page, decision and email still works, and so do the samples, which come with saved reads.";
  return <p className="lim" role="status">{read?.day ? <><b>The agents have used up today’s free Gemini limit.</b> They start again {read.when}. {WORKS}</>
    : read && ask ? <><b>You’ve reached today’s limit for agent reads and questions.</b> The free limit is shared, so everyone gets a part. {read.when === ask.when ? `Both come back ${read.when}.` : `Reads come back ${read.when}, and questions ${ask.when}.`} {WORKS}</>
      : read ? <><b>{reason(read, "agent reads")}</b> The next one is free {read.when}. You can still ask questions. {WORKS}</>
        : <><b>{reason(ask!, "questions")}</b> You can ask again {ask!.when}. The agents still read new files.</>}</p>;
}
