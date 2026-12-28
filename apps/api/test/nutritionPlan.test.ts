import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { addDays, eachDay, startOfWeek, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { nutritionWeeks, users } from "../src/db/schema.js";
import { AiService } from "../src/services/ai.js";
import { launchWeeklyPlans, preparePlan } from "../src/services/nutritionPlan.js";

const TODAY = today("Europe/Madrid");
/** La semana siguiente: entera por delante sea hoy el día que sea. */
const NEXT = addDays(startOfWeek(TODAY), 7);

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let userId = "";
let calls: any[] = [];
let reply: (() => unknown) | null = null;
const ai = new AiService({
  create: async (p) => {
    calls.push(p);
    const json = reply!();
    return { model: "claude-opus-5-6", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(json) }], usage: { input_tokens: 1, output_tokens: 1 } } as never;
  },
});
const aiWeek = (adjustKcal: number, extra: object = {}) => ({ days: eachDay(NEXT, addDays(NEXT, 6)).map((date) => ({ date, adjustKcal, proteinPerKg: 2, fatPerKg: 1, note: "Día tranquilo" })), summary: "Semana suave.", review: "", reply: "", ...extra });

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const mcp = async (name: string, args: unknown) => {
  const res = await app.inject({
    method: "POST",
    url: "/mcp",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const r = JSON.parse(res.body.startsWith("{") ? res.body : res.body.split("\n").find((l) => l.startsWith("data:"))!.slice(5)).result;
  return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
};
const settled = async () => {
  for (let i = 0; i < 100; i++) {
    const v = (await req("GET", `/api/nutrition/plan?week=${NEXT}`)).body;
    if (v.status !== "generating") return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("no termina");
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true, ai });
  const r = (await req("POST", "/api/auth/register", { email: "a@example.com", password: "supersecreta", name: "A" })).body;
  token = r.token;
  userId = (await handle.db.select().from(users))[0]!.id;
}, 60_000);
afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("plan de nutrición", () => {
  it("pide el peso y un ritmo sensato antes de guardar el objetivo", async () => {
    expect((await req("PUT", "/api/nutrition/goal", { direction: "lose", weeklyKg: 0.3 })).body.error).toMatch(/peso/);
    await req("POST", "/api/weight", { weightKg: 80 });
    expect((await req("PUT", "/api/nutrition/goal", { direction: "lose", weeklyKg: 0.9 })).status).toBe(400);
    expect((await req("POST", "/api/nutrition/plan", { week: NEXT })).body.error).toMatch(/objetivo/);
    const ok = (await req("PUT", "/api/nutrition/goal", { direction: "lose", targetKg: 75, weeklyKg: 0.4 })).body;
    expect(ok).toMatchObject({ status: "none", ai: true, weightKg: 80, goal: { direction: "lose", targetKg: 75 }, days: [] });
  });

  it("la IA propone dentro de los límites y nada cambia hasta aceptar", async () => {
    await req("POST", "/api/workouts", { date: addDays(NEXT, 1), sport: "run", title: "Calidad", plannedDurationS: 3600 });
    reply = () => aiWeek(-3000);
    expect((await req("POST", "/api/nutrition/plan", { week: NEXT })).status).toBe(202);
    const v = await settled();
    expect(v).toMatchObject({ status: "proposed", error: null, plan: { summary: "Semana suave.", review: null } });
    expect(v.days).toHaveLength(7);
    expect(v.expectedKg).toBeGreaterThanOrEqual(-0.4);
    expect(v.days[1]).toMatchObject({ titles: ["Calidad"], trainingKcal: 720, note: "Día tranquilo" });
    expect(v.days[1].goal.kcal - v.days[0].goal.kcal).toBe(720);
    const sent = calls.at(-1).messages[0].content.map((c: any) => c.text).join("\n");
    expect(sent).toContain('"startingPoint"');
    expect((await req("GET", `/api/nutrition/day?date=${NEXT}`)).body.plan).toBeNull();

    expect((await req("POST", "/api/nutrition/plan/accept", { week: NEXT })).body.status).toBe("active");
    const day = (await req("GET", `/api/nutrition/day?date=${NEXT}`)).body;
    expect(day.plan).toMatchObject({ maintenanceKcal: 2400, carried: false });
    expect(day.goal).toEqual(v.days[0].goal);
    expect((await req("GET", `/api/nutrition/range?from=${NEXT}&to=${NEXT}`)).body[0].goal).toEqual(day.goal);
    expect((await req("POST", "/api/nutrition/plan/accept", { week: NEXT })).status).toBe(409);
  });

  it("un cambio pedido lleva el plan actual y deja el aceptado hasta aceptar el nuevo", async () => {
    reply = () => aiWeek(-100, { reply: "Hecho: menos recorte." });
    await req("POST", "/api/nutrition/plan", { week: NEXT, message: "Recorta menos" });
    const v = await settled();
    expect(v).toMatchObject({ status: "proposed", plan: { reply: "Hecho: menos recorte." } });
    expect(v.days[0].before.kcal).toBeLessThan(v.days[0].goal.kcal);
    expect(calls.at(-1).messages[0].content.map((c: any) => c.text).join("\n")).toMatch(/plan_actual[\s\S]*Recorta menos/);
    expect((await req("POST", "/api/nutrition/plan/discard", { week: NEXT })).body.status).toBe("active");
  });

  it("si la IA falla se dice y el plan en marcha sigue", async () => {
    reply = () => {
      throw new Error("se cayó");
    };
    await req("POST", "/api/nutrition/plan", { week: NEXT });
    expect(await settled()).toMatchObject({ status: "active", error: "se cayó" });
  });

  it("la semana siguiente sigue con el último plan, y una carrera A quita el recorte", async () => {
    const later = addDays(NEXT, 7);
    expect((await req("GET", `/api/nutrition/day?date=${later}`)).body.plan).toMatchObject({ carried: true });
    await req("POST", "/api/events", { date: addDays(later, 6), name: "Media", type: "race", priority: "A", sport: "run" });
    expect((await req("GET", `/api/nutrition/day?date=${later}`)).body.plan).toMatchObject({ adjustKcal: 0, protected: true });
  });

  it("sin IA reparte Trainiq, y no admite cambios por escrito", async () => {
    await req("PUT", "/api/ai", { enabled: false });
    const v = (await req("POST", "/api/nutrition/plan", { week: NEXT })).body;
    expect(v).toMatchObject({ status: "proposed", ai: false });
    expect(v.plan.summary).toMatch(/kcal menos al día/);
    expect((await req("POST", "/api/nutrition/plan", { week: NEXT, message: "x" })).status).toBe(409);
    await req("PUT", "/api/ai", { enabled: true });
  });

  it("Claude propone y acepta por el conector, con los mismos límites", async () => {
    const v = await mcp("propose_nutrition_plan", { days: [{ date: NEXT, adjustKcal: -5000 }], summary: "A mano" });
    expect(v).toMatchObject({ status: "proposed", plan: { summary: "A mano" } });
    expect(v.expectedKg).toBeGreaterThanOrEqual(-0.4);
    expect(await mcp("accept_nutrition_plan", { week: NEXT })).toMatchObject({ status: "active" });
    expect(await mcp("get_nutrition_plan", { week: NEXT })).toMatchObject({ status: "active", goal: { direction: "lose" } });
    expect((await mcp("set_nutrition_goal", { direction: "gain", weeklyKg: 0.8 })).error).toBeTruthy();
  });

  it("los lunes se prepara solo, una vez, con la revisión de lo anterior", async () => {
    const ctx = { db: handle.db, userId };
    const { active } = (await handle.db.select().from(nutritionWeeks).where(eq(nutritionWeeks.weekStart, NEXT)))[0]!;
    // El plan aceptado pasa a ser el de las tres últimas semanas.
    await handle.db.delete(nutritionWeeks);
    const monday = startOfWeek(TODAY);
    const start = addDays(monday, -21);
    await handle.db.insert(nutritionWeeks).values([0, 7, 14].map((o) => ({ userId, weekStart: addDays(start, o), active: { ...active!, days: active!.days.map((d, i) => ({ ...d, date: addDays(start, o + i) })) } })));
    for (const [i, date] of eachDay(start, addDays(monday, -1)).entries()) {
      await req("POST", "/api/weight", { weightKg: 80 - i * 0.1, measuredAt: `${date}T06:00:00Z` });
      await req("POST", "/api/nutrition/entries", { date, meal: "lunch", items: [{ name: "Todo", kcal: 2200 }] });
    }
    reply = () => ({ ...aiWeek(-200), days: [], review: "Bajas más rápido." });
    const sent: any[] = [];
    const run = (at: string) => launchWeeklyPlans(handle.db, ai, { notify: async (_c, m) => sent.push(m) }, new Date(at));
    expect(await run(`${monday}T03:00:00Z`)).toBe(0);
    expect(await run(`${addDays(monday, 3)}T08:00:00Z`)).toBe(0);
    expect(await run(`${monday}T08:00:00Z`)).toBe(1);
    expect(await run(`${monday}T08:10:00Z`)).toBe(0);
    const row = (await handle.db.select().from(nutritionWeeks).where(eq(nutritionWeeks.weekStart, monday)))[0]!;
    expect(row.proposal!.review).toMatchObject({ status: "adjust", changeKcal: 200, text: "Bajas más rápido." });
    expect(row.proposal!.basis).toMatchObject({ correctionKcal: 200 });
    expect(sent).toMatchObject([{ body: expect.stringContaining("subir 200 kcal"), data: { url: "/nutricion?ver=semana" } }]);
    // Repetirlo la misma semana no corrige dos veces.
    await (await preparePlan(ctx, ai, { week: monday })).done;
    expect((await handle.db.select().from(nutritionWeeks).where(eq(nutritionWeeks.weekStart, monday)))[0]!.proposal!.basis.correctionKcal).toBe(200);
  });

  it("dejar el plan vuelve a los objetivos fijos y respeta los días pasados", async () => {
    await req("POST", "/api/nutrition/plan/accept", { week: startOfWeek(TODAY) });
    const past = addDays(startOfWeek(TODAY), -3);
    const before = (await req("GET", `/api/nutrition/day?date=${past}`)).body.goal;
    expect((await req("PUT", "/api/nutrition/goal", null)).body).toMatchObject({ goal: null, status: "none" });
    expect((await req("GET", "/api/nutrition/day")).body.plan).toBeNull();
    expect((await req("GET", `/api/nutrition/day?date=${past}`)).body.goal).toEqual(before);
  });
});
