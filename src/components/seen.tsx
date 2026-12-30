"use client";
import { useEffect } from "react";
/** Remembers when this person last left their desk, so the next visit can show what happened in between. */
export function Seen({ name }: { name: string }) {
  useEffect(() => { const on = () => { document.cookie = `${name}=${Date.now()}; path=/; max-age=2592000; samesite=lax`; }; addEventListener("pagehide", on); return () => removeEventListener("pagehide", on); }, [name]);
  return null;
}
