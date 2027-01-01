/** One submission, followed through the agents: what each step was given, what it found, where that came from, and what it handed on. */
import { AGENT, CHECK } from "./copy";
import { FACTS, type AgentName, type Entered, type RecordHit, type RunResult } from "./domain";
import { DONE, cap, count, dollars, suggests, tabName } from "./format";
import { conflictsIn, guidelineHit, plainValue } from "./guidelines";
import { longDate, placeName } from "./schedule";
import { isLive, type DocRow, type ListRow } from "./submissions";
import { guideRows, type Row } from "./view";
import { docWords } from "./words";

export type Source = { label: string; href: string; lines: { n: number; text: string; hit: boolean }[]; body?: string };
export type Item = { text: string; note?: string; tag?: [tone: "r" | "a" | "g" | "n", word: string]; sources: Source[] };
export type StepState = "done" | "now" | "failed" | "wait";
export type Step = { key: string; name: string; does: string; kind: "mail" | "agent" | "code" | "person"; state: StepState; line: string; /** The one figure the step is known by. */ fig: string; took: string; facts: [string, string][]; found: [title: string, items: Item[]][]; people: string[]; hands: string; error?: string };

const ORDER: AgentName[] = ["intake", "verification", "risk", "triage"];
const REC: Record<RecordHit["kind"], string> = { policy: "Our policy record", submission: "Our submission record", broker: "Our broker record", hazard: "Hazard service", guideline: "Appetite guide" };
const RANK = { serious: 0, attention: 1, info: 2 };

/** The one thing worth seeing first: two documents that disagree, side by side, or the first point a person should look at. */
export function catchOf(s: ListRow, row: Row, docs: DocRow[], steps: Step[]): { title: string; note?: string; sides: { value: string; line: string; label: string; href: string }[] } | null {
  const facts = s.result?.facts ?? [], c = s.run_status === "done" ? conflictsIn(facts)[0] : undefined;
  if (c) return { title: `The documents disagree about ${FACTS[c.key].label.toLowerCase()}${c.location ? ` at ${placeName(facts, c.location)}` : ""}`, sides: c.facts.slice(0, 2).map((f) => { const d = docs.find((x) => x.ref === f.doc); return { value: cap(plainValue(f)), line: "", label: f.enteredBy ? `Entered by ${f.enteredBy.name}` : `${tabName(d?.filename ?? f.doc, row.first)}, line ${f.line}`, href: `/submissions/${s.id}?src=${encodeURIComponent(f.id)}` }; }) };
  const x = steps.find((y) => y.key === "verification")?.found.find(([t]) => t === "What it raised")?.[1].find((y) => y.tag?.[0] !== "n");
  return x ? { title: x.text, note: x.note, sides: x.sources.slice(0, 2).map((y) => ({ value: "", line: y.lines.find((l) => l.hit)?.text ?? y.body ?? "", label: y.label, href: y.href })) } : null;
}

export function pathOf(s: ListRow, row: Row, docs: DocRow[], note: string | null, noKey: boolean): Step[] {
  const r: RunResult | null = s.result, real = isLive(r), files = docs.filter((d) => d.ref !== "D0"), lines = docs.reduce((n, d) => n + d.lines.length, 0), href = `/submissions/${s.id}`;
  const docName = (ref: string) => tabName(docs.find((d) => d.ref === ref)?.filename ?? ref, row.first);

  /** Follows a point down to the document line or record beneath it. */
  const source = (x: string, depth = 0): Source[] => {
    const inner = depth < 3 ? (r?.findings.find((f) => f.id === x) ?? r?.risk.factors.find((f) => f.id === x))?.sources : undefined;
    if (inner) return inner.flatMap((y) => source(y, depth + 1));
    const rec = r?.records.find((y) => y.ref === x) ?? guidelineHit(x);
    if (rec) return [{ label: rec.kind === "guideline" ? rec.title : REC[rec.kind], href: `${href}?src=${encodeURIComponent(x)}`, lines: [], body: rec.kind === "guideline" ? rec.body : `${rec.title}. ${rec.body}` }];
    const f = [...(r?.facts ?? []).filter((y) => !y.enteredBy), ...(r?.losses ?? []), ...(r?.premiums ?? []), ...(r?.notes ?? [])].find((y) => y.id === x), d = f && docs.find((y) => y.ref === f.doc);
    if (!f || !d || !f.line) return [];
    return [{ label: `${docName(d.ref)}, line ${f.line}`, href: `${href}?src=${encodeURIComponent(x)}`, lines: d.lines.filter((l) => Math.abs(l.n - f.line) <= 1).map((l) => ({ n: l.n, text: l.text, hit: l.n === f.line })) }];
  };
  const sources = (ids: string[]) => { const seen = new Set<string>(); return ids.flatMap((x) => source(x)).filter((x) => !seen.has(x.label) && seen.add(x.label)).slice(0, 5); };
  const where = (l: number) => (l && r ? `, ${placeName(r.facts, l)}` : "");
  const places = (t: string) => (r ? t.replace(/\blocation (\d+)\b/gi, (_, n) => placeName(r.facts, Number(n))) : t);

  /* How far the read got */
  const at = s.run_status === "done" ? 4 : s.run_status ? Math.max(0, ORDER.indexOf(s.run_stage as AgentName)) : 0;
  const state = (n: AgentName): StepState => { const i = ORDER.indexOf(n); return s.run_status && i < at ? "done" : i > at ? "wait" : s.run_status === "running" ? "now" : s.run_status === "failed" ? "failed" : "wait"; };
  const stage = (n: AgentName) => r?.stages.findLast((x) => x.name === n), secs = (ms: number) => `${Math.max(1, Math.round(ms / 1000))} s`;
  const step = (n: AgentName, x: Pick<Step, "line" | "fig" | "found" | "hands"> & Partial<Step>): Step => {
    const st = state(n), info = stage(n), done = st === "done";
    const facts: Step["facts"] = done && info ? [...(x.facts ?? []), ...(real ? ([["Took", secs(info.ms)], ["Model", info.model], ["Requests", `${info.apiCalls}${info.toolCalls ? `, ${count(info.toolCalls, "look-up")}` : ""}`]] as Step["facts"]) : ([["Model", "None. This is a written sample"]] as Step["facts"]))] : [];
    return { key: n, name: AGENT[n].name, does: AGENT[n].does, kind: "agent", state: st, took: done && info && real ? secs(info.ms) : "", people: done ? (x.people ?? []) : [], facts, found: done ? x.found : [], hands: done ? x.hands : "", fig: done ? x.fig : "",
      line: done ? x.line : st === "now" ? (note ?? "Working on it now") : st === "failed" ? "Stopped here" : noKey && n === "intake" ? "Waiting for a Gemini key" : "Waiting its turn", ...(st === "failed" ? { error: s.run_error ?? "The read did not finish." } : {}) };
  };

  /* What people changed. Their entries sit beside what the documents say. */
  const changed = [...(r?.facts ?? []).map((f) => ({ by: f.enteredBy, label: FACTS[f.key].label + where(f.location), now: plainValue(f) })), ...(r?.losses ?? []).map((f) => ({ by: f.enteredBy, label: `Claim, ${longDate(f.date)}`, now: dollars(f.incurred) })), ...(r?.premiums ?? []).map((f) => ({ by: f.enteredBy, label: `Premium, ${f.period}`, now: dollars(f.amount) }))]
    .filter((x): x is { by: Entered; label: string; now: string } => !!x.by).map((x) => { const was = x.by.previous; if (x.by.confirmed) return `${x.by.name} confirmed ${x.label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}: ${x.now}. “${x.by.reason}”`; return `${x.by.name} ${was ? "changed" : "added"} ${x.label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}: ${was ? `${/^\d+$/.test(was) && x.now.startsWith("$") ? dollars(Number(was)) : was}, now ` : ""}${x.now}. “${x.by.reason}”`; });

  const values = (r?.facts ?? []).filter((f) => !f.enteredBy), loose = values.filter((f) => !f.verified), guide = r ? guideRows(r, (ref) => docWords(docs, ref, row.first)) : [], flagged = guide.filter((g) => g.result !== "pass"), rec = r?.recommendation, d = s.last_decision, final = row.decided;
  const shown = (f: (typeof values)[number]) => { const t = FACTS[f.key].type; return t === "money" && Number(f.norm) ? dollars(Number(f.norm)) : t === "date" && f.norm ? longDate(f.norm) : f.value; };
  const fact = (f: (typeof values)[number]): Item => ({ text: `${FACTS[f.key].label}${where(f.location)}: ${shown(f)}`, ...(f.verified ? {} : { tag: ["a", "Not matched"] as Item["tag"], note: "The words it quoted are not in the document. Check it yourself." }), sources: source(f.id) });
  const points = [...(r?.findings ?? [])].sort((a, b) => RANK[a.severity] - RANK[b.severity]), looked = new Set(r?.records.map((x) => x.ref));
  const reason = (x: { text: string; sources: string[]; unsupported?: boolean }): Item => ({ text: places(x.text), sources: sources(x.sources), ...(x.unsupported ? { tag: ["a", "No source"] as Item["tag"], note: "The agent gave no source for this. Check it yourself." } : {}) });
  const ups = (r?.risk.factors ?? []).filter((f) => f.effect === "raises").length, downs = (r?.risk.factors.length ?? 0) - ups;
  const only = (list: [string, Item[]][]) => list.filter((x) => x[1].length);
  const read = state("intake") === "done" && guide.length > 0;

  return [
    { key: "email", fig: String(files.length), name: "The broker’s email", does: `${row.contact}, ${row.broker}`, kind: "mail", state: "done", took: "", line: files.length ? `${count(files.length, "document")} attached` : "No documents attached", people: [], hands: `The email and ${count(files.length, "document")}, ${lines.toLocaleString("en-US")} lines in all.`, facts: [["From", row.contact], ["Arrived", longDate(new Date(s.received_at).toISOString().slice(0, 10))]],
      found: only([["What arrived", docs.map((x) => ({ text: docName(x.ref), note: x.lines.length ? count(x.lines.length, "line") : "No text could be read in this file", sources: [], ...(x.lines.length ? {} : { tag: ["a", "Can’t be read"] as Item["tag"] }) }))]]) },
    step("intake", { fig: String(values.length), line: `${count(values.length, "value")} found${loose.length ? `, ${loose.length} not matched to a line` : ", each matched to its line"}`, facts: [["Read", `The email and ${count(files.length, "document")}`]], people: changed,
      found: only([["Check these", loose.map(fact)], ["What it found", values.filter((f) => f.verified).map(fact)], ["Claims", (r?.losses ?? []).map((l) => ({ text: `${longDate(l.date)}: ${l.description}, ${dollars(l.incurred)}`, sources: source(l.id) }))]]), hands: `${count(values.length, "value")}${r?.losses.length ? ` and ${count(r.losses.length, "claim")}` : ""}, each with the line it came from.` }),
    { key: "guide", fig: read ? String(flagged.length || guide.length) : "", name: "Appetite guide", does: "Applied by code, not by an agent", kind: "code", state: read ? "done" : "wait", took: "", line: !read ? "Waiting its turn" : flagged.length ? `${flagged.length} of ${count(guide.length, "rule")} ${flagged.length === 1 ? "needs" : "need"} a look` : `All ${guide.length} rules pass`, people: [], facts: read ? [["Rules applied", String(guide.length)], ["Version", r!.guidelineVersion]] : [],
      found: read ? only([["Needs a look", flagged.map((g) => ({ text: g.title, note: g.text, tag: [CHECK[g.result].tone, CHECK[g.result].word], sources: sources(g.sources) }) as Item)], ["Passed", guide.filter((g) => g.result === "pass").map((g) => ({ text: g.title, note: g.text, sources: sources(g.sources) }))]]) : [], hands: read ? "A result for every rule. Agents can’t change these." : "" },
    step("verification", { fig: String(points.length), line: points.length ? `${count(points.length, "point")} raised from ${count(looked.size, "record")}` : `${count(looked.size, "record")} looked up, nothing of concern`, facts: [["Looked up", count(looked.size, "record")]],
      found: only([["What it raised", points.map((f) => ({ text: f.title, note: places(f.detail), tag: f.severity === "serious" ? ["r", "Serious"] : f.severity === "attention" ? ["a", "Look at this"] : ["n", "For information"], sources: sources(f.sources) }) as Item)], ["Records it looked up", (r?.records ?? []).map((x) => ({ text: x.title, note: REC[x.kind], sources: source(x.ref) }))]]), hands: points.length ? `${count(points.length, "point")}, each with its source.` : "Nothing of concern." }),
    step("risk", { fig: String(ups + downs), line: r ? `${ups} ${ups === 1 ? "raises" : "raise"} the risk, ${downs} ${downs === 1 ? "lowers" : "lower"} it` : "", facts: [["Weighed", count(r?.risk.factors.length ?? 0, "factor")]],
      found: only([["In short", r?.risk.summary ? [{ text: places(r.risk.summary), sources: [] }] : []], ...(["raises", "lowers"] as const).map((e): [string, Item[]] => [e === "raises" ? "Raises the risk" : "Lowers the risk", (r?.risk.factors ?? []).filter((f) => f.effect === e).map((f) => ({ text: f.title, note: places(f.detail), sources: sources(f.sources) }))])]), hands: `${count(r?.risk.factors.length ?? 0, "factor")} to weigh.` }),
    step("triage", { fig: rec ? cap(suggests(rec.action, row.first)) : "", line: rec ? `Suggests: ${suggests(rec.action, row.first)}` : "", facts: rec ? [["Suggested", cap(suggests(rec.action, row.first))]] : [], people: d && s.last_decision!.differs ? [`${d.by} went against it: ${DONE[d.decision].toLowerCase()}. “${d.reason}”`] : [],
      found: rec ? only([["What it suggests", [{ text: places(rec.headline), note: rec.adjusted ? `The agent first said ${suggests(rec.adjusted.from, row.first)}. ${rec.adjusted.why}` : undefined, tag: rec.adjusted ? ["a", "Corrected by the guide"] : undefined, sources: [] }]], ["Why", rec.reasons.map(reason)], ["What speaks against it", rec.counterpoints.map(reason)], ["To ask the broker", rec.questions.map((x) => ({ text: x.question, note: x.why, sources: [] }))], ["Conditions it suggests", rec.conditions.map((x) => ({ text: x, sources: [] }))]]) : [],
      hands: rec ? `A suggestion${rec.broker_email.body ? " and a draft email" : ""}. Nothing is sent or decided.` : "" }),
    { key: "person", fig: final ? DONE[final.act] : "", name: "A person decides", does: "Quote, decline or refer", kind: "person", state: final ? "done" : "wait", took: "", people: [], hands: "", facts: final ? [["Decided by", final.by], ["Agents suggested", cap(suggests(final.suggested, row.first))]] : row.holderName ? [["With", row.holderName], ...(row.holder !== "broker" ? ([["Waiting", row.waited]] as [string, string][]) : [])] : [],
      line: final ? `${DONE[final.act]} by ${final.by}${final.differs ? ", against the agents" : ""}` : s.run_status !== "done" ? "Waiting for the agents" : `Not decided. With ${row.holderName}`,
      found: final ? [["The decision", [{ text: `${DONE[final.act]} ${final.on}`, note: `“${final.reason}”`, tag: final.differs ? ["a", "Against the agents"] : ["g", "As suggested"], sources: [] }]]] : d ? [["So far", [{ text: `${DONE[d.decision]} by ${d.by}`, note: `“${d.reason}”`, sources: [] }]]] : [] },
  ];
}
