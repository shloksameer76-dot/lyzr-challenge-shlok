/** The words shared between pages. Lines about one submission are worked out in view.ts, from what was read. */
import type { AgentName, CheckResult, Status } from "./domain";

/** The name in sentences, and the word beside it that says what the app is for. Both are changed here. */
export const NAME = "Tarn", PURPOSE = "Underwriting", PRODUCT = `${NAME} ${PURPOSE}`;
export const PROMISE = "See where every figure came from.";
const STATUS: Record<Status, string> = { new: "Being read", review: "With an assistant", broker: "With the broker", underwriter: "With an underwriter", referred: "With the senior underwriter", escalated: "With the Chief Underwriting Officer", quoted: "Quoted", declined: "Declined" };
export const statusLabel = (s: Status) => STATUS[s];
export const AGENT: Record<AgentName, { name: string; does: string }> = {
  intake: { name: "Intake", does: "Reads the documents" }, verification: { name: "Verification", does: "Checks our own records" }, risk: { name: "Risk", does: "Weighs the risk" },
  triage: { name: "Triage", does: "Suggests the next step" }, intelligence: { name: "Intelligence", does: "Answers questions" },
};
export const CHECK: Record<CheckResult, { tone: "g" | "r" | "a"; word: string }> = { pass: { tone: "g", word: "Pass" }, refer: { tone: "r", word: "Refer" }, decline: { tone: "r", word: "Decline" }, missing: { tone: "a", word: "Missing" }, unmatched: { tone: "a", word: "Check" }, conflict: { tone: "r", word: "Conflict" } };
export const WHY = { late: "past our one-day target", rivals: "other insurers are looking at it", starts: (d: number) => (d < 0 ? "the start date has passed" : `cover starts in ${d} ${d === 1 ? "day" : "days"}`) };
