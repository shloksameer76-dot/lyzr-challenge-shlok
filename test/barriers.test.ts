/** "What would make this a quote?" Code finds what stands in the way, and applies the guide again to prove it. The agent only words it. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { wayToQuote } from "../src/lib/barriers";
import { givesAway, noteTo, wordBarriers, wrongWording } from "../src/lib/agents/wording";
import { applyGuidelines } from "../src/lib/guidelines";
import type { RunResult } from "../src/lib/domain";
import type { runAgent } from "../src/lib/gemini";

const today = new Date("2026-12-30"), saved = fs.readdirSync("samples/saved-runs").map((f) => JSON.parse(fs.readFileSync(`samples/saved-runs/${f}`, "utf8")) as { insured: string; result: RunResult }).map((s) => ({ ...s, result: { ...s.result, checks: applyGuidelines({ ...s.result, today }) } })), read = (name: string, action: string) => saved.find((s) => s.insured.startsWith(name) && s.result.recommendation!.action === action)!.result, way = (name: string, action: string) => wayToQuote(read(name, action), "Carrow Partners", today)!;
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
  const [value, akron, ...rest] = way("Delmar", "refer").barriers; assert.match(value.change, /senior underwriter.+\$8,400,000 lower/); assert.equal(value.tell, null, "our limit stays with us"); assert.equal(rest.length, 0, "the sprinklers are named once, though two rules rest on them"); assert.equal(akron.title, "Sprinkler protection at Akron"); assert.match(akron.change, /completion certificate.+31,000 sq ft/);
  assert.match(way("Benning", "refer").barriers.find((b) => b.rule === "G-06")!.change, /\$295,800.+\$36,100/); assert.deepEqual(way("Orrin", "refer").barriers.map((b) => [b.rule, b.tell === null]), [["G-02", true], ["G-08", false], ["G-09", false]]);
});
test("one change alone does not open the guide when two rules are in the way", () => {
  const r = read("Orrin", "refer"), dry = wayToQuote({ ...r, facts: r.facts.map((f) => (f.key === "ammonia_lb" ? { ...f, value: "9000", norm: "9000" } : f)), checks: r.checks.filter((c) => c.id !== "G-08") }, "Halden Brokerage", today)!;
  assert.deepEqual(dry.barriers.map((b) => b.rule), ["G-02", "G-09"]); assert.equal(dry.opens, true);
  assert.equal(wayToQuote({ ...r, checks: r.checks.filter((c) => c.id !== "G-09") }, "Halden Brokerage", today)!.opens, false, "a rule that was not named still counts");
});
test("the agent's words are used only when they keep to the item", async () => {
  const [tell] = way("Delmar", "refer").barriers.flatMap((b) => b.tell ?? []), good = "Please send a completion certificate that shows the sprinklers cover all 31,000 sq ft at Akron, once the work there is done.";
  assert.equal(wrongWording(good, tell), null); assert.match(wrongWording(good.replace("31,000", "38,000"), tell)!, /38000/);
  for (const t of ["Send the certificate and we will quote this at once.", "Once we have the certificate, we can then offer you terms.", "The certificate would guarantee a good result for this client."]) assert.match(wrongWording(t, tell)!, /Do not promise/, t);
  assert.deepEqual(await wordBarriers([tell], answer([{ n: 1, text: good }])), { texts: [good], model: "m" });
  assert.deepEqual(await wordBarriers([tell], answer([{ n: 1, text: "Send it and we will quote this at once." }])), { texts: [tell], model: null }); assert.deepEqual((await wordBarriers([tell], answer([]))).texts, [tell]);
});
test("a note to the broker never holds one of our limits", async () => {
  for (const s of saved.filter((x) => ["refer", "decline"].includes(x.result.recommendation!.action))) for (const b of wayToQuote(s.result, "Carrow Partners", today)!.barriers) if (b.tell) assert.equal(givesAway(b.tell), false, b.tell);
  const tell = way("Benning", "refer").barriers.find((b) => b.rule === "G-06")!.tell!, ammonia = way("Orrin", "refer").barriers[1].tell!;
  for (const [t, own] of [["Your losses are $36,100 higher than we would like to see here.", tell], ["Please send a newer loss run, because our guide requires a lower figure.", tell], ["Claims are at 67% of the premium, so please send the latest loss run.", tell], ["Please show that the ammonia charge is 10,000 lb or less on this site.", ammonia], ["Please show that the ammonia on site is under our threshold.", ammonia]]) assert.ok(wrongWording(t, own), t);
  assert.ok(givesAway("Values above $10m go to someone else.")); assert.ok(givesAway("The charge has to be 10,000 lb.")); assert.equal(givesAway("Sprinklers cover all 25,000 sq ft.", ["A certificate for all 25,000 sq ft."]), false);
  assert.match(noteTo("Nadia", "Benning Hotels", [tell], "refer"), /with our underwriters/); assert.ok(!/outside/.test(noteTo("Nadia", "Benning Hotels", [tell], "refer"))); assert.match(noteTo("Alicia", "Lakefront", ["x"], "decline"), /outside what we can consider[^]+not an offer of cover/);
});
test("a new limit does not claim to open a file that an agent's point still holds up", async () => {
  const { whatIf, readTry } = await import("../src/lib/what-if"), r = read("Benning", "refer"), row = { id: "x", reading: null, value: 1 } as unknown as import("../src/lib/view").Row;
  const [c] = whatIf([row], () => r, readTry("lossRatio", "70")!, today).changes; assert.equal(c.then, "Pass"); assert.equal(c.opens, false); assert.deepEqual(c.still, ["Underwriter authority", "Liability Loss Pattern"]);
});
