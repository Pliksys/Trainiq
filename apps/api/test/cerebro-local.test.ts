import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, isoWeekLabel, startOfWeek, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { Cipher } from "../src/crypto.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { AiService } from "../src/services/ai.js";
import { CerebroService } from "../src/services/cerebro.js";

type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
const TODAY = today("Europe/Madrid");
const NEXT = addDays(startOfWeek(TODAY), 7);
const calls: Params[] = [];

/** IA de mentira: crea el cerebro, propone una semana o analiza. */
const fakeCreate = async (p: Params) => {
  calls.push(p);
  const text = JSON.stringify(p.messages);
  const body = text.includes("Crea el cerebro.")
    ? {
        files: [
          { path: "CLAUDE.md", content: "# Cerebro de Ana\n\nNunca dos días seguidos de series." },
          { path: "wiki/objetivos_y_calendario.md", content: "# Objetivos\n\n- 10K en 45 min (A)" },
          { path: "../fuera.md", content: "no" },
        ],
      }
    : text.includes("Propón la semana")
      ? {
          title: "Semana de base",
          summary: "Rodajes suaves.",
          review: "La semana pasada, bien.",
          reply: "",
          weekReview: "# Revisión semanal\n\nTodo hecho.",
          blockFile: "# Bloque actual\n\nEstado: {{ESTADO}}\n\n- Martes: rodaje",
          archiveSlug: "Semana de base",
          logEntry: "## [hoy] planificación | Semana nueva\n\n- Bloque actual con la semana nueva.",
          removals: [],
          workouts: [{ date: addDays(NEXT, 1), sport: "run", title: "Rodaje", description: "Suave", durationMin: 45, distanceKm: 8, tss: 40, primaryMetric: "pace", items: [] }],
        }
      : { summary: "s", body: "b", coachNote: "" };
  return {
    id: "m",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(body) }],
    usage: { input_tokens: 100, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  } as unknown as Anthropic.Beta.Messages.BetaMessage;
};

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let tokenA = "";
let tokenB = "";
let mcpToken = "";

const req = async (token: string, method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const mcp = async (name: string, args: Record<string, unknown>) => {
  const res = await app.inject({
    method: "POST",
    url: "/mcp",
    headers: { authorization: `Bearer ${mcpToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  return res.json().result;
};
const until = async (fn: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("no terminó");
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  const cerebro = new CerebroService({ cipher: new Cipher("k".repeat(40)) });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), ai: new AiService({ create: fakeCreate, cerebro, serverKeyUsers: ["ana@x.es", "bea@x.es"] }), cerebro, allowSignup: true });
  tokenA = (await req("", "POST", "/api/auth/register", { email: "ana@x.es", password: "supersecreta", name: "Ana" })).body.token;
  tokenB = (await req("", "POST", "/api/auth/register", { email: "bea@x.es", password: "supersecreta", name: "Bea" })).body.token;
  mcpToken = (await req(tokenA, "POST", "/api/tokens", { name: "Claude" })).body.token;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Cerebro en Trainiq", () => {
  it("se crea con la plantilla y se ve en Seguimiento como cualquier cerebro", async () => {
    expect((await req(tokenA, "GET", "/api/cerebro")).body).toMatchObject({ available: true, connection: null });
    const r = await req(tokenA, "POST", "/api/cerebro/create", { useAi: false, answers: { goals: "10K en 45 min", health: "Fascitis en 2025" } });
    expect(r.status).toBe(202);
    const st = (await req(tokenA, "GET", "/api/cerebro")).body;
    expect(st.connection).toMatchObject({ kind: "trainiq", repo: "Trainiq" });
    const o = (await req(tokenA, "GET", "/api/cerebro/overview")).body;
    expect(o.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(["CLAUDE.md", "wiki/objetivos_y_calendario.md", "operaciones/bloques/bloque_actual.md"]));
    expect(o.sections.find((s: { key: string }) => s.key === "goals").content).toContain("10K en 45 min");
    expect((await req(tokenA, "POST", "/api/cerebro/create", { useAi: false })).status).toBe(409);
  });

  it("se edita, guarda historial y se restaura", async () => {
    const path = "wiki/decisiones_vigentes.md";
    expect((await req(tokenA, "PUT", "/api/cerebro/files", { path, content: "# Decisiones\n\n- Sin series los lunes", message: "Primera decisión" })).body).toMatchObject({ changed: true });
    expect((await req(tokenA, "GET", `/api/cerebro/file?path=${path}`)).body.content).toContain("Sin series");
    const h = (await req(tokenA, "GET", `/api/cerebro/history?path=${path}`)).body;
    expect(h.map((v: { author: string; message: string }) => v.message)).toEqual(["Primera decisión", "Creación del cerebro"]);
    expect((await req(tokenA, "POST", `/api/cerebro/versions/${h[1].id}/restore`)).status).toBe(200);
    expect((await req(tokenA, "GET", `/api/cerebro/file?path=${path}`)).body.content).not.toContain("Sin series");
    expect((await req(tokenA, "PUT", "/api/cerebro/files", { path: "../secreto.md", content: "x" })).status).toBe(400);
    // Cada atleta ve solo su cerebro.
    expect((await req(tokenB, "GET", "/api/cerebro")).body.connection).toBeNull();
    expect((await req(tokenB, "GET", `/api/cerebro/file?path=${path}`)).status).toBeGreaterThanOrEqual(400);
  });

  it("Claude lo lee y lo escribe por el MCP, y queda en el historial", async () => {
    const files = JSON.parse((await mcp("list_cerebro_files", {})).content[0].text);
    expect(JSON.stringify(files)).toContain("CLAUDE.md");
    const w = await mcp("write_cerebro_file", { path: "operaciones/semanas/2026-S50.md", content: "# Revisión S50", message: "Revisión semanal" });
    expect(w.isError).toBeFalsy();
    const h = (await req(tokenA, "GET", "/api/cerebro/history")).body;
    expect(h[0]).toMatchObject({ path: "operaciones/semanas/2026-S50.md", author: "claude", message: "Revisión semanal" });
  });

  it("la IA lo usa de contexto y el planificador guarda la semana directamente", async () => {
    await req(tokenA, "POST", "/api/ai/analysis", { kind: "form" });
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain("10K en 45 min");
    const prep = (await req(tokenA, "GET", "/api/ai/plans/prep")).body;
    expect(prep.cerebro).toMatchObject({ kind: "trainiq" });
    const start = await req(tokenA, "POST", "/api/ai/plans", {});
    let plan = start.body;
    await until(async () => (plan = (await req(tokenA, "GET", `/api/ai/plans/${start.body.id}`)).body).status !== "generating");
    const r = await req(tokenA, "POST", `/api/ai/plans/${plan.id}/apply`, { indexes: [0], saveToCerebro: true });
    expect(r.body.cerebro).toMatchObject({ kind: "trainiq", saved: true, prUrl: null, error: null });
    const closing = isoWeekLabel(addDays(NEXT, -7));
    // Cierre de la semana pasada, bloque anterior archivado, bloque nuevo (con la fecha de aplicar) y log.
    expect(r.body.cerebro.written).toEqual([`operaciones/semanas/${closing}.md`, `operaciones/bloques/${closing}_semana_de_base.md`, "operaciones/bloques/bloque_actual.md", "log.md"]);
    const block = (await req(tokenA, "GET", `/api/cerebro/file?path=${prep.cerebro.path}`)).body.content;
    expect(block).toContain("Martes: rodaje");
    expect(block).toContain(`Estado: aplicada por el usuario el ${TODAY}`);
    expect(block).not.toContain("{{ESTADO}}");
    expect((await req(tokenA, "GET", `/api/cerebro/file?path=operaciones/bloques/${closing}_semana_de_base.md`)).status).toBe(200);
    expect((await req(tokenA, "GET", "/api/cerebro/file?path=log.md")).body.content).toContain("## [hoy] planificación | Semana nueva");
    const h = (await req(tokenA, "GET", "/api/cerebro/history")).body;
    expect(h[0]).toMatchObject({ author: "atleta-ia" });
  });

  it("con IA, el asistente lo crea en segundo plano (descartando rutas raras)", async () => {
    const r = await req(tokenB, "POST", "/api/cerebro/create", { useAi: true, answers: { goals: "Maratón" } });
    expect(r.body).toMatchObject({ running: true });
    await until(async () => (await req(tokenB, "GET", "/api/cerebro")).body.connection !== null);
    const o = (await req(tokenB, "GET", "/api/cerebro/overview")).body;
    const paths = o.files.map((f: { path: string }) => f.path);
    expect(paths).toContain("CLAUDE.md");
    expect(paths).not.toContain("../fuera.md");
    // Lo que la IA no escribió viene de la plantilla.
    expect(paths).toContain("wiki/reglas_de_planificacion.md");
    expect((await req(tokenB, "GET", "/api/cerebro/file?path=CLAUDE.md")).body.content).toContain("Nunca dos días seguidos");
    expect((await req(tokenB, "GET", "/api/cerebro/history")).body[0].author).toBe("atleta-ia");
  });

  it("se puede borrar entero", async () => {
    expect((await req(tokenB, "DELETE", "/api/cerebro/local", { confirm: "no" })).status).toBe(400);
    expect((await req(tokenB, "DELETE", "/api/cerebro/local", { confirm: "BORRAR" })).status).toBe(204);
    expect((await req(tokenB, "GET", "/api/cerebro")).body.connection).toBeNull();
  });
});
