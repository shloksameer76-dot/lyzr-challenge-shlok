/** Read-only tools over Tarnfield's own records. Everything found is kept, so a source can be opened later. */
import { z } from "zod";
import type { RecordHit } from "../domain";
import { GUIDELINES, guidelineHit } from "../guidelines";
import { getBroker, lookupHazard, searchPolicySystem } from "../../standins/policy-system";
import { defineTool, type Tool } from "../gemini";

export function searchGuide(topic: string): RecordHit[] {
  const w = topic.toLowerCase().split(/\W+/).filter((x) => x.length > 3);
  return GUIDELINES.filter((g) => w.some((x) => (g.title + " " + g.text).toLowerCase().includes(x))).slice(0, 5).map((g) => guidelineHit(g.id)!);
}

export function recordTools(records: Map<string, RecordHit>): Tool[] {
  const keep = (hits: RecordHit[]) => { hits.forEach((h) => records.set(h.ref, h)); return hits.length ? hits : "No matches."; };
  return [
    defineTool("search_policy_system", "Search Tarnfield's policies and past or open submissions by business name and street address. Returns near matches, which may be other businesses.",
      z.object({ name: z.string().describe("Business name"), address: z.string().describe("Street address, or an empty string") }), (i) => keep(searchPolicySystem(i.name, i.address))),
    defineTool("get_broker", "Look up a broker's status and agency agreement.", z.object({ name: z.string().describe("Broker name") }), (i) => keep(getBroker(i.name))),
    defineTool("lookup_hazard", "Flood zone and fire protection class for one address.", z.object({ address: z.string().describe("Full address") }), (i) => keep(lookupHazard(i.address))),
    defineTool("search_appetite_guide", "Search the appetite guide by topic.", z.object({ topic: z.string().describe("One or a few words") }), (i) => keep(searchGuide(i.topic))),
  ];
}
