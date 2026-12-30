/** A test double for the Gemini API over HTTP, so tests cover the real client. Tests point GOOGLE_GEMINI_BASE_URL here. */
import http from "node:http";
import { reply } from "../src/lib/sample-agents/answers";

/** finding: when set, the Verification Agent answers with this one finding. */
export type Fake = { url: string; close: () => void; finding?: unknown };
export function startFake(port = 0): Promise<Fake> {
  const fake: Fake = { url: "", close: () => server.close() };
  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
      const asked = JSON.parse(raw), { output_text: _, ...body } = reply(asked, false);
      if (fake.finding && asked.system_instruction.includes("the Verification Agent")) Object.assign(body, { status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify({ findings: [fake.finding] }) }] }] });
      res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body));
    });
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => { fake.url = `http://127.0.0.1:${(server.address() as any).port}`; r(fake); }));
}
