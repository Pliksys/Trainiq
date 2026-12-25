import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb } from "../src/db/client.js";
import { AiService } from "../src/services/ai.js";
import { ModelCatalog } from "../src/services/aiModels.js";
import { modelInfo } from "./model-info.js";

const HOUR = 3600_000;

describe("Último modelo de cada familia", () => {
  it("coge el más nuevo por versión y descarta retirados, sin salida estructurada y nombres raros", async () => {
    const cat = new ModelCatalog(async () => [
      modelInfo("claude-opus-5-6"),
      modelInfo("claude-opus-5-10"),
      modelInfo("claude-opus-5-11", { lifecycle: "retired" }),
      modelInfo("claude-opus-6", { capabilities: { structured_outputs: { supported: false } } as Anthropic.ModelInfo["capabilities"] }),
      modelInfo("claude-opus-7-preview"),
      modelInfo("claude-haiku-4-5-20251001"),
      modelInfo("claude-fable-9"),
    ]);
    expect(await cat.candidates("opus")).toEqual(["claude-opus-5-10", "claude-opus-5-6"]);
    expect(await cat.candidates("haiku")).toEqual(["claude-haiku-4-5-20251001"]);
    // De una familia que la API no devuelve, los conocidos.
    expect(await cat.candidates("sonnet")).toEqual(["claude-sonnet-5-6", "claude-sonnet-5-5"]);
  });

  it("pregunta cada 12 h, sigue con lo que sabe si falla y vuelve a probar lo rechazado", async () => {
    let now = 0;
    let asked = 0;
    let models = [modelInfo("claude-opus-5-6")];
    let down = false;
    const cat = new ModelCatalog(
      async () => {
        asked++;
        if (down) throw new Error("sin red");
        return models;
      },
      undefined,
      () => now,
    );
    await Promise.all([cat.candidates("opus"), cat.candidates("sonnet")]);
    expect(asked).toBe(1);
    models = [modelInfo("claude-opus-6"), ...models];
    now = 11 * HOUR;
    expect((await cat.candidates("opus"))[0]).toBe("claude-opus-5-6");
    now = 13 * HOUR;
    expect((await cat.candidates("opus"))[0]).toBe("claude-opus-6");
    cat.reject("claude-opus-6");
    expect((await cat.candidates("opus"))[0]).toBe("claude-opus-5-6");
    down = true;
    now = 26 * HOUR;
    expect((await cat.candidates("opus"))[0]).toBe("claude-opus-5-6");
    down = false;
    now = 27 * HOUR;
    expect((await cat.candidates("opus"))[0]).toBe("claude-opus-6");
  });
});

describe("Atleta IA con un modelo recién salido", () => {
  type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
  const setup = async (create: (p: Params) => { stop?: string; text?: string }) => {
    const handle = await openDb("pglite:memory");
    const calls: Params[] = [];
    const ai = new AiService({
      // El servidor puede tener configurado un modelo antiguo: vale como su familia.
      model: "claude-opus-5-5",
      listModels: async () => [modelInfo("claude-opus-5-6"), modelInfo("claude-opus-6")],
      create: async (p) => {
        calls.push(p);
        const r = create(p);
        return {
          model: p.model,
          stop_reason: r.stop ?? "end_turn",
          content: [{ type: "text", text: r.text ?? JSON.stringify({ summary: "S", body: "B", coachNote: "" }) }],
          usage: { input_tokens: 1000, output_tokens: 100 },
        } as unknown as Anthropic.Beta.Messages.BetaMessage;
      },
    });
    const app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), ai });
    const token = (await app.inject({ method: "POST", url: "/api/auth/register", payload: { email: "m@x.es", password: "supersecreta", name: "M" } })).json().token;
    const headers = { authorization: `Bearer ${token}` };
    return {
      calls,
      status: async () => (await app.inject({ url: "/api/ai", headers })).json(),
      analyze: () => app.inject({ method: "POST", url: "/api/ai/analysis", headers, payload: { kind: "form", force: true } }),
      close: async () => (await app.close(), await handle.close()),
    };
  };

  it("lo usa solo, y avisa de que su precio aún no se conoce", async () => {
    const t = await setup(() => ({}));
    const s = await t.status();
    expect(s).toMatchObject({ analysisModel: "claude-opus-6", planModel: "claude-opus-6", analysisLine: "opus" });
    expect(s.models[0]).toMatchObject({ line: "opus", label: "Opus 6", priceKnown: false });
    expect(s.models[1]).toMatchObject({ line: "sonnet", label: "Sonnet 5.6", priceKnown: true });
    expect((await t.analyze()).json()).toMatchObject({ model: "claude-opus-6" });
    await t.close();
  });

  it("si la API lo rechaza, usa el anterior y no insiste", async () => {
    const t = await setup((p) => {
      if (p.model === "claude-opus-6") throw new Anthropic.BadRequestError(400, {}, "output_config.effort: not supported", new Headers());
      return {};
    });
    const r = await t.analyze();
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ model: "claude-opus-5-6" });
    expect((await t.status()).analysisModel).toBe("claude-opus-5-6");
    const n = t.calls.length;
    await t.analyze();
    expect(t.calls.slice(n).map((c) => c.model)).toEqual(["claude-opus-5-6"]);
    await t.close();
  });

  it("si la salida no cumple el esquema, la descarta, la cuenta y reintenta sin salida estructurada", async () => {
    const t = await setup((p) => (p.output_config?.format ? { stop: "schema_enforcement_failed", text: '{"summary":"cor' } : {}));
    const r = await t.analyze();
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ summary: "S" });
    expect(t.calls).toHaveLength(2);
    expect((await t.status()).month.calls).toBe(2);
    await t.close();
  });
});
