/** A wrong insured value is the client's most serious error. These hold what code does about one, and who may quote how much. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { withoutOldLimit } from "../src/lib/agents/orchestrator";
import { needed } from "../src/lib/agents/letter";
import { USERS, type Doc, type Fact, type FactKey, type RunResult } from "../src/lib/domain";
import { GUIDELINES, LIMITS, allowedActions, applyGuidelines, conflictsIn, refersTo, totalGap, valueDisputed } from "../src/lib/guidelines";
import { urgency } from "../src/lib/priority";
import { whyNot } from "../src/lib/submissions";
import { statedTotals, withTotals } from "../src/lib/totals";

const today = new Date("2026-12-30");
const runs = fs.readdirSync("samples/saved-runs").map((f) => JSON.parse(fs.readFileSync(`samples/saved-runs/${f}`, "utf8")) as { insured: string; result: RunResult });
const doc = (ref: string, filename: string, text: string) => ({ ref, filename, lines: text.split("\n").map((t, i) => ({ n: i + 1, text: t })) }) as unknown as Doc;
const fact = (key: FactKey, location: number, norm: string, d = "D1") => ({ id: `F${key}${location}${d}`, key, location, value: norm, norm, doc: d, line: 1, quote: norm, verified: true }) as Fact;
const two = [fact("address", 1, "12 Mill Road, Dayton, OH"), fact("address", 2, "9 Canal Street, Toledo, OH"), fact("building_value", 1, "4000000"), fact("contents_value", 1, "1000000"), fact("building_value", 2, "2000000"), fact("contents_value", 2, "500000")];
const check = (facts: Fact[], id: string) => applyGuidelines({ facts, losses: [], premiums: [], records: [], today } as unknown as Parameters<typeof applyGuidelines>[0]).filter((c) => c.id === id);

test("the total is read where a document states one in full, and nowhere else", () => {
  const of = (text: string, name = "letter.pdf") => statedTotals([doc("D1", name, text)], two).map((f) => f.norm);
  for (const t of ["Total insured value: $7,500,000", "The total insured value is $7,500,000 for both sites.", "TIV $7,500,000", "Total sum insured of 7500000"]) assert.deepEqual(of(t), ["7500000"], t);
  for (const t of ["Total insured value is about $7.5m", "Total insured value: 7,500,000 million", "Total insured value for Toledo: $2,500,000", "Location 2 total insured value: $2,500,000", "Total incurred: $7,500,000", "Total building area: 75,000 sq ft"]) assert.deepEqual(of(t), [], t);
  const sheet = "Location,Address,Building value,Contents value\n1,12 Mill Road,4000000,1000000\n2,9 Canal Street,2000000,500000\n";
  assert.deepEqual(of(sheet + "Total,,6000000,1500000", "values.csv"), ["7500000"]); assert.deepEqual(of(sheet, "values.csv"), []);
});
test("a total that the values do not add up to stops a quote, for a person to settle", () => {
  const right = withTotals(two, [doc("D1", "a.pdf", "Total insured value: $7,500,000")]), wrong = withTotals(two, [doc("D1", "a.pdf", "Total insured value: $75,000,000")]);
  assert.equal(totalGap(right), null); assert.equal(check(right, "G-12")[0].result, "pass");
  assert.deepEqual([totalGap(wrong)!.stated, totalGap(wrong)!.sum], [75e6, 7.5e6]); const [c] = check(wrong, "G-12"); assert.equal(c.result, "conflict"); assert.match(c.detail, /\$75,000,000.+\$7,500,000.+\$67,500,000 less/);
  assert.ok(!allowedActions([c], []).includes("quote")); const asks = needed({ facts: wrong, checks: [c] }); assert.ok(asks.some((n) => /\$75,000,000.+\$7,500,000/.test(n.question)), "the broker is given both figures");
  const fixed = [...wrong, { ...fact("building_value", 1, "71500000"), id: "F99", enteredBy: { name: "Maya", at: "", reason: "Typed short" } } as Fact]; assert.equal(totalGap(fixed), null, "a corrected value settles it");
  assert.equal(totalGap(wrong.filter((f) => !(f.key === "building_value" && f.location === 2))), null, "a missing value is asked for first");
});
test("a building value that differs between the form and the schedule stops a quote", () => {
  const facts = [...two, fact("building_value", 1, "3500000", "D2")]; assert.deepEqual(conflictsIn(facts).map((c) => [c.key, c.location]), [["building_value", 1]]);
  const [c] = check(facts, "G-12"); assert.equal(c.result, "conflict"); assert.ok(!allowedActions([c], []).includes("quote"));
  const [ask] = needed({ facts, checks: [c] }).filter((n) => n.both); assert.match(ask.question, /D1 says \$4,000,000.+D2 says \$3,500,000.+Which is right/, "the broker is given both values and where each stands");
  assert.equal(valueDisputed(facts), true); assert.equal(valueDisputed([...facts, { ...fact("building_value", 1, "3500000"), id: "F98", enteredBy: { name: "Maya", at: "", reason: "The broker confirmed it" } } as Fact]), false, "a person confirms it");
  for (const u of USERS.filter((x) => ["underwriter", "senior", "chief"].includes(x.role))) assert.match(whyNot("quote", u, { status: u.role === "underwriter" ? "underwriter" : "referred" }, { ...runs[0].result, facts, checks: [c] })!, /not confirmed/, u.name);
});
test("an underwriter refers anything above ten million, and above fifty it is the Chief Underwriting Officer's", () => {
  const at = (n: number) => check([fact("building_value", 1, String(n)), fact("contents_value", 1, "0")], "G-02")[0];
  assert.equal(at(LIMITS.underwriterTiv).result, "pass"); assert.equal(at(10_000_001).result, "refer"); assert.doesNotMatch(at(50_000_000).detail, /Chief/); assert.match(at(50_000_001).detail, /only the Chief Underwriting Officer/);
  for (const n of [LIMITS.underwriterTiv, LIMITS.seniorTiv]) assert.ok(GUIDELINES[1].text.includes(n.toLocaleString("en-US")));
});
test("a read from before the limit changed says nothing about the old one", () => {
  for (const s of runs) {
    const r = withoutOldLimit(s.result), said = JSON.stringify([r.findings, r.risk, r.recommendation && { ...r.recommendation, broker_email: null }]);
    assert.doesNotMatch(said, /\$?20,000,000|twenty million|\$20 ?m|authority limit|within authority/i, s.insured); assert.ok(r.recommendation!.headline, s.insured);
  }
});
test("a referral goes to the senior underwriter up to fifty million, and to the Chief Underwriting Officer above it", () => {
  assert.equal(refersTo("underwriter", 18_400_000).role, "senior"); assert.equal(refersTo("underwriter", LIMITS.seniorTiv).role, "senior"); assert.equal(refersTo("underwriter", 50_000_001).role, "chief"); assert.equal(refersTo("senior", 18_400_000).role, "chief");
  const [, rob, helen, ingrid] = USERS, big = (n: number) => { const facts = [fact("building_value", 1, String(n)), fact("contents_value", 1, "0")]; return { ...runs[0].result, facts, checks: check(facts, "G-02") }; };
  assert.match(whyNot("quote", rob, { status: "underwriter" }, big(18e6))!, /refer it/); assert.equal(whyNot("quote", helen, { status: "referred" }, big(18e6)), undefined); assert.match(whyNot("quote", helen, { status: "referred" }, big(51e6))!, /above your limit/);
  assert.match(whyNot("quote", helen, { status: "escalated" }, big(18e6))!, /Chief Underwriting Officer/); assert.equal(whyNot("quote", ingrid, { status: "escalated" }, big(51e6)), undefined); assert.ok(whyNot("refer", ingrid, { status: "escalated" }, big(51e6)));
  const doubt = { ...big(18e6), facts: withTotals(two, [doc("D1", "a.pdf", "Total insured value: $75,000,000")]) }; for (const u of [helen, ingrid]) { assert.match(whyNot("quote", u, { status: "referred" }, doubt)!, /not confirmed/); assert.equal(whyNot("decline", u, { status: "referred" }, doubt), undefined); }
});
test("the queue is oldest first, and a start date only decides within the same hour", () => {
  const now = new Date("2026-12-30T12:00:00Z"), at = (iso: string, more = {}) => urgency({ status: "review", received_at: new Date(iso), replied_at: null, effective_date: null, result: null, ...more } as unknown as Parameters<typeof urgency>[0], now).score;
  assert.ok(at("2026-12-29T08:00:00Z") > at("2026-12-29T12:00:00Z", { effective_date: "2027-01-02", result: { facts: [fact("competing_insurers", 0, "yes")], recommendation: { action: "quote" } } })); assert.ok(at("2026-12-29T10:20:00Z", { effective_date: "2027-01-02" }) > at("2026-12-29T10:10:00Z"));
});
