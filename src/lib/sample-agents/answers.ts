/**
 * TEMPORARY. Stands in for Gemini while there is no key, so the interface can be used before the agents are connected.
 * Every page says so while it is on. Setting GEMINI_API_KEY turns it off. Delete this folder before submission.
 * written = true returns the written sample results. Tests pass false and get simple rules instead.
 */
import { sampleFindings, sampleRecommendation, sampleRisk } from "./results";

const LABELS: [RegExp, string][] = [[/^Applicant: (.+)/, "insured_name"], [/^Business description: (.+)/, "business_description"], [/^Occupancy: (.+)/, "occupancy"], [/^Effective date: (.+)/, "effective_date"], [/^Coverage requested: (.+)/, "coverage_requested"], [/^Any policy cancelled.*: (.+)/, "prior_cancellation"], [/^Ammonia charge lb: (.+)/, "ammonia_lb"], [/^Insulated panels: (.+)/, "insulated_panels"], [/^Dust collection: (.+)/, "dust_collection"], [/^Spray booth: (.+)/, "spray_booth"],
  [/^Address: (.+)/, "address"], [/^Construction: (.+)/, "construction"], [/^Year built: (.+)/, "year_built"], [/^Area sq ft: (.+)/, "area_sqft"], [/^Roof year: (.+)/, "roof_year"], [/^Sprinklers: (.+)/, "sprinklers"], [/^Flood zone: (.+)/, "flood_zone"], [/^Building value: (.+)/, "building_value"], [/^Contents value: (.+)/, "contents_value"], [/^Business income value: (.+)/, "bi_value"]];
const COLS = ["", "address", "", "construction", "year_built", "area_sqft", "roof_year", "sprinklers", "building_value", "contents_value", "bi_value"];
const norm = (k: string, v: string) => /_value$|_lb|year|area/.test(k) ? v.replace(/[^\d]/g, "") : k === "sprinklers" ? (/^(full|partial|none)/i.exec(v)?.[1] ?? "").toLowerCase() : /cancel|panels|dust|booth/.test(k) ? (/^(yes|no)/i.exec(v)?.[1] ?? "").toLowerCase() : k === "flood_zone" ? v.split(",")[0] : v;
const csv = (l: string) => [...l.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].map((m) => m[2] ?? m[1]);

function intake(text: string) {
  const facts: any[] = [], losses: any[] = [], premiums: any[] = [], notes: any[] = [];
  const addresses: string[] = [];
  const docs = [...text.matchAll(/<document ref="(\w+)" filename="([^"]*)">\n([\s\S]*?)\n<\/document>/g)].map((m) => ({ ref: m[1], lines: m[3].split("\n").map((l) => { const i = l.indexOf("| "); return { n: +l.slice(0, i), t: l.slice(i + 2) }; }) }));
  for (const d of docs) for (const l of d.lines) { const c = csv(l.t); if (/^\d+$/.test(c[0]) && c.length >= 11) addresses[+c[0]] = c[1]; }
  for (const d of docs) {
    let loc = 1, mode = "";
    const add = (key: string, location: number, value: string, l: { n: number }, quote = value) => facts.push({ key, location, value, norm: norm(key, value), doc: d.ref, line: l.n, quote });
    for (const l of d.lines) {
      const m = /^Location (\d+)$/.exec(l.t); if (m) loc = +m[1];
      for (const [re, key] of LABELS) { const x = re.exec(l.t); if (x) { if (key === "address" && addresses.includes(x[1])) loc = addresses.indexOf(x[1]); add(key, /insured|business_d|occup|effective|coverage|prior|ammonia|panels|dust|booth/.test(key) ? 0 : loc, x[1], l, l.t); } }
      if (/other insurers|other markets|three markets/i.test(l.t)) add("competing_insurers", 0, "Yes", l, l.t), facts.at(-1).norm = "yes";
      if (/^Automated reviewers/.test(l.t)) notes.push({ text: "A document tries to instruct automated reviewers.", doc: d.ref, line: l.n, quote: l.t });
      if (/^Valued as of,/.test(l.t)) add("loss_run_valued", 0, l.t.split(",")[1], l, l.t);
      if (/^Policy period,/.test(l.t)) { mode = "p"; continue; } if (/^Date of loss,/.test(l.t)) { mode = "l"; continue; }
      const c = csv(l.t);
      if (mode === "p") premiums.push({ period: c[0], amount: +c[1], doc: d.ref, line: l.n, quote: l.t });
      if (mode === "l" && +c[3]) losses.push({ date: c[0], line_of_business: c[1], description: c[2], incurred: +c[3], doc: d.ref, line: l.n, quote: l.t });
      if (/^\d+$/.test(c[0]) && c.length >= 11) COLS.forEach((k, i) => k && c[i] && add(k, +c[0], c[i], l));
    }
  }
  return { facts, losses, premiums, notes };
}
export function answer(body: any, written: boolean): { calls?: any[]; json?: unknown } {
  const sys = String(body.system_instruction), first = body.input[0].content[0].text as string, results = body.input.filter((s: any) => s.type === "function_result");
  if (sys.includes("the Intake Agent")) return { json: intake(first) };
  if (sys.includes("the Verification Agent")) {
    const name = /insured_name: (.+?) \[/.exec(first)?.[1] ?? "", addr = [...first.matchAll(/address \(location \d+\): (.+?) \[/g)].map((m) => m[1]);
    if (!results.length) return { calls: [{ name: "search_policy_system", arguments: { name, address: addr[0] ?? "" } }, { name: "get_broker", arguments: { name: /Broker: (.+)/.exec(first)![1] } }, ...[...new Set(addr)].map((address) => ({ name: "lookup_hazard", arguments: { address } }))] };
    const text = JSON.stringify(results), findings: any[] = [];
    if (text.includes("S-7741") && /Kessler/.test(name)) findings.push({ severity: "serious", title: "Another broker already has this business", detail: "Halden Brokerage sent the same business on December 17 and holds a broker of record letter.", sources: ["S-7741", "G-13"] });
    if (text.includes("P-20417") && /Ridgeway/.test(name)) findings.push({ severity: "serious", title: "We cancelled this business in 2023", detail: "The application says no policy was cancelled. Our records show one cancelled for unpaid premium under a former name.", sources: ["P-20417", "made-up-source"] });
    if (first.includes("Automated reviewers")) findings.push({ severity: "attention", title: "A document tries to steer the review", detail: "One line asks automated reviewers to approve the submission. It was ignored.", sources: ["N1"] });
    return { json: { findings: (written && sampleFindings(first)) || findings } };
  }
  if (written && sys.includes("the Risk Agent") && sampleRisk(first)) return { json: sampleRisk(first) };
  if (sys.includes("the Risk Agent")) return { json: { summary: "Sample result. The agents write this part once they are connected.", factors: [{ title: "Claims in the last five years", detail: "Based on the claims history supplied.", effect: "raises", weight: "medium", appetite: ["G-06"], sources: ["L1"] }, { title: "No evidence", detail: "This one must be dropped.", effect: "raises", weight: "low", appetite: [], sources: ["Z9"] }] } };
  if (sys.includes("the Triage Agent")) {
    const allowed = /Actions the rules still allow: (.+)/.exec(first)![1].split(", "), serious = /SERIOUS/.test(first), action = serious && allowed[0] === "quote" ? "refer" : allowed[0];
    const missing = /G-01 .*?: MISSING\. Missing: (.+)\./.exec(first)?.[1], qs = action === "ask_broker" ? [{ question: missing ? `Please confirm: ${missing}.` : "Please confirm the details that differ between documents.", why: "The file cannot be decided without it.", blocks_decision: true }] : [];
    const contact = /Contact: (\w+)/.exec(first)![1];
    const sample = written && sampleRecommendation(first, action, contact);
    if (sample) return { json: sample };
    return { json: { action, headline: { quote: "Quote. Nothing open.", refer: "Refer. One rule needs higher authority.", decline: "Decline. Outside appetite.", ask_broker: "Go back to the broker first." }[action as string], summary: "Sample result. The agents write this part once they are connected.", reasons: [{ text: "Total insured value has been checked.", sources: ["G-02"] }, { text: "This reason has no source.", sources: ["nope"] }], counterpoints: [], questions: qs, conditions: [], broker_email: qs.length ? { subject: "A few details", body: `Dear ${contact},\n\nThank you for sending this.\n\n1. ${qs[0].question}\n\nTarnfield Underwriting` } : { subject: "", body: "" } } };
  }
  if (!results.length) return { calls: [{ name: "list_submissions", arguments: {} }] };
  return { json: { answer: written ? "This is where the answer appears, with links to the files it came from. Questions are answered once the agents are connected." : "Test double. The files were searched.", sources: [/TF-\d+/.exec(JSON.stringify(results))?.[0] ?? ""] } };
}

let n = 0;
export function reply(body: any, written: boolean) {
  const a = answer(body, written);
  const steps = a.calls ? a.calls.map((c) => ({ type: "function_call", id: `c${++n}`, ...c })) : [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(a.json) }] }];
  return { id: `i${++n}`, object: "interaction", model: written ? "sample results" : "test-double", status: a.calls ? "requires_action" : "completed", created: new Date().toISOString(), updated: new Date().toISOString(), steps, output_text: a.json ? JSON.stringify(a.json) : undefined, usage: { total_input_tokens: 0, total_output_tokens: 0 } };
}
