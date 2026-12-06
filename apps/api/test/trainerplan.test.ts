import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, startOfWeek, today, type TpWorkout } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { Cipher } from "../src/crypto.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { TrainerPlanService } from "../src/services/trainerplan.js";

const KEY = "tp_" + "k".repeat(30);
// Semana que viene: lunes a domingo.
const MON = addDays(startOfWeek(today("Europe/Madrid")), 7);
const day = (n: number) => addDays(MON, n);

const tp = {
  workouts: [] as TpWorkout[],
  calls: [] as string[],
};
const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  tp.calls.push(u.pathname + u.search);
  if (new Headers(init?.headers).get("authorization") !== `Bearer ${KEY}`) return json(401, { error: "unauthorized" });
  if (u.pathname === "/v1/me") return json(200, { coach: null, athlete: { id: 95867, first_name: "Genis", last_name: "V" } });
  if (u.pathname === "/v1/athletes/95867/workouts") {
    const from = u.searchParams.get("from")!;
    const to = u.searchParams.get("to")!;
    expect(u.searchParams.get("include")).toBe("steps");
    return json(200, { data: tp.workouts.filter((w) => w.date >= from && w.date <= to) });
  }
  return json(404, {});
}) as typeof fetch;

const base: TpWorkout[] = [
  { id: 1, type: "plan_workout", date: day(0), activity: "swimming", title: "NATACIÓN", planned: { distance_km: 2.3 }, steps: [{ distance_km: 2.3 }] },
  {
    id: 2,
    type: "plan_workout",
    date: day(1),
    activity: "running",
    title: "CARRERA (20')",
    description: "10' z1\n10' z2\n4x5' RPE 7",
    planned: { duration_seconds: 3480 },
    steps: [
      { duration_seconds: 600, target: { type: "pace_zone", zone: 1 } },
      { duration_seconds: 300, target: { type: "pace_zone", zone: 4 }, repeat: { id: 9, times: 4 } },
      { duration_seconds: 120, target: { type: "pace_zone", zone: 1 }, repeat: { id: 9, times: 4 } },
      { duration_seconds: 600, target: { type: "pace_zone", zone: 1 } },
    ],
  },
  { id: 3, type: "plan_workout", date: day(2), activity: "gym", title: "FUERZA", steps: [] },
  { id: 4, type: "plan_workout", date: day(4), activity: "swimming", title: "NATACIÓN", planned: { distance_km: 2.4 }, steps: [{ distance_km: 2.4 }] },
  { id: 5, type: "plan_workout", date: day(5), activity: "cycling", title: "CICLISMO", description: "2H RODAJE EN GRUPO", planned: { duration_seconds: 9000 }, steps: [{ duration_seconds: 9000 }] },
  { id: 6, type: "plan_workout", date: day(6), activity: "cycling", title: "CICLISMO o LIBRE", steps: [{}] },
];

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let svc: TrainerPlanService;
const changed: string[] = [];

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const week = async () => (await req("GET", `/api/workouts?from=${day(0)}&to=${day(6)}`)).body as { id: string; date: string; sport: string; title: string; structure: unknown }[];

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  svc = new TrainerPlanService({ cipher: new Cipher("k".repeat(40)), apiUrl: "https://tp.test/v1/", fetch: fakeFetch, onChanged: (ctx) => changed.push(ctx.userId) });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), trainerplan: svc });
  token = (await req("POST", "/api/auth/register", { email: "t@x.es", password: "supersecreta", name: "T" })).body.token;
  tp.workouts = structuredClone(base);
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("TrainerPlan", () => {
  it("rechaza una clave mala", async () => {
    expect((await req("GET", "/api/trainerplan")).body).toEqual({ available: true, connection: null });
    expect((await req("PUT", "/api/trainerplan", { key: "tp_" + "x".repeat(30) })).status).toBe(400);
  });

  it("importa carrera, natación del viernes y bici del sábado", async () => {
    const r = await req("PUT", "/api/trainerplan", { key: KEY, rules: { run: [1, 2, 3, 4, 5, 6, 7], swim: [5], bike: [6] } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ athleteId: "95867", athleteName: "Genis V", lastError: null });
    expect(JSON.stringify(r.body)).not.toContain(KEY);
    const ws = await week();
    expect(ws.map((w) => [w.date, w.sport, w.title])).toEqual([
      [day(1), "run", "Carrera (20')"],
      [day(4), "swim", "Natación"],
      [day(5), "bike", "Ciclismo"],
    ]);
    expect(changed.length).toBe(1);
    // Sin cambios, no se toca nada.
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ created: 0, updated: 0, deleted: 0 });
  });

  it("sigue los cambios de la entrenadora y respeta lo borrado en Trainiq", async () => {
    // Acepta el plan (copia del atleta con otro id): no se duplica.
    tp.workouts.push({ ...structuredClone(base[1]!), id: 99, type: "workout" });
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ created: 0, deleted: 0 });
    // Cambia la bici del sábado: se actualiza.
    tp.workouts = tp.workouts.map((w) => (w.id === 5 ? { ...w, planned: { duration_seconds: 7200 }, steps: [{ duration_seconds: 7200 }] } : w));
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ updated: 1 });
    expect((await week()).find((w) => w.sport === "bike")).toMatchObject({ plannedDurationS: 7200 });
    // Quita la natación del viernes: se quita en Trainiq.
    tp.workouts = tp.workouts.filter((w) => w.id !== 4);
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ deleted: 1 });
    // El atleta borra la carrera en Trainiq: no vuelve.
    const run = (await week()).find((w) => w.sport === "run")!;
    await req("DELETE", `/api/workouts/${run.id}`);
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ created: 0 });
    expect((await week()).map((w) => w.sport)).toEqual(["bike"]);
  });

  it("cambia las reglas y desconecta sin borrar lo importado", async () => {
    const r = await req("PATCH", "/api/trainerplan/rules", { run: [], swim: [1, 5], bike: [6] });
    expect(r.body.rules).toEqual({ run: [], swim: [1, 5], bike: [6] });
    expect((await week()).map((w) => w.sport).sort()).toEqual(["bike", "swim"]);
    expect((await req("DELETE", "/api/trainerplan")).status).toBe(204);
    expect((await req("GET", "/api/trainerplan")).body.connection).toBeNull();
    expect((await week()).length).toBe(2);
  });
});
