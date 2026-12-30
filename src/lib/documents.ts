/** Turns an uploaded file into numbered lines, so that every fact can point at the line it came from. */
import { createHash } from "node:crypto";
import type { Cite, Doc, DocLine, Fact, FactKey } from "./domain";
import { FACTS } from "./domain";
import { cap } from "./format";

export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
export const MAX_FILE_BYTES = 4_000_000;
export const ACCEPTED = [".pdf", ".xlsx", ".csv", ".txt", ".eml"];

export async function readLines(filename: string, bytes: Buffer): Promise<DocLine[]> {
  const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  let text: string;
  if (ext === ".pdf") {
    const { extractText } = await import("unpdf");
    text = (await extractText(new Uint8Array(bytes))).text.join("\n");
  } else if (ext === ".xlsx") {
    const { default: readXlsx } = await import("read-excel-file/node");
    const sheets = (await readXlsx(bytes)) as { sheet: string; data: unknown[][] }[];
    const cell = (c: unknown) => (c == null ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""').replace(/\n/g, " ")}"` : String(c));
    text = sheets.map((s) => [`Sheet: ${s.sheet}`, ...s.data.map((r) => r.map(cell).join(","))].join("\n")).join("\n");
  } else if (ACCEPTED.includes(ext)) text = bytes.toString("utf8");
  else throw new Error(`${filename}: this file type is not supported. Use ${ACCEPTED.join(", ")}.`);
  const lines = text.replace(/\u0000/g, "").split(/\r?\n/).map((t) => t.trimEnd()).filter((t) => t.trim()).map((t, i) => ({ n: i + 1, text: t }));
  if (!lines.length) throw new Error(`${filename}: no readable text was found. If it is a scan, ask the broker for a text copy.`);
  return lines;
}

const squash = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();

/** Finds the quoted words in the document. Returns the line they start on, or 0 if they are not there. */
export function findQuote(doc: Doc | undefined, cite: Cite): number {
  const q = squash(cite.quote);
  if (!doc || q.length < 1) return 0;
  const near = [...doc.lines].sort((a, b) => Math.abs(a.n - cite.line) - Math.abs(b.n - cite.line));
  for (const l of near) if (squash(l.text).includes(q)) return l.n;
  for (const l of near) { // a quote that wraps over up to three lines
    const span = doc.lines.slice(l.n - 1, l.n + 2).map((x) => squash(x.text)).join(" ");
    const i = span.indexOf(q);
    if (i >= 0 && i < squash(l.text).length) return l.n;
  }
  return 0;
}

/** Checks a normalised value is well formed for its type. Returns "" when it is not. */
export function cleanNorm(key: FactKey, norm: string): string {
  const v = norm.trim();
  switch (FACTS[key].type) {
    case "number": case "money": { const n = v.replace(/[$,\s]/g, ""); return /^\d+(\.\d+)?$/.test(n) ? String(Number(n)) : ""; }
    case "date": return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "";
    case "yesno": return /^(yes|no)$/i.test(v) ? v.toLowerCase() : "";
    case "sprinkler": return /^(full|partial|none)$/i.test(v) ? v.toLowerCase() : "";
    case "zone": return v.toUpperCase().match(/^[A-Z]{1,2}\d{0,2}$/)?.[0] ?? "";
    default: return v;
  }
}
/** What the quoted words themselves say about sprinklers. Undefined when they do not say, or say two things. */
export function sprinklerIn(text: string): "full" | "partial" | "none" | undefined {
  const t = text.toLowerCase(), said = new Set<"full" | "partial" | "none">();
  if (/\bpart(ial(ly)?|ly)?\b/.test(t)) said.add("partial");
  if (/\b(unsprinklered|not sprinklered|no (automatic )?(fire )?sprinklers?|none|without sprinklers?|no)\b/.test(t)) said.add("none");
  if (/\b(fully?|100%|throughout)\b/.test(t) && !/\bnot (yet )?(fully?|100%|throughout)/.test(t)) said.add("full");
  return said.size === 1 ? [...said][0] : undefined;
}
const AREA = /\b(area|store|room|section|wing|hall|annex|mezzanine|rear|racks?|storage|basement|attic|floor|part|half)\b/, BARE = /\b(no (automatic |fire )?sprinklers?|without (them|sprinklers?)|lack(s|ing)? (them|sprinklers?)|do(es)? not have (them|any|sprinklers?)|not (yet )?(been )?(covered|protected|sprinklered|fitted))\b/;
/** What a whole line says about sprinklers. A building where one area has none is partly protected, though the line may never use that word. */
export function levelIn(text: string): "full" | "partial" | "none" | undefined {
  const t = text.toLowerCase(), bare = BARE.test(t), said = sprinklerIn(text) ?? (!bare && !/\bpart/.test(t) && /\b(fully|100%) (sprinklered|protected)/.test(t) ? "full" : undefined);
  if ((bare && AREA.test(t)) || /\bnot (yet )?(fully|100%)/.test(t)) return "partial";
  // What is only planned is not there yet.
  return said === "full" && /\b(will|due|planned|once|to be|until|if)\b/.test(t) ? undefined : said ?? (bare ? "none" : undefined);
}
const digits = (s: string) => s.replace(/[^\d]/g, "");
/** The agent's quote must really be in the document, and for numbers the quote must contain the number. */
export function verifyFact(docs: Doc[], f: Omit<Fact, "id" | "verified">): Omit<Fact, "id"> {
  const line = findQuote(docs.find((d) => d.ref === f.doc), f);
  const norm = cleanNorm(f.key, f.norm);
  const type = FACTS[f.key].type;
  let problem: string | undefined;
  if (!line) problem = "The quoted words were not found in the document.";
  else if (type !== "text" && !norm) problem = "The value could not be read in the expected format.";
  else if ((type === "number" || type === "money") && !digits(f.quote).includes(digits(norm))) problem = "The number is not in the quoted words.";
  // The form a value is given in is a claim too. "Full" in the document can never be stored as partial.
  const level = type === "sprinkler" ? sprinklerIn(f.quote) : undefined;
  // "No sprinklers in the paper store" can mean partial for the building, so a longer sentence with "no" in it is left to the reader.
  const says = type === "sprinkler" ? (level === "none" && f.quote.trim().split(/\s+/).length > 3 ? undefined : level) : type === "yesno" ? /^(yes|no)\.?$/i.exec(f.quote.trim())?.[1].toLowerCase() : type === "zone" ? /^(?:zone\s+)?([A-Z]{1,2}\d{0,2})$/i.exec(f.quote.trim())?.[1].toUpperCase() : type === "date" ? /^\d{4}-\d{2}-\d{2}$/.exec(f.quote.trim())?.[0] : undefined;
  if (!problem && says && says !== norm) problem = "The value does not match the quoted words.";
  return { ...f, ...(type === "sprinkler" && /^(full|partial|none)$/i.test(f.value.trim()) ? { value: cap(f.value.trim().toLowerCase()) } : {}), norm, line: line || f.line, verified: !problem, problem };
}
/** The amount of a claim or a premium. An agent often quotes the words beside it, so the whole line it quoted from is read for the amount. */
export function verifyAmount(docs: Doc[], c: Cite, amount: number) {
  const doc = docs.find((d) => d.ref === c.doc), line = findQuote(doc, c), want = String(Math.round(amount));
  const said = `${c.quote} ${doc?.lines.find((l) => l.n === line)?.text ?? ""}`.replace(/(\d),(?=\d{3}(?!\d))/g, "$1").match(/\d+(\.\d+)?/g) ?? [];
  return { line: line || c.line, verified: !!line && said.some((x) => String(Math.round(Number(x))) === want) };
}
export const renderDocs = (docs: Doc[]) => docs.map((d) => `<document ref="${d.ref}" filename="${d.filename.replace(/[<>"&]/g, "")}">\n${d.lines.map((l) => `${l.n}| ${l.text.replace(/<\/?document/gi, "[document")}`).join("\n")}\n</document>`).join("\n\n");
