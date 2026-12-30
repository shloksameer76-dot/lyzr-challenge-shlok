import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { GUIDELINES, GUIDELINE_VERSION } from "@/lib/guidelines";

export const metadata = { title: "Appetite guide" };
export default async function Guide() {
  await requireUser();
  const { subs, open } = await getDesk();
  /** A rule applies when its check did not pass, or when a point the agents raised or a risk they named rests on it. */
  const hit = (id: string) => open.filter((r) => { const x = subs.find((s) => s.id === r.id)?.result; return x?.checks.some((c) => c.id === id && c.result !== "pass") || x?.findings.some((f) => f.severity !== "info" && f.sources.includes(id)) || x?.recommendation?.reasons.some((y) => y.sources.includes(id) && !x.checks.some((c) => c.id === id)); });
  return <main className="pg" id="main"><div className="in"><h1>Appetite guide</h1><p className="mut">These are the rules every submission is checked against. This guide was written for the sample. Version {GUIDELINE_VERSION}.</p>
    <section>{GUIDELINES.map((g) => { const on = hit(g.id); return <div className="kv" key={g.id} id={g.id}><span style={{ color: "var(--ink)" }}>{g.title}</span><span>{g.text}{on.length > 0 && <><br /><span className="sm">Applies now to {on.map((r, i) => <span key={r.id}>{i > 0 && ", "}<Link className="src" href={`/submissions/${r.id}`}>{r.insured}</Link></span>)}</span></>}</span></div>; })}</section></div></main>;
}
