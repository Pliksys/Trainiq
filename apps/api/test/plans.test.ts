import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, isoWeekLabel, startOfWeek, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { Cipher } from "../src/crypto.js";
import { AiService } from "../src/services/ai.js";
import { CerebroService } from "../src/services/cerebro.js";
import { seedExercises } from "../src/services/exercises.js";
import { launchWaitingPlans } from "../src/services/aiPlans.js";
import type { TrainerPlanService } from "../src/services/trainerplan.js";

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
  reply: "",
  weekReview: "# Revisión semanal\n\nSe cumplió al 90 %.",
  blockFile: "# Bloque actual\n\nEstado: {{ESTADO}}\n\n## Plan\n- Martes: rodaje con 4×1 km",
  archiveSlug: "semana anterior",
  logEntry: "## [hoy] planificación | Semana de descarga",
  removals: [] as { workoutId: string; reason: string }[],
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
    {
      date: addDays(NEXT, 2),
      sport: "strength",
      title: "Fuerza ligera",
      description: "Mantenimiento",
      durationMin: 35,
      distanceKm: null,
      tss: 20,
      primaryMetric: null,
      items: [],
      // Con el constructor: ejercicios del catálogo (uno que no existe se descarta).
      exercises: [
        { exerciseId: "goblet-squat", sets: "2x10 @16kg desc90", notes: "Controlado", group: "" },
        { exerciseId: "no-existe", sets: "3x10 rir2", notes: "", group: "" },
        { exerciseId: "wall-sit", sets: "1x45s", notes: "", group: "" },
      ],
    },
    { date: addDays(NEXT, 12), sport: "bike", title: "Fuera de la semana", description: "", durationMin: 60, distanceKm: null, tss: 50, primaryMetric: "power", items: [] },
  ],
};

/** Para un test: la propuesta según los datos que recibe la IA (lo ya planificado, con su id). */
let planFor: ((data: { targetWeek: { alreadyPlanned: { id: string; title: string }[] } }, text: string) => unknown) | null = null;

/** La API rechaza el esquema como salida estructurada (como con «The compiled grammar is too large»). */
let grammarFail = false;

const fakeCreate = async (p: Params) => {
  calls.push(p);
  if (fail) throw new Error("se cayó");
  if (grammarFail && p.output_config?.format) {
    throw new Anthropic.BadRequestError(400, { type: "error", error: { type: "invalid_request_error", message: "The compiled grammar is too large" } }, "The compiled grammar is too large, which would cause performance issues.", new Headers());
  }
  const text = (p.messages[0]!.content as { type: string; text: string }[]).map((b) => b.text).join("\n");
  if (planFor && (text.includes("Propón la semana") || text.includes("Ajusta la propuesta"))) {
    const data = JSON.parse(/<datos_trainiq>\n([\s\S]*?)\n<\/datos_trainiq>/.exec(text)![1]!);
    return {
      id: "m",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify(planFor(data, text)) }],
      usage: { input_tokens: 5000, output_tokens: 3000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    } as unknown as Anthropic.Beta.Messages.BetaMessage;
  }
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

/** TrainerPlan de mentira: null = sin conectar; [] = la entrenadora aún no ha publicado. */
let tpPlan: { date: string; sport: string; title: string }[] | null = null;
const tpStub = { planFor: async () => tpPlan } as unknown as TrainerPlanService;
let aiSvc: AiService;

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
  await seedExercises(handle.db);
  const cerebro = new CerebroService({ cipher: new Cipher("k".repeat(40)), fetch: ghFetch });
  aiSvc = new AiService({ create: fakeCreate, cerebro });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), ai: aiSvc, cerebro, trainerplan: tpStub });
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
    expect(r.body).toMatchObject({ weekStart: NEXT, thisWeek: startOfWeek(TODAY), nextWeek: NEXT, sports: ["run", "bike", "swim", "strength", "mobility"], trainerplan: null, cerebro: null });
    await req("PATCH", "/api/me", { athleteType: "runner" });
    expect((await req("GET", "/api/ai/plans/prep")).body.sports).toEqual(["run", "strength", "mobility"]);
    await req("PATCH", "/api/me", { athleteType: "triathlete" });
  });

  it("prepara la propuesta de la semana que viene en segundo plano", async () => {
    const list = await req("GET", "/api/ai/plans");
    // Por defecto se propone esta semana (el domingo, la siguiente).
    const isSunday = TODAY === addDays(startOfWeek(TODAY), 6);
    expect(list.body).toEqual({ nextWeekStart: NEXT, defaultWeekStart: isSunday ? NEXT : startOfWeek(TODAY), plans: [] });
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
    // La fuerza va con el constructor: solo los ejercicios que existen, con sus series.
    const gym = p.content.workouts[1];
    expect(gym.structure).toBeNull();
    expect(gym.strength.blocks.map((b: { exercises: { exerciseId: string }[] }) => b.exercises.map((e) => e.exerciseId))).toEqual([["goblet-squat"], ["wall-sit"]]);
    expect(gym.strength.blocks[0].exercises[0]).toMatchObject({ name: "Sentadilla goblet", notes: "Controlado", sets: [{ reps: 10, load: { type: "kg", value: 16 }, restS: 90 }, { reps: 10 }] });
    expect(gym.strength.blocks[1].exercises[0].sets[0]).toMatchObject({ durationS: 45 });
    expect(gym.plannedDurationS).toBeGreaterThan(0);
    // Forma prevista el día de la media (evento B de la semana).
    expect(p.content.formAt).toMatchObject({ date: addDays(NEXT, 6), event: "Media de Aspe" });
    // La petición lleva la disponibilidad, la nota y lo ya planificado, con esfuerzo alto.
    const sent = JSON.stringify(calls.at(-1)!.messages);
    expect(sent).toContain("Llegar fresco a Aspe");
    expect(sent).toContain("Natación con el equipo");
    expect(calls.at(-1)!.output_config).toMatchObject({ effort: "high" });
  });

  it("si la API no admite el esquema, se pide por instrucciones y se valida aquí", async () => {
    grammarFail = true;
    const n = calls.length;
    const p = await waitPlan((await req("POST", "/api/ai/plans", { weekStart: NEXT })).body.id);
    grammarFail = false;
    expect(p.status).toBe("proposed");
    expect(p.content.title).toBe("Semana de descarga");
    // Primero con salida estructurada (rechazada); después sin ella y con el esquema en el mensaje.
    const tries = calls.slice(n).filter((c) => JSON.stringify(c.messages).includes("Propón la semana"));
    expect(tries.map((c) => !!c.output_config?.format)).toEqual([true, false]);
    expect(JSON.stringify(tries[1]!.messages)).toContain("Responde SOLO con un objeto JSON");
    await req("POST", `/api/ai/plans/${p.id}/discard`);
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
    expect(prep.cerebro).toMatchObject({ connected: true, path: "operaciones/bloques/bloque_actual.md" });
    const start = await req("POST", "/api/ai/plans", { respectExisting: true });
    const p = await waitPlan(start.body.id);
    expect(p.status).toBe("proposed");
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain("No más de 2 series a la semana.");
    expect(p.content).toMatchObject({ review: "La semana anterior se cumplió al 90 %.", cerebro: { path: prep.cerebro.path } });
    const r = await req("POST", `/api/ai/plans/${p.id}/apply`, { indexes: [1], saveToCerebro: true });
    expect(r.body.cerebro).toMatchObject({ path: prep.cerebro.path, prUrl: "https://github.com/ana/cerebro/pull/7", error: null });
    // Un solo PR con el cierre de la semana pasada, el bloque actual y el log.
    const puts = gh.filter((g) => g.method === "PUT");
    const closing = isoWeekLabel(addDays(NEXT, -7));
    expect(puts.map((g) => g.path)).toEqual([`/repos/ana/cerebro/contents/operaciones/semanas/${closing}.md`, `/repos/ana/cerebro/contents/${prep.cerebro.path}`, "/repos/ana/cerebro/contents/log.md"]);
    const block = Buffer.from((puts[1]!.body as { content: string }).content, "base64").toString("utf8");
    expect(block).toContain("rodaje con 4×1 km");
    expect(block).toMatch(/Estado: aplicada por el usuario el \d{4}-\d{2}-\d{2}/);
    // Lo que no se aplicó queda anotado en el bloque.
    expect(block).toContain("No se pasó al calendario: Rodaje con 4×1 km");
    expect(gh.filter((g) => g.method === "POST" && g.path.endsWith("/pulls"))).toHaveLength(1);
    expect(gh.some((g) => g.method === "POST" && g.path.endsWith("/pulls"))).toBe(true);
    expect((await req("GET", `/api/ai/plans/${p.id}`)).body.content.cerebro.prUrl).toBe("https://github.com/ana/cerebro/pull/7");
  });
});

describe("Cambiar lo ya planificado, ajustar y afinar con Claude", () => {
  let planId = "";
  let tpLike = "";
  let keep = "";
  const mcp = async (name: string, args: Record<string, unknown>) => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const r = res.json().result;
    return { error: !!r.isError, data: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
  };
  const W = addDays(NEXT, 7); // otra semana, limpia

  it("quita y sustituye lo ya planificado, solo lo que marca el atleta", async () => {
    await req("DELETE", "/api/cerebro");
    tpLike = (await req("POST", "/api/workouts", { date: addDays(W, 1), sport: "run", title: "Calidad 3×5'", plannedDurationS: 3000, plannedTss: 55 })).body.id;
    keep = (await req("POST", "/api/workouts", { date: addDays(W, 3), sport: "run", title: "Calidad 4'+6'", plannedDurationS: 2900, plannedTss: 53 })).body.id;
    const sat = (await req("POST", "/api/workouts", { date: addDays(W, 5), sport: "bike", title: "Grupeta", plannedDurationS: 7800, plannedTss: 139 })).body.id;
    planFor = (data, text) => {
      const byTitle = (t: string) => data.targetWeek.alreadyPlanned.find((w) => w.title === t)!.id;
      const adjusting = text.includes("Ajusta la propuesta");
      return {
        ...plan,
        reply: adjusting ? "Hecho: natación suave el lunes." : "",
        removals: [
          { workoutId: byTitle("Calidad 3×5'"), reason: "Semana de descarga" },
          { workoutId: byTitle("Grupeta"), reason: "Descanso total el sábado" },
          { workoutId: "00000000-0000-4000-8000-000000000000", reason: "No existe" },
        ],
        workouts: [
          ...(adjusting ? [{ date: W, sport: "swim", title: "Natación suave", description: "", durationMin: 40, distanceKm: 1.6, tss: 25, primaryMetric: null, items: [], exercises: [], replacesId: "" }] : []),
          { date: addDays(W, 3), sport: "run", title: "Calidad corta 4×1'", description: "Versión mínima", durationMin: 40, distanceKm: 7, tss: 35, primaryMetric: null, items: [], exercises: [], replacesId: byTitle("Calidad 4'+6'") },
        ],
      };
    };
    const p = await waitPlan((await req("POST", "/api/ai/plans", { weekStart: W })).body.id);
    planId = p.id;
    expect(p.content.removals.map((r: { workoutId: string }) => r.workoutId)).toEqual([tpLike, sat]);
    expect(p.content.workouts[0]).toMatchObject({ title: "Calidad corta 4×1'", replaces: { id: keep, title: "Calidad 4'+6'" } });
    // La forma prevista ya no cuenta lo que se quita ni lo sustituido.
    expect(p.content.formAt).toBeTruthy();
  });

  it("se ajusta con lo que dice el atleta: otra vuelta con la conversación", async () => {
    const r = await req("POST", `/api/ai/plans/${planId}/revise`, { message: "¿Por qué no natación el lunes?" });
    expect(r.status).toBe(202);
    expect(r.body.status).toBe("generating");
    const p = await waitPlan(planId);
    expect(p.status).toBe("proposed");
    expect(p.content.reply).toBe("Hecho: natación suave el lunes.");
    expect(p.content.workouts.map((w: { title: string }) => w.title)).toEqual(["Natación suave", "Calidad corta 4×1'"]);
    expect(p.options.revisions).toEqual([expect.objectContaining({ message: "¿Por qué no natación el lunes?", reply: "Hecho: natación suave el lunes." })]);
    const sent = JSON.stringify(calls.at(-1)!.messages);
    expect(sent).toContain("propuesta_actual");
    expect(sent).toContain("¿Por qué no natación el lunes?");
  });

  it("Claude la lee y la cambia por el conector, sin aplicarla", async () => {
    const got = await mcp("get_ai_plan", {});
    expect(got.data).toMatchObject({ id: planId, status: "proposed" });
    expect(got.data.proposal.workouts).toHaveLength(2);
    expect(got.data.alreadyPlanned.map((w: { title: string }) => w.title)).toEqual(expect.arrayContaining(["Calidad 3×5'", "Grupeta"]));
    const upd = await mcp("update_ai_plan", {
      id: planId,
      workouts: [
        ...got.data.proposal.workouts,
        { date: addDays(W, 2), sport: "bike", title: "Bici suave por la calle", durationMin: 60, tss: 40, replacesId: null },
        { date: addDays(W, -3), sport: "run", title: "Del pasado", durationMin: 30, tss: 20 },
      ],
      removals: [{ workoutId: tpLike, reason: "Descarga" }],
      reply: "Bici por la calle el miércoles; el sábado se queda la grupeta.",
    });
    expect(upd.error).toBe(false);
    expect(upd.data).toMatchObject({ workouts: 3, removals: 1, dropped: 1 });
    const p = (await req("GET", `/api/ai/plans/${planId}`)).body;
    expect(p.status).toBe("proposed");
    expect(p.content.reply).toBe("Bici por la calle el miércoles; el sábado se queda la grupeta.");
    expect(p.content.removals).toHaveLength(1);
    // Nada aplicado aún.
    const cal = await req("GET", `/api/calendar?from=${W}&to=${addDays(W, 6)}`);
    expect(cal.body.days.flatMap((d: { workouts: { title: string }[] }) => d.workouts.map((w) => w.title)).sort()).toEqual(["Calidad 3×5'", "Calidad 4'+6'", "Grupeta"]);
    const tools = (
      await app.inject({
        method: "POST",
        url: "/mcp",
        headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
        payload: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      })
    ).json().result.tools as { name: string; annotations: Record<string, boolean> }[];
    expect(tools.find((t) => t.name === "get_ai_plan")!.annotations.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "update_ai_plan")!.annotations.destructiveHint).toBe(false);
  });

  it("al aplicar: crea, modifica en su sitio y quita lo marcado", async () => {
    const r = await req("POST", `/api/ai/plans/${planId}/apply`, { indexes: [0, 1, 2], removals: [0] });
    expect(r.body).toMatchObject({ created: 2, replaced: 1, removed: 1 });
    const cal = await req("GET", `/api/calendar?from=${W}&to=${addDays(W, 6)}`);
    const ws = cal.body.days.flatMap((d: { workouts: { id: string; title: string }[] }) => d.workouts);
    expect(ws.map((w: { title: string }) => w.title).sort()).toEqual(["Bici suave por la calle", "Calidad corta 4×1'", "Grupeta", "Natación suave"]);
    // La sustitución conserva el id (si venía de TrainerPlan, sigue enlazada).
    expect(ws.find((w: { title: string }) => w.title === "Calidad corta 4×1'").id).toBe(keep);
    expect(ws.some((w: { id: string }) => w.id === tpLike)).toBe(false);
    planFor = null;
  });
});

describe("Planificar al llegar TrainerPlan", () => {
  const W = addDays(NEXT, 7);
  const deps = (sent: unknown[]) => ({ trainerplan: tpStub, notify: async (_: unknown, m: unknown) => void sent.push(m) });

  it("sin TrainerPlan conectado no se puede esperar", async () => {
    tpPlan = null;
    const r = await req("POST", "/api/ai/plans", { weekStart: W, waitForTrainerplan: true });
    expect(r.status).toBe(400);
  });

  it("espera sin llamar a la IA y se prepara sola cuando la entrenadora publica", async () => {
    tpPlan = [];
    const before = calls.length;
    const r = await req("POST", "/api/ai/plans", { weekStart: W, note: "Duatlón el domingo", waitForTrainerplan: true });
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ status: "waiting", weekStart: W });
    const id = r.body.id as string;
    const sent: unknown[] = [];
    // Aún no ha publicado: sigue esperando.
    expect(await launchWaitingPlans(handle.db, aiSvc, deps(sent))).toBe(0);
    expect((await req("GET", `/api/ai/plans/${id}`)).body.status).toBe("waiting");
    expect(calls.length).toBe(before);
    // Publica: se lanza una sola vez y avisa al móvil.
    tpPlan = [{ date: addDays(W, 1), sport: "run", title: "Series" }];
    expect(await launchWaitingPlans(handle.db, aiSvc, deps(sent))).toBe(1);
    expect(await launchWaitingPlans(handle.db, aiSvc, deps(sent))).toBe(0);
    const p = await waitPlan(id);
    expect(p.status).toBe("proposed");
    expect(p.options.note).toBe("Duatlón el domingo");
    expect(calls.length).toBe(before + 1);
    await new Promise((x) => setTimeout(x, 20));
    expect(sent).toEqual([expect.objectContaining({ title: "✦ Propuesta de la semana lista", data: { url: "/coach?t=planificar" } })]);
    await req("POST", `/api/ai/plans/${id}/discard`);
  });

  it("si ya ha publicado se prepara ya, y preparar ya sustituye a la que esperaba", async () => {
    tpPlan = [{ date: addDays(W, 1), sport: "run", title: "Series" }];
    const now = await req("POST", "/api/ai/plans", { weekStart: W, waitForTrainerplan: true });
    expect(now.body.status).toBe("generating");
    await waitPlan(now.body.id);
    await req("POST", `/api/ai/plans/${now.body.id}/discard`);
    tpPlan = [];
    const waiting = await req("POST", "/api/ai/plans", { weekStart: W, waitForTrainerplan: true });
    expect(waiting.body.status).toBe("waiting");
    const again = await req("POST", "/api/ai/plans", { weekStart: W });
    expect(again.body.status).toBe("generating");
    expect((await req("GET", `/api/ai/plans/${waiting.body.id}`)).body.status).toBe("discarded");
    await waitPlan(again.body.id);
    tpPlan = null;
  });
});
