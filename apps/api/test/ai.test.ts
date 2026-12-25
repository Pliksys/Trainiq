import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "@trainiq/core";
import { and, eq } from "drizzle-orm";
import { buildApp } from "../src/app.js";
import { aiAnalyses } from "../src/db/schema.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { AiService } from "../src/services/ai.js";
import { buildDailyEmail } from "../src/services/email.js";
import { importedMessages } from "../src/services/push.js";

type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

const calls: Params[] = [];
let reply: { stop_reason?: string; text?: string } = {};
const fakeCreate = async (p: Params) => {
  calls.push(p);
  const kind = /tipo=\\?"(\w+)/.exec(JSON.stringify(p.messages))?.[1] ?? "?";
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: p.model,
    stop_reason: reply.stop_reason ?? "end_turn",
    content: [{ type: "text", text: reply.text ?? JSON.stringify({ summary: `Resumen ${kind}`, body: `Análisis de ${kind}.`, coachNote: kind === "activity" ? "Nota" : "" }) }],
    usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 },
  } as unknown as Anthropic.Beta.Messages.BetaMessage;
};

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
const TODAY = today("Europe/Madrid");

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), ai: new AiService({ create: fakeCreate, dailyLimit: 6 }) });
  token = (await req("POST", "/api/auth/register", { email: "ia@x.es", password: "supersecreta", name: "Ia" })).body.token;
  await req("PATCH", "/api/me", { ftp: 250, lthr: 165 });
  await req("POST", "/api/workouts", { date: TODAY, sport: "bike", title: "Rodaje Z2", plannedDurationS: 3600, plannedTss: 60 });
  await req("POST", "/api/events", { date: addDays(TODAY, 10), name: "Media de prueba", type: "race", priority: "B", sport: "run" });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Forma y semana (sin IA)", () => {
  it("la forma trae estado, frase, proyección al evento y leyenda de recuperación", async () => {
    const r = await req("GET", "/api/form");
    expect(r.status).toBe(200);
    expect(r.body.form).toMatchObject({ status: expect.any(String), summary: expect.stringContaining("Fitness") });
    expect(r.body.events[0]).toMatchObject({ name: "Media de prueba", daysToGo: 10 });
    expect(r.body.events[0].projected).not.toBeNull();
    expect(r.body.events[0].outlook.text).toContain("Llegarías");
    expect(r.body.pmc.at(-1).date >= addDays(TODAY, 10)).toBe(true);
  });

  it("la semana trae lo planificado por día", async () => {
    const r = await req("GET", "/api/week");
    expect(r.status).toBe(200);
    expect(r.body.days).toHaveLength(7);
    expect(r.body.days.flatMap((d: { workouts: { title: string }[] }) => d.workouts.map((w) => w.title))).toContain("Rodaje Z2");
    expect(r.body.totals.plannedTss).toBe(60);
  });
});

describe("Atleta IA", () => {
  it("genera el análisis de la forma, lo guarda y no lo rehace si los datos no cambian", async () => {
    expect((await req("GET", "/api/ai/analysis?kind=form")).body).toEqual({ analysis: null, stale: true });
    const g = await req("POST", "/api/ai/analysis", { kind: "form" });
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ kind: "form", ref: TODAY, summary: "Resumen form", body: "Análisis de form.", model: "claude-opus-5-6" });
    // Petición: Opus 5.5, salida JSON, esfuerzo medio, reserva ante rechazos y caché del sistema.
    const p = calls.at(-1)!;
    expect(p.model).toBe("claude-opus-5-6");
    expect(p.output_config).toMatchObject({ effort: "medium", format: { type: "json_schema" } });
    expect(p.fallbacks).toBe("default");
    expect(JSON.stringify(p.system)).toContain("ephemeral");

    expect((await req("GET", "/api/ai/analysis?kind=form")).body.stale).toBe(false);
    const n = calls.length;
    await req("POST", "/api/ai/analysis", { kind: "form" });
    expect(calls.length).toBe(n); // mismo análisis, sin gastar
    await req("POST", "/api/ai/analysis", { kind: "form", force: true });
    expect(calls.length).toBe(n + 1);
  });

  it("si cambian los datos, el análisis guardado sale desfasado", async () => {
    await req("POST", "/api/workouts", { date: addDays(TODAY, 1), sport: "run", title: "Series", plannedDurationS: 2700, plannedTss: 55 });
    await req("POST", "/api/events", { date: addDays(TODAY, 20), name: "Cross", type: "race", priority: "C", sport: "run" });
    expect((await req("GET", "/api/ai/analysis?kind=form")).body.stale).toBe(true);
  });

  it("analiza la semana y una actividad, con su nota para la entrenadora", async () => {
    const w = await req("POST", "/api/ai/analysis", { kind: "week" });
    expect(w.body.summary).toBe("Resumen week");
    const act = (await req("POST", "/api/activities", { sport: "run", startTime: new Date(`${TODAY}T08:00:00+01:00`).toISOString(), durationS: 3000, distanceM: 10000, avgHr: 150 })).body.activity;
    const a = await req("POST", "/api/ai/analysis", { kind: "activity", ref: act.id });
    expect(a.body).toMatchObject({ summary: "Resumen activity", coachNote: "Nota" });
    expect(JSON.stringify(calls.at(-1)!.messages)).toContain('distanceM\\":10000');
    expect((await req("POST", "/api/ai/analysis", { kind: "activity", ref: "no-es-un-id" })).status).toBe(400);

    // El de la actividad no caduca porque cambie lo de alrededor (eventos, plan, el día)…
    await req("POST", "/api/events", { date: addDays(TODAY, 30), name: "10K nueva", type: "race", priority: "A", sport: "run" });
    await req("POST", "/api/workouts", { date: addDays(TODAY, 2), sport: "bike", title: "Rodillo", plannedDurationS: 3600, plannedTss: 50 });
    expect((await req("GET", `/api/ai/analysis?kind=activity&ref=${act.id}`)).body.stale).toBe(false);
    // …sino si cambia la propia actividad.
    await req("PATCH", `/api/activities/${act.id}`, { rpe: 7 });
    expect((await req("GET", `/api/ai/analysis?kind=activity&ref=${act.id}`)).body.stale).toBe(true);
  });

  it("los análisis guardados con el hash antiguo se dan por buenos sin rehacerlos", async () => {
    const where = and(eq(aiAnalyses.kind, "week"));
    await handle.db.update(aiAnalyses).set({ inputHash: "hash-antiguo-con-la-fecha" }).where(where);
    const n = calls.length;
    expect((await req("GET", "/api/ai/analysis?kind=week")).body.stale).toBe(false);
    const [row] = await handle.db.select().from(aiAnalyses).where(where);
    expect(row!.inputHash.startsWith("v3:")).toBe(true);
    await req("POST", "/api/ai/analysis", { kind: "week" });
    expect(calls.length).toBe(n);
  });

  it("cuenta el consumo, respeta el límite diario y se puede apagar", async () => {
    const st = (await req("GET", "/api/ai")).body;
    expect(st).toMatchObject({ available: true, enabled: true, model: "claude-opus-5-6", dailyLimit: 6 });
    expect(st.month.calls).toBe(4);
    expect(st.month.costUsd).toBeGreaterThan(0);
    await req("POST", "/api/ai/analysis", { kind: "form", force: true });
    await req("POST", "/api/ai/analysis", { kind: "form", force: true });
    const over = await req("POST", "/api/ai/analysis", { kind: "form", force: true });
    expect(over.status).toBe(429);

    expect((await req("PUT", "/api/ai", { enabled: false })).body.enabled).toBe(false);
    expect((await req("POST", "/api/ai/analysis", { kind: "week", force: true })).status).toBe(409);
    await req("PUT", "/api/ai", { enabled: true });
  });

  it("sin clave de API sale como no disponible", async () => {
    const other = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40) });
    const res = await other.inject({ method: "GET", url: "/api/ai", headers: { authorization: `Bearer ${token}` } });
    expect(res.json().available).toBe(false);
    const gen = await other.inject({ method: "POST", url: "/api/ai/analysis", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, payload: JSON.stringify({ kind: "week", force: true }) });
    expect(gen.statusCode).toBe(503);
    await other.close();
  });

  it("un rechazo del modelo da un error claro", async () => {
    const svc = new AiService({ create: fakeCreate });
    const ctx = { db: handle.db, userId: (await req("GET", "/api/me")).body.id };
    reply = { stop_reason: "refusal", text: "" };
    expect(await svc.tryGenerate(ctx, "daily", TODAY)).toBeNull();
    reply = {};
    const ok = await svc.tryGenerate(ctx, "daily", TODAY);
    expect(ok?.body).toBe("Análisis de daily.");
  });
});

describe("Errores de la API", () => {
  const bad = (msg: string) => new Anthropic.BadRequestError(400, { type: "error", error: { type: "invalid_request_error", message: msg } }, msg, new Headers());

  it("si la API rechaza los fallbacks, reintenta sin ellos", async () => {
    const seen: Params[] = [];
    const svc = new AiService({
      create: async (p) => {
        seen.push(p);
        if (p.fallbacks) throw bad("fallbacks: not supported");
        return fakeCreate(p);
      },
    });
    const ctx = { db: handle.db, userId: (await req("GET", "/api/me")).body.id };
    const r = await svc.generate(ctx, "daily", addDays(TODAY, 1), { force: true });
    expect(r.body).toBe("Análisis de daily.");
    expect(seen).toHaveLength(2);
    expect(seen[1]!.fallbacks).toBeUndefined();
    expect(seen[1]!.betas).toBeUndefined();
  });

  it("si sigue fallando, el mensaje de la API llega a la tarjeta", async () => {
    const svc = new AiService({ create: async () => { throw bad("output_config.format: schema is invalid"); } });
    const ctx = { db: handle.db, userId: (await req("GET", "/api/me")).body.id };
    await expect(svc.generate(ctx, "daily", addDays(TODAY, 2), { force: true })).rejects.toThrow("La IA rechazó la petición: output_config.format: schema is invalid");
  });
});

describe("La IA en el aviso y en el correo", () => {
  it("el aviso de actividad cargada lleva el resumen en una segunda línea", () => {
    const now = new Date();
    const a = { id: "a1", title: "Rodaje", sport: "run" as const, startTime: new Date(now.getTime() - 3600_000), durationS: 3000, distanceM: 10000, tss: 60 };
    const [m] = importedMessages([a], now, new Map([["a1", "Buen rodaje aeróbico"]]));
    expect(m!.body).toBe("Rodaje · 50' · 10,0 km · 60 TSS\n✦ Buen rodaje aeróbico");
  });

  it("el correo diario lleva el consejo de Atleta IA", () => {
    const day = { date: TODAY, workouts: [], activities: [], events: [], notes: [] } as unknown as Parameters<typeof buildDailyEmail>[0];
    const m = buildDailyEmail(day, null, {}, { name: "Ana", dateLabel: "hoy", tip: "Hoy, descanso de verdad." });
    expect(m.text).toContain("✦ Consejo de Atleta IA: Hoy, descanso de verdad.");
    expect(m.html).toContain("Consejo de Atleta IA");
  });
});

describe("IA por usuario", () => {
  it("la clave del servidor es solo del dueño; los demás ponen la suya (cifrada) y eligen modelos", async () => {
    const { Cipher } = await import("../src/crypto.js");
    const db2 = await openDb("pglite:memory");
    const svc = new AiService({ create: fakeCreate, cipher: new Cipher("c".repeat(40)) });
    const app2 = await buildApp({ db: db2.db, jwtSecret: "y".repeat(40), ai: svc, allowSignup: true });
    const call = async (t: string, method: string, url: string, body?: unknown) => {
      const res = await app2.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${t}`, ...(body ? { "content-type": "application/json" } : {}) }, payload: body ? JSON.stringify(body) : undefined });
      return { status: res.statusCode, body: res.body ? res.json() : null };
    };
    const owner = (await call("", "POST", "/api/auth/register", { email: "dueno@x.es", password: "supersecreta", name: "Dueño" })).body.token;
    const other = (await call("", "POST", "/api/auth/register", { email: "cunada@x.es", password: "supersecreta", name: "Cuñada" })).body.token;

    expect((await call(owner, "GET", "/api/ai")).body).toMatchObject({ available: true, keySource: "server", hasOwnKey: false });
    const st = (await call(other, "GET", "/api/ai")).body;
    expect(st).toMatchObject({ available: false, keySource: null, needsOwnKey: true });
    const blocked = await call(other, "POST", "/api/ai/analysis", { kind: "form" });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toContain("tu clave");

    expect((await call(other, "PUT", "/api/ai/key", { key: "no-es-una-clave" })).status).toBe(400);
    const ok = await call(other, "PUT", "/api/ai/key", { key: `sk-ant-api03-${"a".repeat(40)}` });
    expect(ok.body).toMatchObject({ available: true, keySource: "own", hasOwnKey: true });
    // La clave nunca sale, ni cifrada.
    expect(JSON.stringify((await call(other, "GET", "/api/me")).body)).not.toContain("aiKeyEnc");

    // Un modelo para analizar y otro para planificar, con su coste mensual estimado.
    const m = await call(other, "PUT", "/api/ai", { analysisModel: "sonnet", planModel: "opus" });
    expect(m.body).toMatchObject({ analysisModel: "claude-sonnet-5-6", planModel: "claude-opus-5-6", analysisLine: "sonnet", planLine: "opus", estimate: { total: 4.76 } });
    // Las apps sin actualizar mandan un modelo concreto: vale como su familia.
    expect((await call(other, "PUT", "/api/ai", { analysisModel: "claude-sonnet-5-5" })).body).toMatchObject({ analysisModel: "claude-sonnet-5-6", analysisLine: "sonnet" });
    await call(other, "POST", "/api/ai/analysis", { kind: "form" });
    expect(calls.at(-1)!.model).toBe("claude-sonnet-5-6");
    expect((await call(other, "GET", "/api/ai")).body.month).toMatchObject({ calls: 1, projectedUsd: expect.any(Number) });
    expect((await call(other, "PUT", "/api/ai", { analysisModel: "gpt-9" })).status).toBe(400);

    expect((await call(other, "DELETE", "/api/ai/key")).body).toMatchObject({ available: false, hasOwnKey: false });
    await app2.close();
    await db2.close();
  });
});

describe("Qué cuenta para rehacer un análisis", () => {
  it("la forma no cambia por lo que Garmin refina durante el día ni por la curva diaria", async () => {
    const { hashInput } = await import("../src/services/ai.js");
    const base = {
      today: "2026-12-13",
      form: { ctl: 72.6, atl: 97.6, tsb: -25.2, status: "x" },
      pmc: [{ date: "2026-12-13", ctl: 72.6 }],
      events: [{ name: "Aspe", date: "2026-12-20", priority: "C", daysToGo: 7, projected: { tsb: -5.4 } }],
      recovery: [{ date: "2026-12-13", sleepSeconds: 17000, sleepScore: 59, hrvLastNight: 40, hrvStatus: "UNBALANCED", restingHr: 48, bodyBatteryHigh: 60 }],
      loadBySport28d: [{ sport: "run", tss: 820.4 }],
      thisWeek: { plannedTss: 414.5, completedTss: 643 },
    };
    const later = {
      ...base,
      today: "2026-12-13",
      form: { ...base.form, ctl: 72.64 },
      pmc: [],
      events: [{ ...base.events[0]!, daysToGo: 6 }],
      recovery: [{ ...base.recovery[0]!, restingHr: 46, bodyBatteryHigh: 75 }],
    };
    expect(JSON.stringify(hashInput("form", later))).toBe(JSON.stringify(hashInput("form", base)));
    const newSleep = { ...base, recovery: [{ ...base.recovery[0]!, sleepSeconds: 25000 }] };
    expect(JSON.stringify(hashInput("form", newSleep))).not.toBe(JSON.stringify(hashInput("form", base)));
    const trained = { ...base, thisWeek: { ...base.thisWeek, completedTss: 700 } };
    expect(JSON.stringify(hashInput("form", trained))).not.toBe(JSON.stringify(hashInput("form", base)));
  });

  it("en una actividad no cuentan el W/kg (peso actual) ni el contexto", async () => {
    const { hashInput } = await import("../src/services/ai.js");
    const a = { today: "2026-12-13", activity: { tss: 80, analysis: { wattsPerKg: 4.03, workKj: 405 } }, planned: null, nextEvents: [{ daysToGo: 7 }] };
    const b = { ...a, today: "2026-12-14", activity: { tss: 80, analysis: { wattsPerKg: 4.1, workKj: 405 } }, nextEvents: [{ daysToGo: 6 }] };
    expect(JSON.stringify(hashInput("activity", b))).toBe(JSON.stringify(hashInput("activity", a)));
  });
});
