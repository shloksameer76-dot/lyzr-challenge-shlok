"use client";
import { useTransition } from "react";
import { markReadAction } from "@/app/actions";
import { say } from "./desk";
export function MarkRead({ id }: { id: string }) {
  const [busy, start] = useTransition();
  return <button className="btn k" disabled={busy} onClick={() => start(async () => { const r = await markReadAction(id); say(r.error ?? "Marked as read."); })}>Mark as read</button>;
}
