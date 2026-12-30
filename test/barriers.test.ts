/** "What would make this a quote?" Code finds what stands in the way, and applies the guide again to prove it. The agent only words it. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { wayToQuote } from "../src/lib/barriers";
import { noteTo, own, wordBarriers, wrongWording } from "../src/lib/agents/wording";
import type { RunResult } from "../src/lib/domain";
import type { runAgent } from "../src/lib/gemini";

const today = new Date("2026-12-30"), saved = fs.readdirSync("samples/saved-runs").map((f) => JSON.parse(fs.readFileSync(`samples/saved-runs/${f}`, "utf8")) as { insured: string; result: RunResult }), read = (name: string, action: string) => saved.find((s) => s.insured.startsWith(name) && s.result.recommendation!.action === action)!.result, way = (name: string, action: string) => wayToQuote(read(name, action), "Carrow Partners", today)!;
const answer = (items: { n: number; text: string }[]) => (async (call: { review?: (d: unknown) => string | null }) => { call.review?.({ items }); return { data: { items }, model: "m", inputTokens: 0, outputTokens: 0, apiCalls: 1, toolCalls: 0 }; }) as unknown as typeof runAgent;

test("every referral and decline names its rules, and the guide opens once each change is in place", () => {
  for (const s of saved.filter((x) => ["refer", "decline"].includes(x.result.recommendation!.action))) {
    const w = wayToQuote(s.result, "Carrow Partners", today)!; assert.ok(w.barriers.length && w.opens, s.insured);
    for (const c of s.result.checks.filter((x) => x.result === "refer" || x.result === "decline")) assert.ok(w.barriers.some((b) => b.rule === c.id), `${s.insured} ${c.id}`);
    for (const b of w.barriers) { assert.ok(b.sources.length, b.title); assert.ok(!/location \d|undefined|NaN/.test(b.title + b.now + b.change), b.now); }
  }
  assert.equal(wayToQuote(read("Tolland", "quote"), "Pike and Lowe", today), null, "a quote needs nothing changed"); assert.equal(wayToQuote(read("Kessler", "ask_broker"), "Orchard Risk", today), null, "a question to the broker says it already");
});
test("the evidence is specific to the file", () => {
  const [akron, ...rest] = way("Delmar", "refer").barriers; assert.equal(rest.length, 0, "the sprinklers are named once, though two rules rest on them"); assert.equal(akron.title, "Sprinkler protection at Akron"); assert.match(akron.change, /completion certificate.+31,000 sq ft/);
  assert.match(way("Benning", "refer").barriers.find((b) => b.rule === "G-06")!.change, /\$295,800.+\$36,100/); assert.deepEqual(way("Orrin", "refer").barriers.map((b) => [b.rule, !!b.ours]), [["G-02", true], ["G-08", false], ["G-09", false]]);
});
test("one change alone does not open the guide when two rules are in the way", () => {
  const r = read("Orrin", "refer"), dry = wayToQuote({ ...r, facts: r.facts.map((f) => (f.key === "ammonia_lb" ? { ...f, value: "9000", norm: "9000" } : f)), checks: r.checks.filter((c) => c.id !== "G-08") }, "Halden Brokerage", today)!;
  assert.deepEqual(dry.barriers.map((b) => b.rule), ["G-02", "G-09"]); assert.equal(dry.opens, true);
  assert.equal(wayToQuote({ ...r, checks: r.checks.filter((c) => c.id !== "G-09") }, "Halden Brokerage", today)!.opens, false, "a rule that was not named still counts");
});
test("the agent's words are used only when they keep to the item", async () => {
  const items = way("Delmar", "refer").barriers, [b] = items, good = "Please send a completion certificate that shows full sprinkler cover for all 31,000 sq ft at Akron, because part of the building is not protected yet.";
  assert.equal(wrongWording(good, b), null); assert.match(wrongWording(good.replace("31,000", "38,000"), b)!, /38000/);
  for (const t of ["Send the certificate and we will quote this at once.", "Once we have the certificate, we can then offer you terms.", "The certificate would guarantee a good result for this client."]) assert.match(wrongWording(t, b)!, /Do not promise/, t);
  assert.deepEqual(await wordBarriers(items, answer([{ n: 1, text: good }])), { texts: [good], model: "m" });
  assert.deepEqual(await wordBarriers(items, answer([{ n: 1, text: "Send it and we will quote this at once." }])), { texts: [own(b)], model: null }); assert.deepEqual((await wordBarriers(items, answer([]))).texts, [own(b)]);
  assert.match(noteTo("Priya", "Delmar Print Works", [good]), /not an offer of cover/);
});
test("a new limit does not claim to open a file that an agent's point still holds up", async () => {
  const { whatIf, readTry } = await import("../src/lib/what-if"), r = read("Benning", "refer"), row = { id: "x", reading: null, value: 1 } as unknown as import("../src/lib/view").Row;
  const [c] = whatIf([row], () => r, readTry("lossRatio", "70")!, today).changes; assert.equal(c.then, "Pass"); assert.equal(c.opens, false); assert.deepEqual(c.still, ["Liability Loss Pattern"]);
});
