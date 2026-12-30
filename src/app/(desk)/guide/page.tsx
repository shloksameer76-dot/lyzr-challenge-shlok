import { requireUser } from "@/lib/auth";
import { NAV } from "@/lib/copy";
import { GUIDELINES, GUIDELINE_VERSION } from "@/lib/guidelines";
export const metadata = { title: NAV.guide };
export default async function Guide() {
  await requireUser();
  return (
    <div className="page narrow">
      <h1>Appetite guide</h1>
      <p className="muted lead">Version {GUIDELINE_VERSION}. Every recommendation is held to these rules. Limits and totals are worked out by fixed rules, not by an agent.</p>
      <ol className="guide">{GUIDELINES.map((g) => <li key={g.id} id={g.id}><span className="muted ref">{g.id}</span><div><h2>{g.title}</h2><p>{g.text}</p></div></li>)}</ol>
    </div>
  );
}
