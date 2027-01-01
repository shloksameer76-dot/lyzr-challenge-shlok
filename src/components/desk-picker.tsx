"use client";
import { useActionState } from "react";
import { signInAction, type Result } from "@/app/actions";
import { USERS, type Role } from "@/lib/domain";
import { Av } from "./bits";

/** What each person does, in the order a submission reaches them. */
const WORK: Record<Role, [string, string]> = {
  assistant: ["Prepare", "Check what the agents read. Email the broker for anything missing."],
  underwriter: ["Decide", "Read the prepared submission. Then quote it, decline it or refer it to Helen."],
  senior: ["Decide referrals", "Take the submissions Rob can’t quote alone, such as those over $10m."],
  chief: ["Decide the largest", "Take anything over $50m, and what Helen passes on."],
  compliance: ["Review", "See who decided, why, and what the agents suggested."],
};
/** One click and you are at work. A password is asked for only when the deployment sets one. */
export function DeskPicker({ password }: { password: boolean }) {
  const [state, action, busy] = useActionState<Result, FormData>(signInAction, {});
  return <form action={action}>
    {password && <label className="sm" style={{ display: "grid", gap: 5, width: 280, marginBottom: 14 }}>Password<input className="ta" type="password" name="password" required autoComplete="current-password" /></label>}
    {state.error && <p className="error" role="alert" style={{ marginBottom: 12 }}>{state.error}</p>}
    <div className="ppl">{USERS.map((u, i) => <button key={u.id} name="user" value={u.id} disabled={busy}><span><b className="job">{i + 1}. {WORK[u.role][0]}</b><span>{WORK[u.role][1]}</span></span><span className="who"><Av name={u.name} i={i + 1} /><span><b>{u.name}</b><span className="mut sm">{u.title}</span></span></span><span className={`btn ${i ? "" : "k"}`}>Start as {u.name.split(" ")[0]}</span></button>)}</div>
    <p className="mut sm" role="status" style={{ marginTop: 10, minHeight: 18 }}>{busy ? "Setting out your desk." : ""}</p>
  </form>;
}
