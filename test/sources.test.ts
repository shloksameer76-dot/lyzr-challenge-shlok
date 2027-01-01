/** Where a figure came from is what Tarnfield trusts the product for. These hold that a source is about what is said, and that its place in the document is the right one. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { withRightSources, withoutOldLimit } from "../src/lib/agents/orchestrator";
import { describe } from "../src/lib/agents/shared";
import { fitSources } from "../src/lib/agents/sources";
import type { RunResult } from "../src/lib/domain";
import { applyGuidelines } from "../src/lib/guidelines";
import { cellsOf } from "../src/lib/headings";
import { cells } from "../src/lib/schedule";
import { whyNot } from "../src/lib/submissions";
import { figures } from "../src/lib/words";

const runs = fs.readdirSync("samples/saved-runs").map((f) => JSON.parse(fs.readFileSync(`samples/saved-runs/${f}`, "utf8")) as { insured: string; documents: { ref: string; filename: string }[]; result: RunResult });
const state = (r: RunResult) => ({ ...r, checks: applyGuidelines({ ...r, today: new Date("2026-12-30") }) });
const delmar = runs.find((x) => x.insured === "Delmar Print Works" && x.documents.length === 5)!, d = state(delmar.result);
const docsOf = (ids: string[], r: RunResult) => [...new Set(ids.flatMap((id) => [...r.facts, ...r.losses, ...r.premiums, ...r.notes].filter((x) => x.id === id).map((x) => x.doc)))];

test("a statement about the insured value rests on the building list, never on a claim", () => {
  for (const t of ["Total insured value exceeds authority. The total insured value of 18400000 dollars exceeds the underwriter limit of 10000000 dollars.", "The total insured value is $18.4 million."]) for (const given of [["L1"], ["L1", "G-02"], ["R1"], ["G-02"], []]) {
    const ids = fitSources(t, given, d); assert.deepEqual(docsOf(ids, d), ["D2"], `${t} ${given}`); assert.equal(ids.filter((x) => /^F/.test(x)).length, 9, "every value in the total"); assert.ok(ids.includes("G-02"));
  }
  const own = d.facts.find((f) => f.key === "building_value")!.id; assert.deepEqual(fitSources("The total insured value is high.", [own, "L1"], d), [own], "what the agent named itself stays");
});
test("a claim stays a source for what is about claims, and goes from what is not", () => {
  for (const t of ["The five-year loss ratio is 12 percent.", "Water came in through a roof drain.", "One event cost $48,200.", "Nothing since 2024-02-19."]) assert.deepEqual(fitSources(t, ["L1"], d), ["L1"], t);
  assert.deepEqual(fitSources("Solid masonry construction.", ["L1"], d), []);
});
test("a rule on its own leads to the values it was applied to", () => {
  const r = state(runs.find((x) => x.insured === "Orrin Cold Storage")!.result);
  assert.deepEqual(docsOf(fitSources("Refer for ammonia engineering review.", ["G-08"], r), r), [r.facts.find((f) => f.key === "ammonia_lb")!.doc]);
});
test("no saved read points a statement about the insured value to the claims, as it was read or as it is shown", () => {
  for (const s of runs) {
    const now = state(s.result);
    for (const r of [s.result, withoutOldLimit(s.result)]) {
      const x = withRightSources(r, now), all = [...x.findings.map((f) => ({ t: `${f.title}. ${f.detail}`, s: f.sources })), ...x.risk.factors.map((f) => ({ t: `${f.title}. ${f.detail}`, s: f.sources })), ...(x.recommendation ? [...x.recommendation.reasons, ...x.recommendation.counterpoints].map((y) => ({ t: y.text, s: y.sources })) : [])];
      for (const y of all) if (/insured value/i.test(y.t) && !/loss|claim/i.test(y.t)) assert.ok(!y.s.some((id) => /^[LR]\d/.test(id)) && docsOf(y.s, now).length > 0, `${s.insured}: ${y.t} ${y.s}`);
      // Nothing that was right is lost: everything that had a source in a document still has one.
      r.findings.forEach((f, i) => { if (docsOf(f.sources, now).length) assert.ok(docsOf(x.findings[i].sources, now).length, `${s.insured}: ${f.title}`); });
    }
  }
});
test("the agents are not given the total among the claims", () => {
  const t = describe(d), losses = /<losses>[^]*<\/losses>/.exec(t)![0]; assert.doesNotMatch(losses, /insured value/i); assert.match(t, /<total_insured_value>\n\$18,400,000, the sum of F\d+/);
});
test("one value is one cell, also when the agent quoted the whole row", () => {
  const lines = fs.readFileSync("samples/delmar-print-works/locations_and_values.csv", "utf8").trim().split(/\r?\n/), head = cells(lines[0]), row = cells(lines[1]), at = (f: Parameters<typeof cellsOf>[2]) => cellsOf(head, row, f).map((i) => head[i]);
  assert.deepEqual(at({ key: "building_value", norm: "3300000", quote: lines[1] }), ["Building value"]); assert.deepEqual(at({ key: "bi_value", norm: "1000000", quote: "1000000" }), ["Business income value"]);
  assert.deepEqual(at({ key: "sprinklers", norm: "full", quote: "Full" }), ["Sprinklers"]); assert.deepEqual(at({ key: "address", norm: "640 Webster Street, Dayton, OH 45404", quote: lines[1] }), ["Address"]); assert.deepEqual(at({ quote: lines[1] }), [], "a note is about the whole row");
  const same = [...row]; same[9] = same[8]; assert.deepEqual(cellsOf(head, same, { key: "building_value", norm: same[8], quote: same[8] }), [8], "two equal amounts are told apart by their headings");
  for (const s of runs.filter((x) => x.insured === "Delmar Print Works")) for (const f of s.result.facts.filter((x) => x.verified && x.doc === "D2")) assert.equal(cellsOf(head, cells(lines[f.line - 1]), f).length, 1, `${f.key} ${f.location}`);
});
test("amounts are written the way people read them", () => {
  for (const [a, b] of [["of 18400000 dollars exceeds 10000000 dollars.", "of $18,400,000 exceeds $10,000,000."], ["$18400000 in all", "$18,400,000 in all"], ["2,000,000 dollars", "$2,000,000"], ["31000 square feet and 14000 lbs", "31,000 square feet and 14,000 lbs"], ["$18,400,000, built in 1997 for $21.6 million", "$18,400,000, built in 1997 for $21.6 million"], ["valued 2026-12-01, policy P-20417", "valued 2026-12-01, policy P-20417"]]) assert.equal(figures(a), b);
});
test("the line under the underwriter's buttons says what is over the limit", () => {
  const rob = { role: "underwriter" } as Parameters<typeof whyNot>[1], facts = d.facts.filter((f) => f.key !== "sprinklers"), checks = applyGuidelines({ ...d, facts, today: new Date("2026-12-30") }).filter((c) => c.id === "G-02");
  assert.equal(whyNot("quote", rob, { status: "underwriter" }, { ...d, facts, checks }), "Above your authority: the insured value is $18.4m and your limit is $10m. You can refer it.");
});
