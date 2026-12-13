import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, startOfWeek, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { Cipher } from "../src/crypto.js";
import { AiService } from "../src/services/ai.js";
import { CerebroService } from "../src/services/cerebro.js";

type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

const TODAY = today("Europe/Madrid");
const NEXT = addDays(startOfWeek(TODAY), 7);
const calls: Params[] = [];
let fail = false;

/** La IA de mentira devuelve una semana con un rodaje estructurado, fuerza y algo fuera de la semana. */
const plan = {
  title: "Semana de descarga",
  summary: "Bajas la carga para llegar fresco.",
  review: "La semana anterior se cumplió al 90 %.",
  weekFile: "# Semana\n\n## Plan\n- Martes: rodaje con 4×1 km",
  workouts: [
    {
      date: addDays(NEXT, 1),
      sport: "run",
      title: "Rodaje con 4×1 km",
      description: "Ritmo de media en las series.",
      durationMin: 55,
      distanceKm: 10,
      tss: 60,
      primaryMetric: "pace",
      items: [
        { repeat: 1, steps: [], kind: "warmup", name: "Calentamiento", durationSec: 900, distanceM: null, targetMetric: "pace", targetUnit: "pct_threshold_pace", low: 0.75, high: 0.85 },
        {
          repeat: 4,
          kind: "active",
          name: "",
          durationSec: null,
          distanceM: null,
          targetMetric: null,
          targetUnit: null,
          low: null,
          high: null,
          steps: [
            { kind: "active", name: "1 km", durationSec: null, distanceM: 1000, targetMetric: "pace", targetUnit: "pct_threshold_pace", low: 0.97, high: 1.0 },
            { kind: "recovery", name: "Trote", durationSec: 120, distanceM: null, targetMetric: null, targetUnit: null, low: null, high: null },
          ],
        },
        { repeat: 1, steps: [], kind: "cooldown", name: "Vuelta a la calma", durationSec: 600, distanceM: null, targetMetric: "pace", targetUnit: "pct_threshold_pace", low: 0.7, high: 0.8 },
      ],
    },
    { date: addDays(NEXT, 2), sport: "strength", title: "Fuerza ligera", description: "3×10 sentadilla", durationMin: 35, distanceKm: null, tss: 20, primaryMetric: null, items: [] },
    { date: addDays(NEXT, 12), sport: "bike", title: "Fuera de la semana", description: "", durationMin: 60, distanceKm: null, tss: 50, primaryMetric: "power", items: [] },
  ],
};

const fakeCreate = async (p: Params) => {
  calls.push(p);
  if (fail) throw new Error("se cayó");
  const isPlan = JSON.stringify(p.messages).includes("Propón la semana");
  return {
    id: "m",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(isPlan ? plan : { summary: "s", body: "b", coachNote: "" }) }],
    usage: { input_tokens: 5000, output_tokens: 3000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  } as unknown as Anthropic.Beta.Messages.BetaMessage;
};

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let apiToken = "";

const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${auth}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};

const waitPlan = async (id: string) => {
  for (let i = 0; i < 100; i++) {
    const r = await req("GET", `/api/ai/plans/${id}`);
    if (r.body.status !== "generating") return r.body;
    await new Promise((x) => setTimeout(x, 20));
  }
  throw new Error("no terminó");
};

/** GitHub de mentira para el cerebro: lectura del árbol y escritura con rama, archivo y PR. */
const gh: { method: string; path: string; body?: unknown }[] = [];
const ghFetch = (async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  const method = init?.method ?? "GET";
  gh.push({ method, path: u.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const p = u.pathname;
  if (p === "/repos/ana/cerebro") return json(200, { default_branch: "main" });
  if (p === "/repos/ana/cerebro/branches/main") return json(200, {});
  if (p === "/repos/ana/cerebro/git/trees/main") return json(200, { truncated: false, tree: [{ path: "CLAUDE.md", type: "blob", sha: "c1", size: 20 }] });
  if (p === "/repos/ana/cerebro/git/blobs/c1") return new Response("No más de 2 series a la semana.", { status: 200 });
  if (p === "/repos/ana/cerebro/git/ref/heads/main") return json(200, { object: { sha: "base" } });
  if (p === "/repos/ana/cerebro/git/refs" && method === "POST") return json(201, {});
  if (p.startsWith("/repos/ana/cerebro/contents/") && method === "GET") return json(404, {});
  if (p.startsWith("/repos/ana/cerebro/contents/") && method === "PUT") return json(201, {});
  if (p === "/repos/ana/cerebro/pulls" && method === "POST") return json(201, { html_url: "https://github.com/ana/cerebro/pull/7" });
  return json(404, {});
}) as typeof fetch;

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  const cerebro = new CerebroService({ cipher: new Cipher("k".repeat(40)), fetch: ghFetch });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), ai: new AiService({ create: fakeCreate, cerebro }), cerebro });
  token = (await req("POST", "/api/auth/register", { email: "plan@x.es", password: "supersecreta", name: "Plan" })).body.token;
  await req("PATCH", "/api/me", { ftp: 250, lthr: 165, thresholdPace: 270 });
  await req("POST", "/api/workouts", { date: addDays(NEXT, 3), sport: "swim", title: "Natación con el equipo", plannedDurationS: 3000, plannedTss: 50 });
  await req("POST", "/api/events", { date: addDays(NEXT, 6), name: "Media de Aspe", type: "race", priority: "B", sport: "run" });
  apiToken = (await req("POST", "/api/tokens", { name: "Claude" })).body.token;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Coach › Planificar", () => {
  let planId = "";

  it("antes de preparar: semanas, deportes según el tipo de atleta y sin cerebro ni TrainerPlan", async () => {
    const r = await req("GET", "/api/ai/plans/prep");
    expect(r.body).toMatchObject({ weekStart: NEXT, thisWeek: startOfWeek(TODAY), nextWeek: NEXT, sports: ["run", "bike", "swim"], trainerplan: null, cerebro: null });
    await req("PATCH", "/api/me", { athleteType: "runner" });
    expect((await req("GET", "/api/ai/plans/prep")).body.sports).toEqual(["run"]);
    await req("PATCH", "/api/me", { athleteType: "triathlete" });
  });

  it("prepara la propuesta de la semana que viene en segundo plano", async () => {
    const list = await req("GET", "/api/ai/plans");
    expect(list.body).toEqual({ nextWeekStart: NEXT, plans: [] });
    const start = await req("POST", "/api/ai/plans", {
      availability: [{ date: addDays(NEXT, 4), minutes: 0 }],
      note: "Llegar fresco a Aspe",
      respectExisting: true,
      includeStrength: true,
    });
    expect(start.status).toBe(202);
    expect(start.body).toMatchObject({ status: "generating", weekStart: NEXT });
    planId = start.body.id;
    const p = await waitPlan(planId);
    expect(p.status).toBe("proposed");
    expect(p.content.title).toBe("Semana de descarga");
    // Fuera de la semana se descarta; el rodaje lleva estructura con repeticiones.
    expect(p.content.workouts.map((w: { title: string }) => w.title)).toEqual(["Rodaje con 4×1 km", "Fuerza ligera"]);
    const run = p.content.workouts[0];
    expect(run.structure.items[1]).toMatchObject({ type: "repeat", count: 4 });
    expect(run.structure.items[1].steps[0]).toMatchObject({ duration: { type: "distance", meters: 1000 }, target: { unit: "pct_threshold_pace", low: 0.97, high: 1 } });
    expect(p.content.workouts[1].structure).toBeNull();
    // Forma prevista el día de la media (evento B de la semana).
    expect(p.content.formAt).toMatchObject({ date: addDays(NEXT, 6), event: "Media de Aspe" });
    // La petición lleva la disponibilidad, la nota y lo ya planificado, con esfuerzo alto.
    const sent = JSON.stringify(calls.at(-1)!.messages);
    expect(sent).toContain("Llegar fresco a Aspe");
    expect(sent).toContain("Natación con el equipo");
    expect(calls.at(-1)!.output_config).toMatchObject({ effort: "high" });
  });

  it("no deja planificar una semana pasada", async () => {
    expect((await req("POST", "/api/ai/plans", { weekStart: addDays(TODAY, -21) })).status).toBe(400);
  });

  it("aplica solo los marcados y respeta lo ya planificado", async () => {
    const r = await req("POST", `/api/ai/plans/${planId}/apply`, { indexes: [0] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ created: 1, removed: 0 });
    const cal = await req("GET", `/api/calendar?from=${NEXT}&to=${addDays(NEXT, 6)}`);
    const titles = cal.body.days.flatMap((d: { workouts: { title: string }[] }) => d.workouts.map((w) => w.title));
    expect(titles).toEqual(expect.arrayContaining(["Rodaje con 4×1 km", "Natación con el equipo"]));
    expect(titles).not.toContain("Fuerza ligera");
    expect((await req("POST", `/api/ai/plans/${planId}/apply`, { indexes: [1] })).status).toBe(409);
  });

  it("sin respetar lo planificado, al aplicar sustituye lo pendiente de la semana", async () => {
    const start = await req("POST", "/api/ai/plans", { respectExisting: false, includeStrength: true });
    const p = await waitPlan(start.body.id);
    const r = await req("POST", `/api/ai/plans/${p.id}/apply`, { indexes: [0, 1] });
    expect(r.body.removed).toBe(2); // la natación y el rodaje de antes
    const cal = await req("GET", `/api/calendar?from=${NEXT}&to=${addDays(NEXT, 6)}`);
    const titles = cal.body.days.flatMap((d: { workouts: { title: string }[] }) => d.workouts.map((w) => w.title));
    expect(titles.sort()).toEqual(["Fuerza ligera", "Rodaje con 4×1 km"]);
  });

  it("se puede descartar, y un fallo de la IA queda como error", async () => {
    fail = true;
    const start = await req("POST", "/api/ai/plans", {});
    const p = await waitPlan(start.body.id);
    expect(p.status).toBe("error");
    expect(p.error).toBeTruthy();
    fail = false;
    const again = await waitPlan((await req("POST", "/api/ai/plans", {})).body.id);
    expect((await req("POST", `/api/ai/plans/${again.id}/discard`)).body.status).toBe("discarded");
  });

  it("el Claude del atleta lee los análisis y las propuestas por el MCP", async () => {
    await req("POST", "/api/ai/analysis", { kind: "form" });
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_ai_analyses", arguments: {} } }),
    });
    const out = JSON.parse(res.json().result.content[0].text);
    expect(out.form).toMatchObject({ summary: "s", body: "b" });
    expect(out.plans[0]).toMatchObject({ weekStart: NEXT, status: "discarded" });
    expect(out.plans.some((p: { status: string; title?: string }) => p.status === "applied" && p.title === "Semana de descarga")).toBe(true);
    const list = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      payload: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    const tool = list.json().result.tools.find((t: { name: string }) => t.name === "get_ai_analyses");
    expect(tool.annotations.readOnlyHint).toBe(true);
  });
});

describe("Planificar con el cerebro", () => {
  it("lee las reglas del cerebro y guarda la semana con un PR al aplicar", async () => {
    expect((await req("PUT", "/api/cerebro", { repo: "ana/cerebro", token: "github_pat_xxxxxxxxxxxxxxxxxxxx" })).status).toBe(200);
    const prep = (await req("GET", "/api/ai/plans/prep")).body;
    expect(prep.cerebro).toMatchObject({ connected: true, path: expect.stringMatching(/^operaciones\/semanas\/\d{4}-S\d{2}\.md$/) });
    const start = await req("POST", "/api/ai/plans", { respectExisting: true });
    const p = await waitPlan(start.body.id);
    expect(p.status).toBe("proposed");
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain("No más de 2 series a la semana.");
    expect(p.content).toMatchObject({ review: "La semana anterior se cumplió al 90 %.", cerebro: { path: prep.cerebro.path } });
    const r = await req("POST", `/api/ai/plans/${p.id}/apply`, { indexes: [1], saveToCerebro: true });
    expect(r.body.cerebro).toMatchObject({ path: prep.cerebro.path, prUrl: "https://github.com/ana/cerebro/pull/7", error: null });
    const put = gh.find((g) => g.method === "PUT")!;
    expect(put.path).toBe(`/repos/ana/cerebro/contents/${prep.cerebro.path}`);
    expect(Buffer.from((put.body as { content: string }).content, "base64").toString("utf8")).toContain("rodaje con 4×1 km");
    expect(gh.some((g) => g.method === "POST" && g.path.endsWith("/pulls"))).toBe(true);
    expect((await req("GET", `/api/ai/plans/${p.id}`)).body.content.cerebro.prUrl).toBe("https://github.com/ana/cerebro/pull/7");
  });
});
