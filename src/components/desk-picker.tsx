"use client";
import { useActionState } from "react";
import { signInAction, type Result } from "@/app/actions";
import { FIRST } from "@/lib/copy";

/** One click and you are at work. A password is asked for only when the deployment sets one. */
export function DeskPicker({ desks, password }: { desks: { id: string; name: string; title: string; work: string }[]; password: boolean }) {
  const [state, action, busy] = useActionState<Result, FormData>(signInAction, {});
  return (
    <form action={action} className="stack">
      {password && <label className="field"><span>{FIRST.password}</span><input type="password" name="password" required autoComplete="current-password" /></label>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <p className="label">{FIRST.pick}</p>
      <div className="desks">{desks.map((d) => <button key={d.id} name="user" value={d.id} className="desk" disabled={busy}><span><strong>{d.name}</strong><span className="muted">{d.title}</span></span><span className="work">{d.work}</span></button>)}</div>
      <button name="to" value="new" className="link" disabled={busy}>{FIRST.add}</button>
    </form>
  );
}
