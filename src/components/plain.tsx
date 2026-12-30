import { Mark } from "./icons";
/** A page with one thing to say, for when the app itself cannot open. */
export function Plain({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="screen" style={{ gridTemplateRows: "minmax(0,1fr)" }}><main className="st" id="main"><div style={{ maxWidth: 560 }}><div className="brand"><Mark />CaseReady</div><h1>{title}</h1><div style={{ display: "grid", gap: 12, marginTop: 16 }}>{children}</div></div></main></div>;
}
