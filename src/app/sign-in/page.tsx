import { redirect } from "next/navigation";
import { Mark } from "@/components/icons";
import { KeepReading } from "@/components/keep-reading";
import { DeskPicker } from "@/components/desk-picker";
import { ScheduleStrip } from "@/components/schedule";
import { headline } from "@/components/rows";
import { currentUser, needsPassword } from "@/lib/auth";
import { FIRST, PRODUCT, SAMPLE_NOTE, waitingFor } from "@/lib/copy";
import { q } from "@/lib/db";
import { USERS } from "@/lib/domain";
import { sampleMode } from "@/lib/gemini";
import { queueFor, urgency, waiting } from "@/lib/priority";
import { schedule } from "@/lib/schedule";
import { listSubmissions } from "@/lib/submissions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pick a desk" };
/** The first page anyone sees. The counts are live, and the samples start being read as soon as it opens. */
export default async function PickDesk() {
  if (await currentUser()) redirect("/");
  const all = await listSubmissions(), [{ decided }] = await q<{ decided: number }>("select count(*)::int as decided from events where type = 'decided'");
  const samples = all.filter((s) => s.sample), unread = samples.filter((s) => !s.run_status), busy = samples.filter((s) => !s.run_status || s.run_status === "running");
  const desks = USERS.map((u) => ({ id: u.id, name: u.name, title: u.title, work: FIRST.desk(u.role, u.role === "compliance" ? decided : queueFor(u, all).length) }));
  const waitingNow = all.filter((s) => waiting(s)).sort((a, b) => urgency(b).score - urgency(a).score).slice(0, 5);
  return (
    <main className="signin">
      <KeepReading next={unread.map((s) => s.id)} active={busy.length > 0} />
      <div className="signin-form">
        <div className="brand"><Mark />{PRODUCT}</div>
        <h1>{FIRST.headline}</h1>
        <p className="muted">{FIRST.sub}</p>
        <DeskPicker desks={desks} password={needsPassword()} />
        <p className="small muted">{FIRST.small}{sampleMode() && ` ${SAMPLE_NOTE}`}</p>
      </div>
      <section className="signin-art" aria-label="In the inbox now">
        <p className="label">{busy.length ? FIRST.reading(samples.length - busy.length, samples.length) : "In the inbox now"}</p>
        <ul>{waitingNow.map((s) => <li key={s.id} className={s.run_status === "done" ? "" : "pulse"}><strong>{s.insured}</strong><span className="r-time">{waitingFor(waiting(s)!)}</span><span className="muted">{headline(s)}</span><ScheduleStrip buildings={schedule(s.result)} /></li>)}</ul>
      </section>
    </main>
  );
}
