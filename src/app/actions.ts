"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { become, requireUser, signIn, signOut } from "@/lib/auth";
import type { Decision, FactKey, User } from "@/lib/domain";
import * as subs from "@/lib/submissions";
import { asActor } from "@/lib/record";
import { asVisitor, welcome } from "@/lib/visitor";
import { MAY_PREPARE } from "@/lib/domain";
import { wayToQuote } from "@/lib/barriers";
import { sampleMode } from "@/lib/gemini";
import { takeShare } from "@/lib/limits";
import { givesAway, noteTo, wordBarriers } from "@/lib/agents/wording";
import { goOn } from "@/lib/agents/orchestrator";

export type Result = { error?: string; id?: string };
async function act(fn: (u: User) => Promise<string | void>): Promise<Result> {
  const u = await requireUser();
  try { const id = await fn(u); revalidatePath("/", "layout"); return id ? { id } : {}; }
  catch (e) { if (e instanceof subs.UserError) return { error: e.message }; console.error(e); return { error: "Something went wrong and nothing was changed. Try again." }; }
}
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
async function uploads(f: FormData) {
  const files = f.getAll("files").filter((x): x is File => x instanceof File && x.size > 0);
  return Promise.all(files.map(async (x) => ({ filename: x.name.replace(/[^\w .()&'-]/g, "_").slice(0, 120), bytes: Buffer.from(await x.arrayBuffer()) })));
}

export async function signInAction(_: Result, f: FormData): Promise<Result> {
  const error = await signIn(text(f, "user"), text(f, "password"));
  if (error) return { error };
  try { const who = await welcome(); if (who) await asVisitor(who, subs.ready); }
  catch (e) { if (e instanceof subs.UserError) return { error: e.message }; console.error(e); return { error: "The samples could not be set out. Try again in a moment." }; }
  redirect("/");
}
export async function signOutAction() { await signOut(); redirect("/sign-in"); }

/** Changes who you are working as. The demo has one test account for each role. */
export async function switchAction(to: string, path = "/") {
  await requireUser();
  await become(to);
  redirect(/^\/(?!\/)/.test(path) ? path : "/");
}
export async function startOverAction() {
  const r = await act(() => subs.startOver());
  if (!r.error) redirect("/");
  return r;
}
export async function setFactAction(id: string, key: FactKey, location: number, value: string, reason: string) { return act((u) => subs.setFact(id, u, key, location, value, reason)); }
export async function setAmountAction(id: string, item: string, value: string, reason: string) { return act((u) => subs.setAmount(id, u, item, value, reason)); }
export async function undoFactAction(id: string, key: FactKey, location: number) { return act((u) => subs.undoFact(id, u, key, location)); }
export async function reopenAction(id: string, reason: string) { return act((u) => subs.reopen(id, u, reason)); }
export async function passOnAction(id: string) { return act((u) => subs.passToUnderwriter(id, u)); }
export async function goOnAction(id: string) { return act(async (u) => { if (!MAY_PREPARE.includes(u.role)) throw new subs.UserError("Your role can view submissions but not change them."); await goOn(id, asActor(u)); }); }
export async function takeBackAction(id: string) { return act((u) => subs.takeBack(id, u)); }
export async function remindAction(id: string) { return act((u) => subs.remind(id, u)); }
export async function markReadAction(id: string) { return act((u) => subs.markRead(id, u)); }
export async function sendAction(id: string) { return act((u) => subs.sendToPolicySystem(id, u)); }
export async function askBrokerAction(id: string, subject: string, body: string) { return act((u) => subs.askBroker(id, u, subject, body)); }
export async function decideAction(id: string, d: Decision, reason: string, version: number) { return act((u) => subs.decide(id, u, d, reason, version)); }
export async function sampleReplyAction(id: string) { return act((u) => subs.addSampleReply(id, u)); }
export async function useSampleReplyAction(id: string) { return act((u) => subs.useSampleReply(id, u)); }
export async function replyAction(id: string, f: FormData) { return act(async (u) => subs.addReply(id, u, text(f, "body"), await uploads(f))); }
/** Words what would change the answer, as a note to the broker. Nothing is stored or sent. When Gemini cannot be used, code's own sentences are given, and the page says so. */
export async function wordChangesAction(id: string): Promise<Result & { note?: string; by?: "agent" | "code" }> {
  const u = await requireUser(), s = await subs.getSubmission(id), run = await subs.getRun(id);
  if (!MAY_PREPARE.includes(u.role)) return { error: "Your role can view submissions but not change them." };
  const asks = run?.status === "done" && s ? wayToQuote(run.result, s.broker)?.barriers.flatMap((b) => b.tell ?? []) : undefined;
  if (!s || !asks?.length) return { error: "There is nothing to ask the broker for." };
  let texts = asks, by: "agent" | "code" = "code";
  if (!sampleMode()) try { await takeShare("question"); const x = await wordBarriers(asks); texts = x.texts; if (x.model) by = "agent"; } catch (e) { console.error(e); }
  if (givesAway(texts.join(" "), asks)) { texts = asks; by = "code"; }
  return { note: noteTo(s.contact.split(" ")[0], s.insured, texts, run!.result.recommendation!.action === "decline" ? "decline" : "refer"), by };
}
export async function trySampleAction(): Promise<Result & { there?: boolean }> {
  let there = false;
  const r = await act(async (u) => { const x = await subs.addTrySample(u); there = x.there; return x.id; });
  return { ...r, there };
}
export async function createAction(f: FormData) {
  return act(async (u) => {
    if (!MAY_PREPARE.includes(u.role)) throw new subs.UserError("Your role can view submissions but not add them.");
    const n = { insured: text(f, "insured").trim(), subject: text(f, "subject").trim(), broker: text(f, "broker").trim(), contact: text(f, "contact").trim(), email: text(f, "email").trim(), body: text(f, "body").trim() };
    if (!n.broker) throw new subs.UserError("Enter the broker.");
    n.contact ||= n.broker;
    if (Object.values(n).some((v) => v.length > 8000)) throw new subs.UserError("The message is too long.");
    const files = await uploads(f);
    if (!files.length) throw new subs.UserError("Add at least one document.");
    return subs.createSubmission({ ...n, subject: n.subject || `New submission${n.insured ? `: ${n.insured}` : ""}` }, files, asActor(u));
  });
}
