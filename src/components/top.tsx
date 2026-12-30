import { getDesk } from "@/lib/desk";
import { Bar } from "./bar";

/** The bar on top of every screen. The names in it come from the desk, so finding a business never needs the model. */
export async function Top({ children }: { children: React.ReactNode }) {
  const { rows } = await getDesk();
  return <div className="stage"><Bar rows={rows.map((r) => ({ id: r.id, name: r.insured, broker: r.broker, kind: r.kind, state: r.decided ? "Decided" : r.holder === "broker" ? "With the broker" : `With ${r.holderName}`, href: r.decided ? `/records/${r.id}` : `/submissions/${r.id}` }))} />{children}</div>;
}
