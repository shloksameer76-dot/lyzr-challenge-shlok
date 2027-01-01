/**
 * An agent's sources have to fit what it says. Code already checks that each one exists. Here it checks what they are about:
 * a claim is no source for a statement about the insured value, and a statement about a rule rests on the values the rule used.
 * It runs on saved reads too. An id that no longer fits is taken away, never replaced by a guess.
 */
import type { Check, Fact, Loss, Premium } from "../domain";
import { totalInsuredValue, usable } from "../guidelines";

export type Evidence = { facts: Fact[]; losses: Loss[]; premiums: Premium[]; checks: Check[] };
const CLAIMS = /\b(loss(es)?|claims?|claimed|incurred|premiums?|incidents?|accidents?|damaged?|injur\w*|histor\w*|liability)\b/i;
const TOTAL = /\b(total )?(insured|property) values?\b|\btotal (sum insured|values?)\b|\btiv\b/i, LIMIT = /\bauthority\b|\b(underwriter|underwriting|insured value) limit\b/i;
const words = (t: string) => t.toLowerCase().match(/[a-z]{4,}/g) ?? [];

export function fitSources(text: string, given: string[], s: Evidence): string[] {
  const claims = new Set([...s.losses, ...s.premiums].map((x) => x.id)), said = new Set(words(text)), number = text.replace(/(\d),(?=\d{3})/g, "$1");
  const named = (l: Loss) => words(l.description).some((w) => said.has(w)) || number.includes(String(Math.round(l.incurred))) || text.includes(l.date);
  const aboutClaims = CLAIMS.test(text) || s.losses.some((l) => given.includes(l.id) && named(l));
  let out = aboutClaims ? given : given.filter((x) => !claims.has(x));
  // The total is the sum of every value, so it rests on all of them, unless the agent named some itself.
  const values = new Set(s.facts.filter((f) => /_value$|^stated_total$/.test(f.key)).map((f) => f.id));
  if ((TOTAL.test(text) || (LIMIT.test(text) && (out.includes("G-02") || !out.length))) && !out.some((x) => values.has(x))) out = [...totalInsuredValue(s.facts.filter(usable)).used.map((f) => f.id), ...out, ...(s.checks.some((c) => c.id === "G-02") ? ["G-02"] : [])];
  // A rule on its own leads to no document. The values it was applied to do.
  if (out.length && out.every((x) => /^G-/.test(x))) out = [...out, ...s.checks.filter((c) => out.includes(c.id) && (c.result !== "pass" || out.length === 1)).flatMap((c) => c.sources)];
  return [...new Set(out)];
}
/** The same for everything one read says. */
export const fitted = <T extends { sources: string[] }>(x: T, text: string, s: Evidence): T => { const sources = fitSources(text, x.sources, s); return { ...x, sources, ...(sources.length ? {} : { unsupported: true }) }; };
