/** A value has to stand under its own heading. The right number from the wrong column is not a source, and an empty cell stays empty. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, test } from "node:test";
import type { Doc, FactKey, RunResult } from "../src/lib/domain";
import { cells, sheetTables } from "../src/lib/schedule";

const COLS: [string, FactKey][] = [["Construction", "construction"], ["Year built", "year_built"], ["Area sq ft", "area_sqft"], ["Roof year", "roof_year"], ["Sprinklers", "sprinklers"], ["Building value", "building_value"], ["Contents value", "contents_value"], ["Business income value", "bi_value"]];
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)])).sort();
let read: typeof import("../src/lib/documents").readLines, intake: typeof import("../src/lib/agents/intake"), locate: typeof import("../src/lib/locate"), guide: typeof import("../src/lib/guidelines"), keep: typeof import("../src/lib/agents/keep"), verify: typeof import("../src/lib/agents/verification");
before(async () => { process.env.GEMINI_API_KEY = "test"; read = (await import("../src/lib/documents")).readLines; intake = await import("../src/lib/agents/intake"); locate = await import("../src/lib/locate"); guide = await import("../src/lib/guidelines"); keep = await import("../src/lib/agents/keep"); verify = await import("../src/lib/agents/verification"); });
const doc = async (ref: string, file: string): Promise<Doc> => ({ ref, filename: path.basename(file), sha256: "", lines: await read(path.basename(file), fs.readFileSync(file)) });
const norm = (k: FactKey, v: string) => (k === "sprinklers" ? v.toLowerCase() : v), empty = { losses: [], premiums: [], notes: [] };
const claim = (key: FactKey, location: number, line: number, value: string, quote = value, ref = "D1") => ({ key, location, doc: ref, line, value, norm: norm(key, value), quote });

test("in every sample, a value swapped with another column is never sourced", async () => {
  let schedules = 0, swaps = 0;
  for (const file of files("samples").filter((f) => /\.(csv|xlsx)$/.test(f))) {
    const d = await doc("D1", file), t = sheetTables(d.lines).find((x) => x.heading?.includes("Year built")); if (!t) continue;
    schedules++;
    const at = (h: string) => t.heading!.indexOf(h), address = t.rows.map((r) => claim("address", Number(r.cells[0]), r.n, r.cells[at("Address")]));
    for (const row of t.rows) for (const [mine, key] of COLS) {
      const own = row.cells[at(mine)], where = `${file}, row ${row.cells[0]}, ${key}`;
      if (own) assert.ok(intake.checkIntake({ ...empty, facts: [...address, claim(key, Number(row.cells[0]), row.n, own)] }, [d]).facts.some((f) => f.key === key && f.verified && f.quote === own), `${where} is read from its own column`);
      for (const [theirs, k] of COLS) {
        const value = row.cells[at(theirs)]; if (k === key || !value || value === own) continue;
        for (const quote of [value, d.lines.find((l) => l.n === row.n)!.text]) {
          swaps++;
          const got = intake.checkIntake({ ...empty, facts: [...address, claim(key, Number(row.cells[0]), row.n, value, quote)] }, [d]).facts.filter((f) => f.key === key);
          assert.ok(!got.some((f) => f.verified), `${where} took ${value} from ${theirs}`);
          // Nothing was read from an empty cell, so the broker is asked. A cell that says something else goes to a person.
          assert.equal(got.length, own ? 1 : 0, where);
          assert.deepEqual(verify.addOther([], [{ ...claim(key, Number(row.cells[0]), row.n, value, quote) }], [d]), [], where);
        }
      }
    }
  }
  assert.equal(schedules, files("samples").filter((f) => /statement_of_values|locations_and_values|schedule_of_values/.test(f)).length); assert.ok(schedules >= 8 && swaps > 1000, `${schedules} schedules, ${swaps} swaps`);
});

test("Akron’s empty year stays empty, before and after the reply that gives it", async () => {
  const d = await doc("D1", "samples/delmar-print-works/locations_and_values.csv"), reply: Doc = { ref: "D2", filename: "Reply", sha256: "", lines: [{ n: 1, text: "The Akron building at 88 Cuyahoga Street was built in 1999." }] };
  const row = d.lines.find((l) => /Cuyahoga/.test(l.text))!, places = sheetTables(d.lines)[0].rows.map((r) => claim("address", Number(r.cells[0]), r.n, r.cells[1])), roof = claim("roof_year", 3, row.n, "2011"), wrong = claim("year_built", 3, row.n, "2011");
  const first = intake.checkIntake({ ...empty, facts: [...places, roof, wrong] }, [d]).facts;
  assert.ok(guide.missingFacts(first).some((m) => m.key === "year_built" && m.location === 3)); assert.deepEqual(guide.unmatchedFacts(first), []); assert.equal(first.find((f) => f.key === "roof_year")!.verified, true);
  const then = intake.checkIntake({ ...empty, facts: [...places, roof, wrong, claim("year_built", 3, 1, "1999", reply.lines[0].text, "D2")] }, [d, reply]).facts;
  assert.deepEqual(then.filter((f) => f.key === "year_built").map((f) => [f.norm, f.verified]), [["1999", true]]); assert.deepEqual(guide.conflictsIn(then), []);
  // An older read that took the wrong column does not come back either.
  assert.ok(!keep.keepEarlier(then, [...then, { id: "F99", ...wrong, verified: true }], [d, reply]).some((f) => f.key === "year_built" && f.norm === "2011"));
});

test("a form is held to its labels in the same way", () => {
  const d: Doc = { ref: "D1", filename: "application.pdf", sha256: "", lines: ["Year built: 1997", "Roof year: 2015", "Year built: 1988, roof replaced 2017"].map((text, i) => ({ n: i + 1, text })) };
  assert.equal(locate.checkFact([d], claim("year_built", 1, 2, "2015")).verified, false); assert.equal(locate.checkFact([d], claim("roof_year", 1, 1, "1997")).verified, false);
  assert.equal(locate.checkFact([d], claim("year_built", 1, 1, "1997")).verified, true); assert.equal(locate.checkFact([d], claim("roof_year", 1, 3, "2017")).verified, true);
});

test("no saved read holds a value from the wrong column", async () => {
  const all = await Promise.all(files("samples").filter((f) => !/saved-runs/.test(f) && /\.(csv|xlsx|pdf)$/.test(f)).map(async (f) => ({ f, d: await doc("", f) })));
  const { createHash } = await import("node:crypto"), bySha = new Map(all.map((x) => [createHash("sha256").update(fs.readFileSync(x.f)).digest("hex"), x.d]));
  let seen = 0;
  for (const file of files("samples/saved-runs")) {
    const run = JSON.parse(fs.readFileSync(file, "utf8")) as { insured: string; documents: { ref: string; sha256: string }[]; result: RunResult }, docs = run.documents.flatMap((x) => (bySha.has(x.sha256) ? [{ ...bySha.get(x.sha256)!, ref: x.ref }] : []));
    for (const f of run.result.facts.filter((x) => x.verified && docs.some((d) => d.ref === x.doc))) { seen++; const c = locate.checkFact(docs, f); assert.ok(c.verified, `${run.insured}: ${f.key} ${f.location} ${f.value} ${c.problem}`); }
  }
  assert.ok(seen > 200, String(seen)); void cells;
});

test("the cancellation check says what our own records show", () => {
  const facts = (street: string) => [{ id: "F1", key: "prior_cancellation", location: 0, value: "No", norm: "no", doc: "D1", line: 1, quote: "No", verified: true }, { id: "F2", key: "address", location: 1, value: `${street}, Reading, PA 19605`, norm: street, doc: "D1", line: 2, quote: street, verified: true }] as RunResult["facts"];
  const ours = { ref: "P-20417", kind: "policy" as const, title: "Ridgeway Food Processing LLC, Property", body: "840 Orchard Park Drive, Reading, PA 19605. 2022-06-01 to 2023-03-14. Cancelled by Tarnfield for non-payment of premium. Two instalments missed." }, near = { ref: "P-1", kind: "policy" as const, title: "Someone Else, Property", body: "1 Other Road. In force." };
  const g10 = (street: string, x: object) => guide.applyGuidelines({ facts: facts(street), losses: [], premiums: [], today: new Date("2026-12-30"), ...x }).find((c) => c.id === "G-10")!, done = { stages: [{ name: "verification" }] };
  assert.equal(g10("1 Main Street", {}).detail, "The application declares none.");
  assert.deepEqual([g10("1 Main Street", { ...done, records: [near, ours] })].map((c) => [c.result, c.detail])[0], ["pass", "The application declares none, and our records show no cancelled policy for this business or at its addresses."]);
  const hit = g10("840 Orchard Park Drive", { ...done, records: [near, ours] }); assert.equal(hit.result, "refer"); assert.ok(hit.sources.includes("P-20417"));
  assert.equal(hit.detail, "The application declares none, but our records show policy P-20417, for Ridgeway Food Processing LLC, cancelled by Tarnfield for non-payment of premium.");
});
