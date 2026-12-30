import Link from "next/link";
import { TODAY } from "@/lib/copy";

export type Waiting = { id: string; name: string; days: number; waited: string; mine: boolean };
/** Every broker still waiting for a first reply, longest at the top. It stands beside the open file and is also the queue: choosing a name opens that file. */
export function WaitLine({ files, current }: { files: Waiting[]; current?: string }) {
  const bands = [{ from: 2, to: Infinity, name: TODAY.bands[0], tone: "hot" }, { from: 1, to: 2, name: TODAY.bands[1], tone: "warm" }, { from: 0, to: 1, name: TODAY.bands[2], tone: "" }];
  return (
    <nav className="column" aria-label={TODAY.line}>
      <p className="label">{TODAY.line}</p>
      {bands.map((b) => { const here = files.filter((f) => f.days >= b.from && f.days < b.to).sort((x, y) => y.days - x.days); return (
        <section key={b.name} className={b.tone}><h2>{b.name}</h2>
          <ul>{here.map((f) => <li key={f.id}>{f.mine ? <Link href={`/?file=${f.id}`} scroll={false} aria-current={f.id === current ? "true" : undefined}><strong>{f.name}</strong><span>{f.waited}</span></Link> : <span className="theirs"><strong>{f.name}</strong><span>{f.waited}</span></span>}</li>)}</ul>
        </section>); })}
      {files.some((f) => !f.mine) && <p className="small muted">{TODAY.faded}</p>}
    </nav>
  );
}
