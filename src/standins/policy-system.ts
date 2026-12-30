/**
 * Stand-in for Tarnfield's policy administration system and its hazard data service.
 * The product only reads from it, and writes back one thing: a decision a person has made (see policy_entries in db.ts).
 * To connect the real system, replace the functions in this file.
 */
import data from "./policy-system.json";
import type { RecordHit } from "../lib/domain";

const STOP = new Set(["inc", "llc", "ltd", "lp", "co", "company", "group", "the", "and", "of", "street", "road", "drive", "avenue", "lane", "way", "oh", "pa", "de", "ct"]);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
const overlap = (a: string, b: string) => { const B = new Set(words(b)); return words(a).filter((w) => B.has(w)).length; };

/** Loose on purpose: it returns near matches too, and leaves the agent to judge whether they are the same business. */
export function searchPolicySystem(name: string, address: string): RecordHit[] {
  const score = (r: { insured: string; address: string }) => overlap(name, r.insured) + overlap(address, r.address);
  const pick = <T extends { insured: string; address: string }>(rows: T[]) => rows.map((r) => ({ r, s: score(r) })).filter((x) => x.s >= 1).sort((a, b) => b.s - a.s).slice(0, 5).map((x) => x.r);
  return [
    ...pick(data.policies).map((p): RecordHit => ({ ref: p.ref, kind: "policy", title: `${p.insured}, ${p.line}`, body: `${p.address}. ${p.period}. ${p.status}. ${p.note}` })),
    ...pick(data.submissions).map((s): RecordHit => ({ ref: s.ref, kind: "submission", title: `${s.insured}, via ${s.broker}`, body: `${s.address}. Received ${s.received}. ${s.status}. ${s.note}` })),
  ];
}
export function getBroker(name: string): RecordHit[] {
  return data.brokers.filter((b) => overlap(name, b.name) > 0).map((b) => ({ ref: b.ref, kind: "broker", title: b.name, body: `${b.status}. Agency agreement: ${b.agreement}.` }));
}
export function hazardFor(address: string) {
  const street = (s: string) => s.toLowerCase().split(",")[0].replace(/[^a-z0-9]/g, "");
  return data.hazards.find((h) => street(h.address) === street(address));
}
export function lookupHazard(address: string): RecordHit[] {
  const h = hazardFor(address);
  return h ? [{ ref: h.ref, kind: "hazard", title: h.address, body: `Flood zone ${h.flood_zone}. Fire protection class ${h.fire_protection_class} (1 is best, 10 is worst).` }] : [];
}
export const policySystemData = data;
