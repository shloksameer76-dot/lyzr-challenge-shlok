"use client";
import { useActionState } from "react";
import { signInAction, type Result } from "@/app/actions";
import { USERS, type Role } from "@/lib/domain";
import { Av } from "./bits";

const WORK: Record<Role, string> = { assistant: "Checks what the agents read, asks brokers for what is missing, and passes submissions on.", underwriter: "Quotes, declines or refers. Can quote up to $20m.", senior: "Decides what is above an underwriter’s authority, and watches how long brokers wait.", compliance: "Reads the record of what was decided, by whom, and why." };
/** One click and you are at work. A password is asked for only when the deployment sets one. */
export function DeskPicker({ password }: { password: boolean }) {
  const [state, action, busy] = useActionState<Result, FormData>(signInAction, {});
  return <form action={action}>
    {password && <label className="sm" style={{ display: "grid", gap: 5, width: 280, marginBottom: 14 }}>Password<input className="ta" type="password" name="password" required autoComplete="current-password" /></label>}
    {state.error && <p className="error" role="alert" style={{ marginBottom: 12 }}>{state.error}</p>}
    <div className="ppl">{USERS.map((u, i) => <button key={u.id} name="user" value={u.id} disabled={busy}><Av name={u.name} i={i + 1} /><span><b>{u.name}</b><span className="mut sm">{u.title}</span></span><span className="sm">{WORK[u.role]}</span></button>)}</div>
    <p className="mut sm" role="status" style={{ marginTop: 10, minHeight: 18 }}>{busy ? "Setting out your desk." : ""}</p>
  </form>;
}
