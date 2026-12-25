import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb } from "../src/db/client.js";
import { AiService } from "../src/services/ai.js";
import { modelInfo } from "./model-info.js";

/** La API de mentira responde en streaming (SSE), como la de verdad con stream: true. */
const sse = (text: string) =>
  [
    ["message_start", { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 50 } }],
    ["message_stop", { type: "message_stop" }],
  ]
    .map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`)
    .join("");

describe("Llamada real al SDK", () => {
  it("pregunta los modelos, usa el último y va en streaming (con max_tokens altos el SDK no admite la petición sin streaming)", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/models")) return Response.json({ data: [modelInfo("claude-opus-5-6"), modelInfo("claude-opus-6")], has_more: false, first_id: null, last_id: null });
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(sse(JSON.stringify({ summary: "Resumen", body: "Cuerpo", coachNote: "" })), { status: 200, headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch;
    const handle = await openDb("pglite:memory");
    const app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), ai: new AiService({ apiKey: "sk-ant-prueba", fetch: fakeFetch }) });
    const token = (await app.inject({ method: "POST", url: "/api/auth/register", payload: { email: "s@x.es", password: "supersecreta", name: "S" } })).json().token;
    const r = await app.inject({ method: "POST", url: "/api/ai/analysis", headers: { authorization: `Bearer ${token}` }, payload: { kind: "form" } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ summary: "Resumen", body: "Cuerpo" });
    expect(bodies[0]).toMatchObject({ stream: true, model: "claude-opus-6" });
    await app.close();
    await handle.close();
  });
});
