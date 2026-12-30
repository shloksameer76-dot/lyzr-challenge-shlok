"use client";
/** Starts the agents on new files, one after another, and refreshes the page while they work. */
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export function KeepReading({ next, active }: { next: string[]; active: boolean }) {
  const router = useRouter(), started = useRef(new Set<string>()), busy = useRef(false);
  useEffect(() => {
    if (busy.current) return;
    const id = next.find((x) => !started.current.has(x));
    if (!id) return;
    busy.current = true; started.current.add(id);
    fetch("/api/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => {}).finally(() => { busy.current = false; router.refresh(); });
    setTimeout(() => router.refresh(), 800);
  }, [next, router]);
  useEffect(() => {
    if (!active && !next.length) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 3000);
    return () => clearInterval(t);
  }, [active, next.length, router]);
  return null;
}
