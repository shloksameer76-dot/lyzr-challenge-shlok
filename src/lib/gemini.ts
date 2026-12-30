/** The one place where the product talks to Gemini. All five agents share this client, its limits and its retries. */
import { GoogleGenAI, type Interactions } from "@google/genai";
import { z } from "zod";
import { QuotaError, takeSlot } from "./limits";
import { reply as sampleReply } from "./sample-agents/answers";

export const MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
const MAX_TURNS = 8, MAX_ATTEMPTS = 4, TIMEOUT_MS = 90_000;

export type Tool = { name: string; description: string; input: z.ZodType; run: (input: any) => unknown };
export const defineTool = <T,>(name: string, description: string, input: z.ZodType<T>, run: (input: T) => unknown): Tool => ({ name, description, input, run });
export type OnTool = (name: string, input: unknown, result: unknown) => Promise<void>;
export type AgentCall<T> = { system: string; user: string; output: z.ZodType<T>; tools?: Tool[]; onTool?: OnTool };
export type AgentReply<T> = { data: T; model: string; inputTokens: number; outputTokens: number; apiCalls: number; toolCalls: number };

export type Request = Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;
export type Reply = Pick<Interactions.Interaction, "status" | "steps" | "output_text" | "usage"> & { model?: string };
/** Sends one request. Tests pass their own, so the loop, limits and checks can be tested without a network. */
export type Send = (request: Request) => Promise<Reply>;

/** True until there is a Gemini key. Pages show a notice while it is. */
export const sampleMode = () => !process.env.GEMINI_API_KEY;
let client: GoogleGenAI | undefined;
const sendToGemini: Send = async (request) => {
  if (sampleMode()) { await new Promise((r) => setTimeout(r, 500)); return sampleReply(request, true) as unknown as Reply; }
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return (await client.interactions.create(request, { timeout: TIMEOUT_MS, maxRetries: 0 })) as Reply;
};

/** Gemini accepts a subset of JSON Schema. Zod adds a few keywords outside it, so they are removed. The Zod schema still checks the reply in full. */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const clean = (v: any): any => Array.isArray(v) ? v.map(clean) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== "$schema" && !((k === "minimum" || k === "maximum") && Math.abs(Number(x)) >= Number.MAX_SAFE_INTEGER)).map(([k, x]) => [k, clean(x)])) : v;
  return clean(z.toJSONSchema(schema));
}

const statusOf = (e: unknown) => (e as { status?: number })?.status;
/** Worth another try: rate limits, server faults and dropped connections. A bad request or a bad key is not. */
const canRetry = (e: unknown) => { const s = statusOf(e); return !(e instanceof QuotaError) && (s === 429 || (s !== undefined && s >= 500) || /timeout|network|connection|fetch failed/i.test(String((e as Error)?.name) + String((e as Error)?.message))); };
const waitFor = (e: unknown, attempt: number) => { const said = /retry in ([\d.]+)s/i.exec(String((e as Error)?.message))?.[1]; return Math.min(said ? Number(said) * 1000 + 500 : 1500 * 2 ** attempt, 60_000); };

/**
 * Runs one agent: ask the model, run the tools it calls, and repeat until it answers in the agreed shape.
 * The conversation is kept here and sent each time (store: false), so Google keeps no copy for later turns.
 */
export async function runAgent<T>(call: AgentCall<T>, send: Send = sendToGemini, slot = sampleMode() ? async () => {} : takeSlot, pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<AgentReply<T>> {
  const history: Interactions.Step[] = [{ type: "user_input", content: [{ type: "text", text: call.user }] }];
  const total = { model: MODEL, inputTokens: 0, outputTokens: 0, apiCalls: 0, toolCalls: 0 };
  let repairs = 0;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const request: Request = {
      model: MODEL, input: history, store: false, system_instruction: call.system,
      ...(call.tools?.length ? { tools: call.tools.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: toGeminiSchema(t.input) })) } : {}),
      response_format: { type: "text", mime_type: "application/json", schema: toGeminiSchema(call.output) },
      generation_config: { thinking_level: "medium", max_output_tokens: 32_000 },
    };
    let reply: Reply | undefined;
    for (let attempt = 0; !reply; attempt++) {
      await slot();
      total.apiCalls++;
      try { reply = await send(request); } catch (e) {
        if (!canRetry(e) || attempt + 1 >= MAX_ATTEMPTS) throw e;
        await pause(waitFor(e, attempt));
      }
    }
    total.model = reply.model ?? total.model;
    total.inputTokens += reply.usage?.total_input_tokens ?? 0;
    total.outputTokens += (reply.usage?.total_output_tokens ?? 0) + (reply.usage?.total_thought_tokens ?? 0);

    const steps = reply.steps ?? [];
    const calls = steps.filter((s): s is Interactions.FunctionCallStep => s.type === "function_call");
    history.push(...steps);
    if (calls.length) {
      for (const c of calls) {
        const tool = call.tools?.find((t) => t.name === c.name), input = tool?.input.safeParse(c.arguments);
        let result: unknown = "Unknown tool or invalid input.";
        if (tool && input?.success) { result = await tool.run(input.data); total.toolCalls++; await call.onTool?.(c.name, input.data, result); }
        history.push({ type: "function_result", name: c.name, call_id: c.id, is_error: !input?.success, result: [{ type: "text", text: JSON.stringify(result) }] });
      }
      continue;
    }
    if (reply.status !== "completed") throw new Error(`Gemini stopped before finishing (${reply.status}).`);
    const parsed = parseJson(call.output, reply.output_text ?? "");
    if (parsed.ok) return { data: parsed.data, ...total };
    if (repairs++ >= 1) throw new Error(`Gemini's answer did not match the agreed format: ${parsed.error}`);
    history.push({ type: "user_input", content: [{ type: "text", text: `That answer did not match the required format: ${parsed.error}. Send the full corrected JSON.` }] });
  }
  throw new Error("The agent did not finish within its limit of steps.");
}

function parseJson<T>(schema: z.ZodType<T>, text: string): { ok: true; data: T } | { ok: false; error: string } {
  try {
    const r = schema.safeParse(JSON.parse(text));
    return r.success ? { ok: true, data: r.data } : { ok: false, error: z.prettifyError(r.error).slice(0, 600) };
  } catch { return { ok: false, error: "it was not valid JSON" }; }
}
