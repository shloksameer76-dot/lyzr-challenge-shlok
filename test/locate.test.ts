/** Intake reads the right values and points to the wrong places. Code finds the real line, and what stays unmatched goes to a person, never to the broker. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { before, test } from "node:test";
import type { Doc, RunResult } from "../src/lib/domain";

const dir = "samples/to-add/alder-creek-brewing/", saved = JSON.parse(fs.readFileSync("samples/saved-runs/35b6baf4aab49edb.json", "utf8")).result as RunResult, today = new Date("2026-12-30");
let docs: Doc[], intake: typeof import("../src/lib/agents/intake"), guide: typeof import("../src/lib/guidelines"), good: any;
type Claim = { key: string; location: number; doc: string; line: number; quote: string; value: string; norm: string };
const strip = (x: any) => { const { id: _, verified: _v, problem: _p, ...rest } = x; return rest; }, files: Record<string, string> = { D1: "2_application.pdf", D2: "3_schedule_of_values.xlsx", D3: "4_loss_run.csv" };
before(async () => {
  process.env.GEMINI_API_KEY = "test"; const { readLines } = await import("../src/lib/documents"); intake = await import("../src/lib/agents/intake"); guide = await import("../src/lib/guidelines");
  const eml = fs.readFileSync(`${dir}1_broker_email.eml`, "utf8").replace(/\r/g, "");
  docs = [{ ref: "D0", filename: "Broker's email", sha256: "", lines: await readLines("a.txt", Buffer.from(`Subject: New submission\n${eml.slice(eml.indexOf("\n\n") + 2).trim()}`)) }];
  for (const [ref, filename] of Object.entries(files)) docs.push({ ref, filename, sha256: "", lines: await readLines(filename, fs.readFileSync(dir + filename)) });
  good = { facts: saved.facts.map(strip), losses: saved.losses.map(strip), premiums: saved.premiums.map(strip), notes: [] };
});
const spoil = (how: (c: any) => object) => ({ ...good, facts: good.facts.map((c: Claim) => ({ ...c, ...how(c) })), losses: good.losses.map((c: any) => ({ ...c, ...how(c) })), premiums: good.premiums.map((c: any) => ({ ...c, ...how(c) })) });
const where = (f: { key?: string; location?: number; doc: string; line: number; norm?: string }) => `${f.key ?? ""} ${f.location ?? ""} ${f.norm ?? ""} ${f.doc}:${f.line}`, sorted = (x: any[]) => x.map(where).sort();
const next: Record<string, string> = { D0: "D1", D1: "D2", D2: "D3", D3: "D0" };

const WAYS: Record<string, (c: Claim) => object> = {
  "the next document": (c) => ({ doc: next[c.doc] }), "a document that is not there": () => ({ doc: "D9" }), "the file name": (c) => ({ doc: files[c.doc] ?? c.doc }), "the wrong lines": (c) => ({ line: c.line + 4 }),
  "the line number inside the quote": (c) => ({ quote: `${c.line}| ${c.quote}` }), "both the wrong document and line": (c) => ({ doc: next[c.doc], line: 1 }),
};
for (const [name, how] of Object.entries(WAYS)) test(`right values that point to ${name} are matched to their real lines`, () => {
  const read = intake.checkIntake(spoil(how), docs), all = [...read.facts, ...read.losses, ...read.premiums];
  assert.deepEqual(all.filter((x) => !x.verified).map(where), []);
  assert.deepEqual(sorted(read.facts), sorted(good.facts)); assert.deepEqual(sorted(read.losses), sorted(good.losses)); assert.deepEqual(sorted(read.premiums), sorted(good.premiums));
  const checks = guide.applyGuidelines({ ...read, today }); assert.deepEqual(checks.filter((c) => c.result !== "pass").map((c) => `${c.id} ${c.result}`), ["G-01 missing", "G-02 refer", "G-03 refer", "G-12 conflict"]);
});
test("slightly changed quotes are matched, and the words on the page are kept", () => {
  const change = (c: Claim) => ({ quote: /^\d{5,}$/.test(c.quote) ? `$${Number(c.quote).toLocaleString("en-US")}` : c.key === "sprinklers" && c.doc === "D1" ? c.quote.replace("at Covington", "in Covington") : /: /.test(c.quote) ? c.quote.replace(": ", " - ") : `${c.quote} .` });
  const read = intake.checkIntake({ ...good, facts: good.facts.map((c: Claim) => ({ ...c, ...change(c) })) }, docs), plain = (s: string) => s.replace(/"/g, "").toLowerCase();
  assert.deepEqual(read.facts.filter((x) => !x.verified).map(where), []); assert.deepEqual(sorted(read.facts), sorted(good.facts));
  for (const f of read.facts) assert.ok(plain(docs.find((d) => d.ref === f.doc)!.lines.find((l) => l.n === f.line)!.text).includes(plain(f.quote)), f.quote);
});
test("a value the documents do not say is never matched to something near it", () => {
  const change: Record<string, { value: string; norm: string; quote: string }> = {
    building_value: { value: "9900000", norm: "9900000", quote: "9900000" }, year_built: { value: "2017", norm: "2017", quote: "2017" }, sprinklers: { value: "None", norm: "none", quote: "None" }, effective_date: { value: "2027-03-01", norm: "2027-03-01", quote: "Effective date: 2027-03-01" },
    prior_cancellation: { value: "Yes", norm: "yes", quote: "Yes" }, address: { value: "1 Elm Street, Dayton, OH 45402", norm: "1 Elm Street, Dayton, OH 45402", quote: "1 Elm Street" },
  };
  for (const [key, to] of Object.entries(change)) {
    const c = good.facts.find((f: Claim) => f.key === key), f = intake.checkIntake({ ...good, facts: [...good.facts.filter((x: Claim) => x !== c), { ...c, ...to, doc: "D3" }] }, docs).facts.find((x) => x.key === key && x.norm === to.norm)!;
    assert.equal(f.verified, false, `${key} was matched to ${f.doc}:${f.line}`);
  }
  // The value of one building is not a source for the other.
  const two = good.facts.find((f: Claim) => f.key === "building_value" && f.location === 2), mixed = intake.checkIntake({ ...good, facts: good.facts.map((f: Claim) => (f === two ? { ...f, value: "3600000", norm: "3600000", quote: "3600000", line: 3 } : f)) }, docs).facts.find((f) => f.key === "building_value" && f.location === 2)!;
  assert.equal(mixed.verified, false); assert.match(mixed.problem!, /another building/);
});
test("a value that was read but not matched goes to a person, and is not asked of the broker", async () => {
  const { completeQuestions, needed } = await import("../src/lib/agents/letter"), { gapsOf } = await import("../src/lib/view"), off = ["insured_name", "effective_date", "building_value", "coverage_requested", "loss_run_valued"];
  const facts = intake.checkIntake(good, docs).facts.map((f) => (off.includes(f.key) ? { ...f, verified: false } : f)), r = { ...saved, facts, recommendation: null }, checks = guide.applyGuidelines({ ...r, today }), state = { facts, checks, losses: saved.losses };
  assert.deepEqual(guide.missingFacts(facts).map((m) => `${m.key} ${m.location}`), ["roof_year 2"]); assert.equal(guide.unmatchedFacts(facts).length, 6);
  assert.deepEqual(checks.filter((c) => c.id === "G-01").map((c) => c.result), ["unmatched", "missing"]); assert.equal(checks.find((c) => c.id === "G-02")?.result ?? "unmatched", "unmatched"); assert.equal(checks.find((c) => c.id === "G-07")!.result, "unmatched");
  const asks = completeQuestions([{ question: "Could you tell us the legal name and the building value?", why: "", blocks_decision: true }], state, []);
  assert.equal(needed(state).length, 2); assert.equal(asks.length, 2); assert.ok(asks.every((q) => /roof|sprinkler/.test(q.question) && !/name|value|start|cover|loss/.test(q.question)), asks.map((q) => q.question).join());
  const gap = gapsOf({ ...r, checks }); assert.equal(gap.check, 6); assert.match(gap.note, /6 values to check against the documents/);
  // With nothing missing and only this left, no letter is written and no quote is suggested.
  const whole = [...facts.filter((f) => !(f.key === "sprinklers" && f.doc === "D1")), { ...facts.find((f) => f.key === "roof_year")!, id: "F99", location: 2 }], rest = guide.applyGuidelines({ ...r, facts: whole, today });
  assert.deepEqual(guide.allowedActions(rest), ["refer"]); assert.match(gapsOf({ ...r, facts: whole, checks: rest }).title, /^6 values to check/);
});
test("a different value that could not be matched is not dropped in silence", () => {
  const f = saved.facts.find((x) => x.key === "sprinklers" && x.location === 1)!, facts = [f, { ...f, id: "F90", doc: "D1", value: "Partial", norm: "partial", verified: false }], u = guide.unmatchedFacts(facts);
  assert.equal(u[0].other!.norm, "full"); assert.deepEqual(guide.unmatchedFacts([...facts, { ...f, id: "P1", enteredBy: { name: "Maya Ellison", at: "", reason: "" } }]), []);
});
test("when many values stay unmatched, Intake reads once more, the better read is used and both answers are kept", async () => {
  const bad = { ...good, facts: good.facts.map((c: Claim) => ({ ...c, value: `${c.value}9`, norm: /^\d+$/.test(c.norm) ? `${c.norm}9` : c.norm, quote: "nothing like it" })) }, use = { model: "m", inputTokens: 10, outputTokens: 1, apiCalls: 1, toolCalls: 0 }, asked: string[] = [];
  const reader = (answers: any[]) => (async (call: any) => { asked.push(call.user); const data = answers.shift(); if (!data) throw new Error("busy"); return { data, ...use }; }) as any;
  const two = await intake.intakeAgent(docs, reader([bad, good]));
  assert.equal(two.stage.apiCalls, 2); assert.equal(two.raw!.length, 2); assert.deepEqual(sorted(two.facts.filter((f) => f.verified)), sorted(good.facts)); assert.match(asked[1], /does not hold/);
  const one = await intake.intakeAgent(docs, reader([bad])); assert.ok(one.facts.length > 10, "the first read stands when the second cannot be made"); assert.equal(one.stage.apiCalls, 1);
  const clean = await intake.intakeAgent(docs, reader([good])); assert.equal(clean.raw, undefined); assert.equal(clean.stage.apiCalls, 1);
});
test("every real read in the repository stands as it was, and nearly all of it is found again when every reference points to another document", async () => {
  const { matchFact } = await import("../src/lib/locate"), subs = await import("../src/lib/submissions"), { readLines, sha256 } = await import("../src/lib/documents");
  const texts = new Map<string, Buffer>(); // each document in the repository, under its fingerprint
  const keep = (files: { bytes: Buffer }[]) => files.forEach((f) => texts.set(sha256(f.bytes), f.bytes));
  for (const slug of fs.readdirSync("samples").filter((d) => fs.existsSync(`samples/${d}/email.json`))) { const m = subs.sampleMeta(slug); keep(subs.sampleFiles(slug, m.files)); keep([{ bytes: Buffer.from(`Subject: ${m.subject}\n${m.body}`) }]); if (m.reply) { keep(subs.sampleFiles(slug, m.reply.files, "reply")); keep([{ bytes: Buffer.from(m.reply.body) }]); } }
  let reads = 0, all = 0, lost: string[] = [];
  for (const file of fs.readdirSync("samples/saved-runs")) {
    const run = JSON.parse(fs.readFileSync(`samples/saved-runs/${file}`, "utf8")); if (!run.documents.every((d: Doc) => texts.has(d.sha256))) continue;
    const real: Doc[] = []; for (const d of run.documents) real.push({ ...d, lines: await readLines(/^Broker's /.test(d.filename) ? "a.txt" : d.filename, texts.get(d.sha256)!) });
    const facts = run.result.facts as RunResult["facts"]; reads++;
    for (const f of facts) {
      assert.equal(where(matchFact(real, strip(f), facts)), where(f), run.insured); all++;
      const moved = matchFact(real, { ...strip(f), doc: real[(real.findIndex((d) => d.ref === f.doc) + 1) % real.length].ref }, facts);
      if (moved.verified) assert.equal(moved.norm, f.norm); else lost.push(`${run.insured} ${where(f)} "${f.quote}"`);
    }
  }
  if (process.env.SHOW) console.log(reads, all, lost);
  assert.ok(reads >= 8, `${reads} reads were tested`); assert.ok(lost.length <= all * 0.1, `${lost.length} of ${all} were not found again:\n${lost.join("\n")}`);
});
test("a title an agent wrote in capitals reads as a sentence, and names keep theirs", async () => {
  const { sentence, evenTitles } = await import("../src/lib/words"), names = new Set(["Akron", "Kessler"]);
  assert.equal(sentence("Liability Loss Pattern", names), "Liability loss pattern"); assert.equal(sentence("Undisclosed Cancellation of Kessler’s GL Policy", names), "Undisclosed cancellation of Kessler’s GL policy");
  assert.equal(sentence("Sprinkler conflict at Dayton", names), "Sprinkler conflict at Dayton"); assert.equal(sentence("Akron Sprinklers", names), "Akron sprinklers"); assert.equal(sentence("Flood", names), "Flood");
  assert.equal(evenTitles({ ...saved, findings: [{ id: "X1", severity: "serious", title: "Prior Cancellation by Granite Mutual", detail: "A policy with Granite Mutual was cancelled.", sources: [] }] }).findings[0].title, "Prior cancellation by Granite Mutual");
});
