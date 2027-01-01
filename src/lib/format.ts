/** Small helpers for words and numbers. Safe to use in the browser. */
import type { Action, Decision } from "./domain";

export const DONE: Record<Decision, string> = { quote: "Quoted", decline: "Declined", refer: "Referred" };
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** One submission's insured value. Says so while documents disagree about it. */
export const worth = (r: { value: number; unsure: boolean }) => `${money(r.value)}${r.unsure ? ", not confirmed" : ""}`;
export const money = (n: number) => (n ? "$" + (n / 1e6).toFixed(1) + "m" : "$0");
export const dollars = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
export const word = (n: number) => ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][n] ?? String(n);
export const count = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const list = (a: string[]) => (a.length < 2 ? (a[0] ?? "") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
/** Working days in words: "5 hours", "1 day", "3 days". */
export const span = (d: number) => (d < 1 / 24 ? "less than an hour" : d < 1.95 ? count(Math.round(d * 24), "hour") : count(Math.round(d), "day"));
export const time = (s: number) => (s < 90 ? count(Math.max(1, Math.round(s)), "second") : `${(s / 60).toFixed(1)} minutes`);
export const monthDay = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
export const suggests = (a: Action | null, first = "the broker") => (a ? { quote: "quote", decline: "decline", refer: "refer", ask_broker: `ask ${first}` }[a] : "nothing yet");

/* The names of documents and places on the open file */
const TAB: [RegExp, string][] = [[/^(statement_of_values|locations_and_values|schedule_of_(values|locations)|sov)\b/i, "Buildings"], [/^(loss_run|claims_history|loss_runs|losses)\.?$/i, "Claims"], [/^loss_run_property/i, "Property claims"], [/^loss_run_gl/i, "GL claims"], [/^gl_application/i, "GL application"], [/^(property_)?application(_form)?$/i, "Application"], [/^building_details_letter$/i, "Building letter"]];
export function tabName(filename: string, first: string, whole = false) {
  if (filename === "Broker's email") return "Email";
  if (filename === "Broker's reply") return `${first}’s reply`;
  const base = filename.replace(/\.\w+$/, "").replace(/^\d{1,2}[ _.-]+(?=[a-z])/i, "").replace(/[ -]+/g, "_"), t = TAB.find(([re]) => re.test(base))?.[1] ?? cap(base.replace(/_/g, " ").toLowerCase());
  return t.length > 24 && !whole ? t.slice(0, 22).trim() + "…" : t;
}
/** Whether the text in the bar on top reads as a question, so that Enter asks it instead of opening the first name. */
export const asksSomething = (t: string) => /\?\s*$/.test(t) || (/^(who|what|whats|what's|why|when|which|where|how|is|are|was|were|does|do|did|has|have|had|can|could|should|will|show|list|tell|compare|explain|summari[sz]e|find)\b/i.test(t.trim()) && t.trim().split(/\s+/).length > 2);
