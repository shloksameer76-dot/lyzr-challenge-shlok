/**
 * What the documents said does not go away because a later read left it out.
 * The first read finds "Full" in the schedule, and a letter then says "Partial". If the second read reports only the letter,
 * code puts the schedule's value back beside it, so the guide sees both and a person has to settle it.
 */
import { FACTS, type Doc, type Fact } from "../domain";
import { verifyFact } from "../documents";

const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Adds facts that are not there yet, with ids that no other fact has. */
export function addFacts(facts: Fact[], more: Omit<Fact, "id">[]): Fact[] {
  let n = Math.max(0, ...facts.filter((f) => /^F\d/.test(f.id)).map((f) => Number(f.id.slice(1))));
  return [...facts, ...more.map((f) => ({ ...f, id: `F${++n}` }))];
}
export function keepEarlier(now: Fact[], before: Fact[], docs: Doc[]): Fact[] {
  // Two reads can number the buildings differently, so an earlier building is found again by its address.
  const street = (f?: Fact) => words(f?.value.split(",")[0] ?? ""), addresses = now.filter((f) => f.key === "address" && !f.enteredBy);
  const move = (loc: number) => {
    if (!loc) return 0;
    const was = street(before.find((f) => f.key === "address" && f.location === loc && !f.enteredBy));
    if (!was) return addresses.some((f) => f.location === loc) ? undefined : loc;
    return addresses.find((f) => street(f) === was)?.location ?? (addresses.some((f) => f.location === loc) ? undefined : loc);
  };
  const kept = before.flatMap((f) => {
    const location = move(f.location);
    if (f.enteredBy || !f.verified || location === undefined) return [];
    const same = now.filter((x) => x.key === f.key && x.location === location && !x.enteredBy && x.verified);
    // The same document was read again and gave an answer, so the new answer stands. Text is only put back where nothing was found.
    if (same.some((x) => x.doc === f.doc) || (FACTS[f.key].type === "text" && same.length)) return [];
    const { id: _, ...rest } = f, checked = verifyFact(docs, { ...rest, location });
    return checked.verified ? [checked] : [];
  });
  return addFacts(now, kept);
}
