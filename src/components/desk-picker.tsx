"use client";
import { useActionState } from "react";
import { signInAction, type Result } from "@/app/actions";
import { USERS, type Role } from "@/lib/domain";
import { Av } from "./bits";

/** What each person will show you. */
const WORK: Record<Role, string> = { assistant: "See the agents read a submission and draft the email for what is missing.", underwriter: "See a prepared submission, what the agents suggest, and make the decision.", senior: "See what is above an underwriter’s $20m limit, and who has waited too long.", compliance: "See a full record: what was used, what was suggested, who decided and why." };
/** One click and you are at work. A password is asked for only when the deployment sets one. */
export function DeskPicker({ password }: { password: boolean }) {
  const [state, action, busy] = useActionState<Result, FormData>(signInAction, {});
  return <form action={action}>
    {password && <label className="sm" style={{ display: "grid", gap: 5, width: 280, marginBottom: 14 }}>Password<input className="ta" type="password" name="password" required autoComplete="current-password" /></label>}
    {state.error && <p className="error" role="alert" style={{ marginBottom: 12 }}>{state.error}</p>}
    <div className="ppl">{USERS.map((u, i) => <button key={u.id} name="user" value={u.id} disabled={busy}><span className="who"><Av name={u.name} i={i + 1} />{!i && <span className="sm" style={{ color: "var(--blue)" }}>Start here</span>}</span><span><b>{u.name}</b><span className="mut sm">{u.title}</span></span><span className="sm">{WORK[u.role]}</span></button>)}</div>
    <p className="mut sm" role="status" style={{ marginTop: 10, minHeight: 18 }}>{busy ? "Setting out your desk." : ""}</p>
  </form>;
}
