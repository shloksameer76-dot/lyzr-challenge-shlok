/** What a new read changed, so nobody has to compare two versions by eye. */
import { ACTION_LABEL, FACTS, type RunResult } from "./domain";
import { bestFact, conflictsIn, missingFacts, plainValue } from "./guidelines";
import { longDate, placeName } from "./schedule";

export function whatChanged(before: RunResult | undefined, now: RunResult): string[] {
  if (!before?.recommendation || !now.recommendation) return [];
  const out: string[] = [], where = (l: number) => (l ? ` for ${placeName(now.facts, l)}` : "");
  const a = before.recommendation.action, b = now.recommendation.action;
  if (a !== b) out.push(`The recommendation moved from "${ACTION_LABEL[a]}" to "${ACTION_LABEL[b]}".`);
  const missing = missingFacts(now.facts), same = (x: { key: string; location: number }) => (y: { key: string; location: number }) => x.key === y.key && x.location === y.location;
  for (const m of missingFacts(before.facts)) if (!missing.some(same(m))) out.push(`${FACTS[m.key].label}${where(m.location)} is now ${longDate(plainValue(bestFact(now.facts, m.key, m.location)!))}.`);
  const open = conflictsIn(now.facts), was = conflictsIn(before.facts);
  for (const c of was) if (!open.some(same(c))) out.push(`${FACTS[c.key].label}${where(c.location)} is settled.`);
  for (const c of open) if (!was.some(same(c))) out.push(`The documents now disagree about ${FACTS[c.key].label.toLowerCase()}${where(c.location)}.`);
  const failing = (r: RunResult) => new Set(r.checks.filter((c) => ["refer", "decline"].includes(c.result)).map((c) => c.title));
  const f0 = failing(before), f1 = failing(now);
  for (const t of f1) if (!f0.has(t)) out.push(`${t} now needs attention.`);
  for (const t of f0) if (!f1.has(t)) out.push(`${t} is no longer a concern.`);
  return out.length ? out : ["Nothing that affects the recommendation."];
}
