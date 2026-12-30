import { AskPage } from "@/components/ask";
import { ideasFor } from "@/lib/agents/from-figures";
import { openChat, pastChats } from "@/lib/agents/intelligence";
import { currentUser, requireUser } from "@/lib/auth";
import { getDesk, getFigures } from "@/lib/desk";

type Params = { searchParams: Promise<{ c?: string; q?: string }> };
const idOf = (c: unknown) => (typeof c === "string" && /^[\da-f-]{36}$/.test(c) ? c : null);
/** The tab is named after the question, so several can be told apart. */
export async function generateMetadata({ searchParams }: Params) { const user = await currentUser(), chat = idOf((await searchParams).c); const first = user && chat && (await openChat(user.name, chat)).turns[0]?.q; return { title: first ? `Intelligence: ${first}` : "Intelligence" }; }
/** Questions to the Intelligence agent. Each set of questions has its own address, and only the person who asked can open it. */
export default async function Page({ searchParams }: Params) {
  const user = await requireUser(), { c, q } = await searchParams, chat = idOf(c);
  const [{ rows }, F, past, open] = await Promise.all([getDesk(), getFigures(), pastChats(user.name), chat ? openChat(user.name, chat) : { turns: [], about: undefined }]);
  return <AskPage key={chat ?? "new"} chat={chat} first={open.turns} about={open.about} draft={typeof q === "string" ? q.slice(0, 500) : ""} past={past} files={rows.map((r) => ({ id: r.id, name: r.insured }))} ideas={ideasFor(F)} />;
}
