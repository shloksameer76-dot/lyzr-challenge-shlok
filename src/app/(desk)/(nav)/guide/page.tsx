import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDesk } from "@/lib/desk";
import { TryRule } from "@/components/try-rule";
import { count, list, money } from "@/lib/format";
import { GUIDELINES, GUIDELINE_VERSION } from "@/lib/guidelines";
import { TRIES, nowOf, readTry, say, whatIf } from "@/lib/what-if";

export const metadata = { title: "Appetite guide" };
export default async function Guide({ searchParams }: { searchParams: Promise<{ rule?: string; to?: string }> }) {
  const user = await requireUser(), { subs, open } = await getDesk(), asked = await searchParams;
  const tried = user.role === "senior" ? readTry(asked.rule, asked.to) : undefined, out = tried && whatIf(open, (id) => subs.find((s) => s.id === id)?.result, tried), same = !!tried && tried.to === nowOf(tried.t);
  /** A rule applies when its check did not pass, or when a point the agents raised or a risk they named rests on it. */
  const hit = (id: string) => open.filter((r) => { const x = subs.find((s) => s.id === r.id)?.result; return x?.checks.some((c) => c.id === id && c.result !== "pass") || x?.findings.some((f) => f.severity !== "info" && f.sources.includes(id)) || x?.recommendation?.reasons.some((y) => y.sources.includes(id) && !x.checks.some((c) => c.id === id)); });
  return <main className="pg" id="main"><div className="in"><h1>Appetite guide</h1><p className="mut">Tarnfield’s rules for what it will insure. Code checks every submission against them. This guide was written for the sample. Version {GUIDELINE_VERSION}.</p>
    {user.role === "senior" && <section><h2>Try a new rule</h2><p className="mut" style={{ padding: "10px 0" }}>Change one limit and see which open submissions it would touch. This is a what-if. It changes no rule, submission or record.</p>
      <TryRule key={`${asked.rule} ${asked.to}`} tries={TRIES.map((t) => ({ key: t.key, label: t.label, unit: t.unit, min: t.min, max: t.max, idea: t.idea, now: nowOf(t) }))} rule={tried?.t.key ?? "underwriterTiv"} to={tried?.to} />
      {asked.to !== undefined && !tried && <p className="error" role="alert" style={{ marginTop: 10 }}>Enter a limit within the range shown.</p>}
      {tried && out && <div style={{ marginTop: 14 }} role="status"><p><b>{same ? "That is the limit now, so nothing would change." : out.changes.length ? `${count(out.changes.length, "open submission")} would change, with ${money(out.value)} of insured value.` : "No open submission would change."}</b> {!same && <span className="mut">{tried.t.label} from {say(tried.t, nowOf(tried.t))} to {say(tried.t, tried.to)}, tried on {count(out.read, "open submission")} that {out.read === 1 ? "has" : "have"} been read.</span>}</p>
        {out.changes.map((c) => <div className="kv" key={c.r.id}><span><Link className="src" href={`/submissions/${c.r.id}`}>{c.r.insured}</Link><br /><span className="mut sm">{money(c.r.value)}</span></span><span>{tried.t.label}: {c.was.toLowerCase()} now, {c.then.toLowerCase()} with the new limit.<br /><span className="mut sm">{c.opens ? "The guide would then let an underwriter quote it. A person still decides." : c.still.length ? `Still to answer: ${list(c.still).toLowerCase()}.` : "An underwriter would have to refer it."}</span></span></div>)}</div>}</section>}
    <section>{user.role === "senior" && <h2>The rules</h2>}{GUIDELINES.map((g) => { const on = hit(g.id); return <div className="kv" key={g.id} id={g.id}><span style={{ color: "var(--ink)" }}>{g.title}</span><span>{g.text}{on.length > 0 && <><br /><span className="sm">Applies now to {on.map((r, i) => <span key={r.id}>{i > 0 && ", "}<Link className="src" href={`/submissions/${r.id}`}>{r.insured}</Link></span>)}</span></>}</span></div>; })}</section></div></main>;
}
