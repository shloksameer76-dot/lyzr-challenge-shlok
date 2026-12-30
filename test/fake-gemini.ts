/** A test double for the Gemini API over HTTP, so tests cover the real client. Tests point GOOGLE_GEMINI_BASE_URL here. */
import http from "node:http";
import { reply } from "../src/lib/sample-agents/answers";

/** finding: when set, the Verification Agent answers with this one finding, and other with the values it saw. drop: facts Intake leaves out. */
export type Fake = { url: string; close: () => void; finding?: unknown; other?: unknown[]; drop?: (f: any) => boolean; /** The Intelligence agent's replies: one for each request. A reply can be an answer, or tool calls. */ ask?: (asked: any, n: number) => { calls?: any[]; json?: unknown; wait?: number } };
export function startFake(port = 0): Promise<Fake> {
  const fake: Fake = { url: "", close: () => server.close() };
  let asks = 0;
  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
      const asked = JSON.parse(raw), { output_text: _, ...body } = reply(asked, false);
      if (fake.finding && asked.system_instruction.includes("the Verification Agent")) Object.assign(body, { status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify({ findings: [fake.finding], other_values: fake.other ?? [] }) }] }] });
      if (fake.drop && asked.system_instruction.includes("the Intake Agent")) { const c = (body as any).steps.at(-1).content[0], x = JSON.parse(c.text); c.text = JSON.stringify({ ...x, facts: x.facts.filter((f: any) => !fake.drop!(f)) }); }
      if (fake.ask && asked.system_instruction.includes("the Intelligence Agent")) {
        const x = fake.ask(asked, asks++); res.setHeader("content-type", "application/json");
        const steps = x.calls ? x.calls.map((c, i) => ({ type: "function_call", id: `q${asks}${i}`, ...c })) : [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(x.json) }] }];
        return void setTimeout(() => res.end(JSON.stringify({ ...body, status: x.calls ? "requires_action" : "completed", steps })), x.wait ?? 0);
      }
      res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body));
    });
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => { fake.url = `http://127.0.0.1:${(server.address() as any).port}`; r(fake); }));
}
