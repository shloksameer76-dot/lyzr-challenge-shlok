/** A test double for the Gemini API over HTTP, so tests cover the real client. Tests point GOOGLE_GEMINI_BASE_URL here. */
import http from "node:http";
import { reply } from "../src/lib/sample-agents/answers";

export function startFake(port = 0): Promise<{ url: string; close: () => void }> {
  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => { res.setHeader("content-type", "application/json"); const { output_text: _, ...body } = reply(JSON.parse(raw), false); res.end(JSON.stringify(body)); });
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r({ url: `http://127.0.0.1:${(server.address() as any).port}`, close: () => server.close() })));
}
