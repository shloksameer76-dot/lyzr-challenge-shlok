/** "Try a new rule": applies the guide to the open submissions again with one limit changed. It only reads. No rule, submission or record is changed. */
import type { RunResult } from "./domain";
import { foundPoint } from "./barriers";
import { LIMITS, allowedActions, applyGuidelines } from "./guidelines";
import type { Row } from "./view";

type Key = keyof typeof LIMITS;
/** The limits that can be tried. scale turns what a person types into what the guide stores. */
export const TRIES: { key: Key; rule: string; label: string; unit: string; scale: number; min: number; max: number; idea: number }[] = [
  { key: "underwriterTiv", rule: "G-02", label: "Underwriter authority", unit: "$ million", scale: 1e6, min: 1, max: 100, idea: 25 },
  { key: "lossRatio", rule: "G-06", label: "Loss ratio", unit: "% of premium", scale: 0.01, min: 1, max: 200, idea: 70 },
  { key: "sprinklerArea", rule: "G-03", label: "Full sprinklers needed above", unit: "sq ft", scale: 1, min: 1000, max: 500_000, idea: 35_000 },
  { key: "roofAge", rule: "G-04", label: "Roof age", unit: "years", scale: 1, min: 1, max: 60, idea: 15 },
  { key: "ammoniaLb", rule: "G-08", label: "Ammonia on site", unit: "lb", scale: 1, min: 100, max: 100_000, idea: 15_000 },
];
export type Try = (typeof TRIES)[number];
export const nowOf = (t: Try) => +(LIMITS[t.key] / t.scale).toFixed(2);
/** A limit in the words the page uses. */
export const say = (t: Try, n: number) => { const s = n.toLocaleString("en-US"); return t.key === "underwriterTiv" ? `$${s}m` : t.key === "lossRatio" ? `${s}%` : `${s} ${t.unit}`; };
/** What was typed, or undefined when it is not a limit that can be tried. */
export function readTry(rule: unknown, to: unknown): { t: Try; to: number } | undefined {
  const t = TRIES.find((x) => x.key === rule), n = Number(String(to ?? "").replace(/[$,%\s]/g, ""));
  return t && String(to ?? "").trim() && Number.isFinite(n) && n >= t.min && n <= t.max ? { t, to: n } : undefined;
}
export type Change = { r: Row; /** The rule now, and with the new limit. */ was: "Pass" | "Refer"; then: "Pass" | "Refer"; /** The other rules that would still have to be answered. */ still: string[]; /** True when an underwriter could quote it with the new limit, and cannot now. */ opens: boolean };
export function whatIf(open: Row[], resultOf: (id: string) => RunResult | null | undefined, { t, to }: { t: Try; to: number }, today = new Date()) {
  const limits = { ...LIMITS, [t.key]: to * t.scale }, read = open.flatMap((r) => { const x = resultOf(r.id); return x?.recommendation && r.reading === null ? [{ r, x }] : []; });
  const word = (cs: ReturnType<typeof applyGuidelines>) => (cs.some((c) => c.id === t.rule && c.result === "refer") ? "Refer" : "Pass") as Change["was"];
  const changes = read.flatMap(({ r, x }): Change[] => {
    const before = applyGuidelines({ ...x, today }), after = applyGuidelines({ ...x, today, limits }), was = word(before), then = word(after);
    if (was === then) return [];
    const may = (cs: typeof after) => allowedActions(cs, x.findings).includes("quote");
    // A point an agent found, such as a pattern of claims, also stands in the way of a quote.
    const found = ["G-13", "G-14", "G-15"].flatMap((id) => foundPoint(x, id)?.title ?? []);
    return [{ r, was, then, still: [...new Set([...after.filter((c) => c.result !== "pass" && c.id !== t.rule).map((c) => c.title), ...found])], opens: may(after) && !may(before) && !found.length }];
  });
  return { changes, value: changes.reduce((n, c) => n + c.r.value, 0), read: read.length };
}
