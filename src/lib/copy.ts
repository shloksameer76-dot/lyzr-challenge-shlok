/**
 * The words people read. One voice: desk shorthand. Short lines, the trade's own terms, the outcome first.
 * To try another voice, change this file. Labels for facts, rules and decisions live with them in domain.ts and guidelines.ts.
 */
import type { AgentName, CheckResult, Role, Status } from "./domain";

export const PRODUCT = "CaseReady";
export const NAV = { today: "Today", submissions: "Submissions", records: "Records", guide: "Appetite" };
const n = (x: number, one: string, many = one + "s") => `${x} ${x === 1 ? one : many}`;

const STATUS: Record<Status, string> = { new: "Reading", review: "To clear", broker: "With broker", underwriter: "To decide", referred: "Referred", quoted: "Quoted", declined: "Declined" };
export const statusLabel = (s: Status) => STATUS[s];
export const STAGE: Record<AgentName, string> = { intake: "Reading the documents", verification: "Checking our own records", risk: "Weighing the risk", triage: "Writing the recommendation", intelligence: "Looking it up" };
export const CHECK: Record<CheckResult, string> = { pass: "OK", refer: "Refer", decline: "Decline", missing: "Missing", conflict: "Conflict" };

export const FIRST = {
  headline: "Three days is too long to wait for a maybe.",
  sub: "Agents read, check and chase. You quote, refer or decline.",
  pick: "Pick a desk",
  desk: (role: Role, x: number) => ({ assistant: x ? `${x} to clear` : "All clear", underwriter: x ? `${x} to decide` : "Nothing to decide", senior: x ? n(x, "referral") : "No referrals", compliance: x ? `${n(x, "decision")} on record` : "No decisions yet" })[role],
  reading: (done: number, all: number) => `Reading the sample inbox. ${done} of ${all} done.`,
  add: "Or send in a submission of your own",
  password: "Password", wrong: "Wrong password.",
  small: "Tarnfield is fictional. So is every business, broker and document here.",
};
export const TODAY = {
  title: (role: Role, x: number, first?: string) => (!x ? "All clear" : `${{ assistant: `${x} to clear`, underwriter: `${x} to decide`, senior: n(x, "referral"), compliance: "" }[role]}. ${first} first.`),
  busy: "Reading the inbox", busyNote: "A minute or two per file. No need to wait here.", idle: "New submissions land here.",
  add: "Add a submission", open: "Open", decide: "Open and decide",
  groups: { ask: "Back to the broker", clear: "Ready to pass on", failed: "Read failed", quote: "Looks like a quote", refer: "Looks like a referral", decline: "Looks like a decline", loose: "Passed on with items open", senior: "More referrals" },
  reading: "Reading", withBroker: "With the broker", withAssistants: "Not ready yet",
  clock: "Inside one working day", clockNote: (days: number) => `First replies used to take ${days}.`, clockDone: "Every broker has a reply.",
  authority: "Your authority", within: "Everything here is within it.", above: (x: number) => `${n(x, "file")} over it. Quoting means a referral.`,
  keys: ["move", "open"],
};
export const WHY = { late: "Reply overdue", rivals: "Out to other markets", starts: (d: number) => (d < 0 ? "Start date passed" : `Starts in ${n(d, "day")}`), oldest: "Waiting longest" };
export const waitingFor = (t: string) => `Waiting ${t}`;
export const FILE = {
  insured: (value: string, x: number) => [value, ` TIV, ${n(x, "building")}`], losses: (x: number, years: number) => [String(x || "No"), ` ${x === 1 ? "loss" : "losses"} in ${years} years`], noLosses: ["No", " loss run"], starts: "Starts ",
  take: "Take it", yours: "Yours", record: "Record",
  reading: "Reading this one now", readingNote: "A minute or two. You can leave this page.", failed: "The read failed", again: "Try again",
  stale: "Out of date", staleNote: "Something changed after this was written.", update: "Update it",
  changed: "Changed since the last read",
  recommended: "Recommended", against: "The other side", conditions: "Subject to", noSource: "No source. Check it yourself.",
  basis: (docs: number, unsure: number) => `${n(docs, "document")} read. ${unsure ? `${n(unsure, "detail")} to check against the source.` : "Every detail traced to its line."}`,
  open: "Open items", none: "Nothing open", noneNote: "Documents agree. Nothing missing. Every appetite check passed.",
  conflict: (what: string, where: string) => `${where ? `${where}: ` : ""}${what} in conflict`, use: (v: string) => `Use ${v.toLowerCase()}`, other: "Neither",
  missing: (what: string, where: string) => `${where ? `${where}: ` : ""}${what} missing`, add: "Add it",
  details: "The risk", detailsNote: "Click any value for its source.", sov: "SOV", losses_: "Losses",
  outlook: "What moves it", raises: "Worse", lowers: "Better", checks: "Appetite checks", notes: "Also noted", history: "Activity", documents: "Documents",
  how: "How do you know?", howHint: "Priya confirmed by phone", save: "Save", cancel: "Cancel",
};
export const BROKER = {
  title: (first: string, x: number) => (x ? `${n(x, "open item")} for ${first}` : `Write to ${first}`), note: "One email, everything we need.", needed: "Needed to decide.",
  subject: "Subject", message: "Message", send: (first: string) => `Send to ${first}`, demo: "Demo: logged on the record, not emailed.", write: (first: string) => `Write to ${first}`,
  waiting: (first: string) => `With ${first}`, asked: (by: string, at: string) => `${by} wrote ${at}.`, read: "Read the message", reply: "Reply", files: "Attachments", addReply: "Add reply and re-read", sample: "Use the sample reply",
  bar: (x: number, first: string) => `${n(x, "open item")} for ${first}. Email drafted.`, barAction: "Review and send", barWaiting: (first: string) => `With ${first}.`, barReply: "Add reply",
};
export const PASS = { title: "Pass to underwriting", note: (x: number) => `Goes straight into the policy system. No rekeying.${x ? ` ${n(x, "open item")} will go with it.` : ""}`, action: "Confirm and pass on", bar: (x: number) => (x ? `${n(x, "open item")}. You can still pass it on.` : "Clear to pass on."), barAction: "Check details" };
export const DECIDE = {
  title: "Your call", hint: { quote: "Offer terms", decline: "Turn it down", refer: "Send to Ingrid Vale" }, why: "Why?", differs: "You're going against the recommendation. Why?", placeholder: "Goes on the record as you write it.",
  pick: "Pick one", go: { quote: "Quote it", decline: "Decline it", refer: "Refer it" }, goes: "Goes with the referral",
  bar: (x: number) => (x ? `${n(x, "open item")}. Your call.` : "Nothing open. Your call."), barAction: "Decide", against: "Against the recommendation.",
};
export const RECORDS = {
  lead: "Who decided, when and why. Nothing here can be edited.",
  audit: (against: number, all: number) => (!all ? "No decisions yet" : against ? `${n(against, "decision")} against the recommendation` : "Every decision followed the recommendation"),
  sealed: (x: number) => `${n(x, "record")} checked. None altered.`, broken: "Altered since it was written: ",
  search: "Business, person or reason", all: "All decisions", differs: "Against the recommendation", empty: "Decisions land here as they are made.", none: "No match.",
};
export const SAMPLE_NOTE = "Sample results. The agents aren't connected yet.";
