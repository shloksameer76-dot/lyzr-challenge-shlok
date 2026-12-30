"use client";
/** Shortcuts for people who work through a queue. On Today, J and K change the file on top and Enter opens it. In a file, N goes to the next one. */
import { useRouter } from "next/navigation";
import { useEffect } from "react";
export const typing = (e: KeyboardEvent) => e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof HTMLElement && !!e.target.closest("input:not([type=radio]), textarea, select, dialog"));
export function Keys({ next, files, current }: { next?: string; files?: string[]; current?: string }) {
  const router = useRouter();
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const k = e.key.toLowerCase();
      if (k === "n" && next) router.push(next);
      if (files?.length && current) {
        const i = files.indexOf(current);
        if (k === "j" || k === "k") router.replace(`/?file=${files[(i + (k === "j" ? 1 : files.length - 1)) % files.length]}`, { scroll: false });
        if (k === "enter" && document.activeElement === document.body) router.push(`/submissions/${current}`);
      } else if (k === "j" || k === "k") {
        const all = [...document.querySelectorAll<HTMLElement>("[data-file]")], i = all.indexOf(document.activeElement as HTMLElement);
        all[Math.min(all.length - 1, Math.max(0, i < 0 ? 0 : i + (k === "j" ? 1 : -1)))]?.focus();
      }
    };
    addEventListener("keydown", on); return () => removeEventListener("keydown", on);
  }, [next, files, current, router]);
  return null;
}
