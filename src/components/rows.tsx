import Link from "next/link";
import { FILE, STAGE, statusLabel, waitingFor } from "@/lib/copy";
import { type AgentName } from "@/lib/domain";
import { ago, urgency, waiting } from "@/lib/priority";
import { schedule } from "@/lib/schedule";
import type { ListRow } from "@/lib/submissions";
import { ScheduleStrip } from "./schedule";

export function headline(s: ListRow) {
  if (s.run_status === "running") return STAGE[(s.run_stage as AgentName) ?? "triage"];
  if (s.run_status === "failed") return FILE.failed;
  if (s.stale) return `${FILE.stale}. ${FILE.staleNote}`;
  return s.result?.recommendation?.headline ?? "Next to be read";
}

/** quiet = nothing for this person to do, so the row says where the file is instead of why it matters. */
export function Rows({ rows, quiet = false, status = false, notes = {} }: { rows: ListRow[]; quiet?: boolean; status?: boolean; notes?: Record<string, string> }) {
  return (
    <ul className="rows">
      {rows.map((s) => {
        const u = urgency(s), why = notes[s.id] ?? (!quiet && !status ? u.why.join(" · ") : "");
        return (
          <li key={s.id}>
            <Link data-file href={`/submissions/${s.id}`}>
              <span className="r-name"><strong>{s.insured}</strong><span className="muted">{s.broker}</span></span>
              <span className={`r-line ${s.run_status === "running" ? "pulse muted" : quiet ? "muted" : ""}`}>{headline(s)}{why && <span className="muted r-why">{why}</span>}</span>
              <span className="r-strip"><ScheduleStrip buildings={schedule(s.result)} /></span>
              <span className="r-end">{status && <span className="small">{statusLabel(s.status)}</span>}<span className={`r-time ${!quiet && !status && u.late ? "late" : "muted"}`}>{waiting(s) ? waitingFor(waiting(s)!) : ago(s.received_at)}</span></span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
