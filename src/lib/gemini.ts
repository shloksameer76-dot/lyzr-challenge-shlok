/** The one place where the product talks to Gemini. All five agents share this client, its limits and its retries. */
import { AsyncLocalStorage } from "node:async_hooks";
import { GoogleGenAI, type Interactions } from "@google/genai";
import { z } from "zod";
import { DayError, QuotaError, noneLeft, takeSlot } from "./limits";
import { reply as sampleReply } from "./sample-agents/answers";

export const MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
/** Used in this order when the first model is overloaded. Both are on Google's free tier, with their own, separate limits. The last one allows few free requests a day. */
const FALLBACK = (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.1-flash-lite,gemini-3.8-flash").split(",").map((m) => m.trim()).filter((m) => m && m !== MODEL);
/** A model that has just failed is left alone for a few minutes, so the next agent does not wait for it again. */
const RESTING = new Map<string, number>(), REST_MS = 3 * 60_000;
export const rested = () => { RESTING.clear(); EMPTY.clear(); };
/** When Google last said a model has nothing left today. */
const EMPTY = new Map<string, number>(), RECENT_MS = 20 * 60_000;
/** Lets the file being read say why nothing is moving, for example while waiting for Gemini's limit. */
export const waits = new AsyncLocalStorage<(note: string | null) => Promise<void>>();
/** The usual number of times an agent may go and look things up. After that it has to answer from what it has. */
const MAX_LOOKUPS = 6, RETRY_MS = 4_000, ROUND_MS = 20_000;
/**
 * How long one request may take. A slow model is left for the next one, not asked again, and the last model left gets a little longer.
 * After WRAP_MS an agent looks nothing more up and is not sent back to improve its answer. After AGENT_MS no other model is tried.
 */
const SLOW_MS = 20_000, LAST_MS = 35_000, WRAP_MS = 45_000, AGENT_MS = 90_000;
/** After this the person is told that it is Gemini they are waiting for. */
const SAY_SLOW_MS = 12_000;

export type Tool = { name: string; description: string; input: z.ZodType; run: (input: any) => unknown };
export const defineTool = <T,>(name: string, description: string, input: z.ZodType<T>, run: (input: T) => unknown): Tool => ({ name, description, input, run });
export type OnTool = (name: string, input: unknown, result: unknown) => Promise<void>;
export type AgentCall<T> = { system: string; user: string; output: z.ZodType<T>; tools?: Tool[]; onTool?: OnTool; maxOutput?: number; maxLookups?: number; slowMs?: number; /** Stops the agent, for example when the person presses Stop. */ signal?: AbortSignal; /** Says what is wrong with an answer that has the right form. The agent gets one chance to put it right. */ review?: (data: T) => string | null };
export type AgentReply<T> = { data: T; model: string; inputTokens: number; outputTokens: number; apiCalls: number; toolCalls: number };

export type Request = Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;
export type Reply = Pick<Interactions.Interaction, "status" | "steps" | "output_text" | "usage"> & { model?: string };
/** Sends one request. Tests pass their own, so the loop, limits and checks can be tested without a network. */
export type Send = (request: Request, timeoutMs: number, signal?: AbortSignal) => Promise<Reply>;

/** True until there is a Gemini key. Pages show a notice while it is. */
export const sampleMode = () => !process.env.GEMINI_API_KEY;
let client: GoogleGenAI | undefined;
const sendToGemini: Send = async (request, timeout, signal) => {
  if (sampleMode()) { await new Promise((r) => setTimeout(r, 500)); return sampleReply(request, true) as unknown as Reply; }
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return (await client.interactions.create(request, { timeout, maxRetries: 0, ...(signal ? { signal } : {}) })) as Reply;
};

/** Asks Google whether the key still has each model, without using any of the day's limit. */
export async function modelsHere(): Promise<Record<string, string>> {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const ask = (model: string) => Promise.race([client!.models.get({ model }).then(() => "ok"), new Promise<string>((r) => setTimeout(() => r("no answer"), 8_000))]).catch((e) => `refused (${statusOf(e) ?? "no connection"})`);
  return Object.fromEntries(await Promise.all([MODEL, ...FALLBACK].map(async (m) => [m, await ask(m)])));
}

/** Gemini accepts a subset of JSON Schema. Zod adds a few keywords outside it, so they are removed. The Zod schema still checks the reply in full. */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const clean = (v: any): any => Array.isArray(v) ? v.map(clean) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== "$schema" && k !== "default" && !((k === "minimum" || k === "maximum") && Math.abs(Number(x)) >= Number.MAX_SAFE_INTEGER)).map(([k, x]) => [k, clean(x)])) : v;
  return clean(z.toJSONSchema(schema));
}

const statusOf = (e: unknown) => (e as { status?: number })?.status;
/** What a person should be told when Gemini could not finish. */
export function explain(e: unknown): string {
  const s = statusOf(e), text = String((e as Error)?.message ?? "");
  if (e instanceof QuotaError || e instanceof NoKeyError) return text;
  if (e instanceof AnswerError) return `${text} What was already read is kept. Try again.`;
  if (s === 429) return "Gemini's limit for this key has been reached. What was already read is kept. Try again in a minute, or tomorrow if it was the daily limit.";
  if (s === 401 || s === 403 || /api key/i.test(text)) return "Gemini did not accept the key. Check GEMINI_API_KEY, then try again. Your documents are safe.";
  if (s === 404) return `Gemini does not offer the model ${MODEL} to this key. Check GEMINI_MODEL, then try again.`;
  if (s === 503) return "Gemini is overloaded right now, and so are the models we fall back to. What was already read is kept. Try again in a few minutes.";
  if ((s !== undefined && s >= 500) || /timeout|network|connection|fetch failed/i.test(text)) return "Gemini could not be reached. What was already read is kept. Try again in a minute.";
  return "Gemini did not return a usable answer. What was already read is kept. Try again.";
}
export class NoKeyError extends Error {}
/** Gemini replied, but not with something we can use. The message is written for the person at the desk. */
export class AnswerError extends Error { constructor(said: string, readonly detail = "") { super(said); } }
const tooSlow = (e: unknown) => statusOf(e) === undefined && /time(d )?out/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`);
/** Worth another try: rate limits, server faults and dropped connections. A bad request or a bad key is not. */
const canRetry = (e: unknown) => { const s = statusOf(e); return !(e instanceof QuotaError) && (s === 429 || (s !== undefined && s >= 500) || tooSlow(e) || /network|connection|fetch failed/i.test(String((e as Error)?.name) + String((e as Error)?.message))); };
const waitFor = (e: unknown) => { const said = /retry in ([\d.]+)s/i.exec(String((e as Error)?.message))?.[1]; return Math.min(said ? Number(said) * 1000 + 500 : RETRY_MS * (0.8 + Math.random() * 0.4), 60_000); };
/** True when the same step may well work in a moment, so the page tries it again by itself. */
export const passing = (e: unknown) => e instanceof AnswerError || (canRetry(e) && !usedUp(e));
/** Waiting a few seconds does not help once a whole day's quota is used. */
const usedUp = (e: unknown) => statusOf(e) === 429 && /per ?day/i.test(String((e as Error)?.message));

/** Waits for something, but not longer than the signal allows. */
const until = <T,>(p: Promise<T>, s?: AbortSignal) => s ? new Promise<T>((ok, no) => { if (s.aborted) no(s.reason); else s.addEventListener("abort", () => no(s.reason), { once: true }); p.then(ok, no); }) : p;
type Deps = { send: Send; slot: typeof takeSlot; pause: (ms: number) => Promise<void> };
type Total = Omit<AgentReply<unknown>, "data">;
/**
 * Runs one agent on the usual model. If that model stays overloaded, the agent starts again on the next one.
 * It starts from the beginning because the models do not accept each other's half finished conversations.
 */
export async function runAgent<T>(call: AgentCall<T>, send: Send = sendToGemini, slot: typeof takeSlot = sampleMode() ? async () => {} : takeSlot, pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<AgentReply<T>> {
  const total: Total = { model: MODEL, inputTokens: 0, outputTokens: 0, apiCalls: 0, toolCalls: 0 }, all = [MODEL, ...FALLBACK], rested = all.filter((m) => (RESTING.get(m) ?? 0) < Date.now()), models = rested.length ? rested : all;
  const t0 = Date.now();
  let first: unknown;
  const out = new Set<string>();
  // Moving on early is quicker than waiting for a busy model. If every model is busy, there is one more round after a pause.
  for (const round of [1, 2]) for (const [i, model] of models.entries()) {
    if (out.has(model)) continue;
    if (first && Date.now() - t0 > AGENT_MS) throw first;
    if (round === 2 && i === models.findIndex((m) => !out.has(m))) { await waits.getStore()?.(`Every model is busy. Trying again in ${ROUND_MS / 1000} seconds.`); await until(pause(ROUND_MS), call.signal); }
    try { return { data: await converse(call, model, total, round === 1 ? 2 : 1, { send, slot, pause }, { t0, ms: call.slowMs ?? (models.slice(i + 1).some((m) => !out.has(m)) ? SLOW_MS : LAST_MS) }), ...total }; } catch (e) {
      if (call.signal?.aborted) throw call.signal.reason;
      first ??= e;
      const poor = e instanceof AnswerError, absent = statusOf(e) === 404; // Google retires models, the usual one too
      // A bad request or a bad key would be refused by every model.
      if (!canRetry(e) && !poor && !absent) throw e;
      if (poor || absent || usedUp(e)) out.add(model);
      if (usedUp(e)) {
        EMPTY.set(model, Date.now());
        if (all.every((m) => (EMPTY.get(m) ?? 0) > Date.now() - RECENT_MS)) { await noneLeft().catch(() => {}); throw new DayError(); }
      }
      if (!poor) RESTING.set(model, Date.now() + REST_MS);
      const next = models.slice(i + 1).find((m) => !out.has(m));
      if (next) await waits.getStore()?.(`${model} ${poor ? "gave no usable answer" : tooSlow(e) ? "is too slow" : "is busy"}. Carrying on with ${next}.`);
    }
  }
  throw first;
}

/**
 * One conversation: ask the model, run the tools it calls, and repeat until it answers in the agreed shape.
 * The conversation is kept here and sent each time (store: false), so Google keeps no copy for later turns.
 */
async function converse<T>(call: AgentCall<T>, model: string, total: Total, tries: number, { send, slot, pause }: Deps, limit: { t0: number; ms: number }): Promise<T> {
  const history: Interactions.Step[] = [{ type: "user_input", content: [{ type: "text", text: call.user }] }];
  const late = () => Date.now() - limit.t0 > WRAP_MS;
  let repairs = 0, reviewed = false;

  for (let lookups = 0, closed = false; ; ) {
    const tools = call.tools?.length && !closed ? call.tools : undefined;
    const request: Request = {
      model, input: history, store: false, system_instruction: call.system,
      ...(tools ? { tools: tools.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: toGeminiSchema(t.input) })) } : {}),
      response_format: { type: "text", mime_type: "application/json", schema: toGeminiSchema(call.output) },
      generation_config: { thinking_level: "medium", max_output_tokens: call.maxOutput ?? 16_000 },
    };
    let reply: Reply | undefined;
    for (let attempt = 0; !reply; attempt++) {
      await until(slot(undefined, (ms) => waits.getStore()?.(`Waiting for our limit on requests a minute. Carrying on in about ${Math.ceil(ms / 1000)} seconds.`)), call.signal);
      total.apiCalls++;
      const slow = setTimeout(() => void waits.getStore()?.("Gemini is slow right now. Still waiting for its answer."), SAY_SLOW_MS);
      try { reply = await until(send(request, limit.ms, call.signal), call.signal); } catch (e) {
        if (!canRetry(e) || attempt + 1 >= tries || usedUp(e) || tooSlow(e)) throw e;
        const ms = waitFor(e);
        if (ms > 10_000) throw e; // another model is quicker than a long wait
        await waits.getStore()?.(`${statusOf(e) === 429 ? "Gemini asked us to slow down" : "Gemini is busy"}. Trying again in ${Math.ceil(ms / 1000)} seconds.`);
        await until(pause(ms), call.signal);
      } finally { clearTimeout(slow); }
    }
    total.model = reply.model ?? model;
    total.inputTokens += reply.usage?.total_input_tokens ?? 0;
    total.outputTokens += (reply.usage?.total_output_tokens ?? 0) + (reply.usage?.total_thought_tokens ?? 0);

    const steps = reply.steps ?? [];
    const calls = steps.filter((s): s is Interactions.FunctionCallStep => s.type === "function_call");
    history.push(...steps);
    if (calls.length) {
      if (!tools) throw new AnswerError("The agent kept searching and never gave its answer.");
      for (const c of calls) {
        const tool = call.tools?.find((t) => t.name === c.name), input = tool?.input.safeParse(c.arguments);
        let result: unknown = "Unknown tool or invalid input.";
        if (tool && input?.success) { result = await until(Promise.resolve(tool.run(input.data)), call.signal); total.toolCalls++; await call.onTool?.(c.name, input.data, result); }
        history.push({ type: "function_result", name: c.name, call_id: c.id, is_error: !input?.success, result: [{ type: "text", text: JSON.stringify(result) }] });
      }
      if (++lookups >= (call.maxLookups ?? MAX_LOOKUPS) || late()) { closed = true; history.push({ type: "user_input", content: [{ type: "text", text: "You have searched enough. Answer now, from what you have." }] }); }
      continue;
    }
    if (reply.status !== "completed") throw new AnswerError(reply.status === "incomplete" ? "Gemini's answer was cut off before the end." : "Gemini stopped before it had finished.", String(reply.status));
    const parsed = parseJson(call.output, reply.output_text ?? "");
    const wrong = parsed.ok && !reviewed && !late() ? (call.review?.(parsed.data) ?? null) : null;
    if (parsed.ok && !wrong) return parsed.data;
    if (parsed.ok) {
      reviewed = closed = true; history.push({ type: "user_input", content: [{ type: "text", text: `${wrong} Send the full corrected JSON.` }] });
      continue;
    }
    if (repairs++ >= 1) throw new AnswerError("Gemini answered twice in a form we could not use.", parsed.error);
    closed = true;
    history.push({ type: "user_input", content: [{ type: "text", text: `That answer did not match the required format: ${parsed.error}. Send the full corrected JSON.` }] });
  }
}

function parseJson<T>(schema: z.ZodType<T>, text: string): { ok: true; data: T } | { ok: false; error: string } {
  try {
    const r = schema.safeParse(JSON.parse(text));
    return r.success ? { ok: true, data: r.data } : { ok: false, error: z.prettifyError(r.error).slice(0, 600) };
  } catch { return { ok: false, error: "it was not valid JSON" }; }
}
