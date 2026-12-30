"use client";
import { useEffect } from "react";
import { Ic } from "./icons";

/** The panel on the right that shows the submissions behind a figure. */
export function Panel({ title, close, children, foot }: { title: React.ReactNode; close: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, [close]);
  return <aside className="panel" role="dialog" aria-label={typeof title === "string" ? title : "Submissions"}><header><h2>{title}</h2><button className="ico" aria-label="Close" onClick={close}><Ic n="x" /></button></header><div className="pbody">{children}</div>{foot}</aside>;
}
