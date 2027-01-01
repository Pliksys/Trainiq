import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, startOfWeek, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { importFit } from "../src/services/activities.js";
import { makeFit } from "./fit-fixture.js";

const TODAY = today("Europe/Madrid");
const WEEK = startOfWeek(TODAY);

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let userId = "";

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
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40) });
  const r = await req("POST", "/api/auth/register", { email: "c@x.es", password: "supersecreta", name: "C" });
  token = r.body.token;
  userId = r.body.user.id;
  await req("PATCH", "/api/me", { ftp: 250, thresholdPace: 270 });
  await req("POST", "/api/workouts", { date: WEEK, sport: "run", title: "Series 6×1000", description: "A ritmo de 10K", plannedDurationS: 3600, plannedDistanceM: 12000, plannedTss: 70 });
  await req("POST", "/api/workouts", { date: addDays(WEEK, 2), sport: "bike", title: "Rodaje Z2", plannedDurationS: 5400, plannedTss: 80 });
  await importFit({ db: handle.db, userId }, makeFit({ start: new Date(`${addDays(WEEK, 1)}T08:00:00Z`), minutes: 60, watts: 200, hr: 140, sport: "cycling", serial: 5 }), "Bici al 50%");
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Calendario", () => {
  it("resume la semana por deporte, con trabajo y estado de forma", async () => {
    const { body } = await req("GET", `/api/calendar?from=${WEEK}&to=${addDays(WEEK, 6)}`);
    const wk = body.weeks[WEEK];
    expect(wk.bySport.run).toMatchObject({ plannedDurationS: 3600, plannedDistanceM: 12000, plannedTss: 70 });
    expect(wk.bySport.bike.plannedDurationS).toBe(5400);
    expect(wk.bySport.bike.completedDurationS).toBeGreaterThan(3500);
    // Lo previsto suma lo planificado y la bici hecha sin plan: así se compara con lo hecho.
    expect(wk.bySport.bike.expectedDurationS).toBe(5400 + wk.bySport.bike.completedDurationS);
    expect(wk.bySport.run.expectedDurationS).toBe(3600);
    expect(wk.expectedDurationS).toBe(9000 + wk.completedDurationS);
    expect(wk.expectedTss).toBeCloseTo(150 + wk.completedTss, 5);
    const week = (await req("GET", "/api/dashboard")).body.week.totals;
    expect(week.expectedTss).toBe(150 + week.completedTss);
    expect(week.expectedDurationS).toBe(9000 + week.completedDurationS);
    expect(wk.workKj).toBe(720);
    expect(wk.fitness).toMatchObject({ ctl: expect.any(Number), atl: expect.any(Number), tsb: expect.any(Number) });
    const day = body.days.find((d: { date: string }) => d.date === addDays(WEEK, 1));
    expect(day.activities[0]).toMatchObject({ workKj: 720, elevationGainM: 40 });
  });

  it("da la carga por semanas y las carreras de la temporada", async () => {
    await req("POST", "/api/events", { date: addDays(WEEK, 90), name: "Maratón", type: "race", sport: "run", priority: "A" });
    const { body } = await req("GET", "/api/season");
    expect(body.from).toBe(addDays(WEEK, -91));
    // Llega hasta la próxima carrera A.
    expect(body.to).toBe(addDays(startOfWeek(addDays(WEEK, 90)), 6));
    expect(body.events).toEqual([expect.objectContaining({ name: "Maratón", priority: "A" })]);
    const now = body.weeks.find((w: { week: string }) => w.week === WEEK);
    expect(now.completedTss).toBeGreaterThan(0);
    // Pendiente: solo lo de hoy en adelante.
    expect(now.pendingTss).toBe((WEEK >= TODAY ? 70 : 0) + (addDays(WEEK, 2) >= TODAY ? 80 : 0));
    // Lejos de hoy, la franja se centra en la semana pedida.
    const far = (await req("GET", `/api/season?date=${addDays(WEEK, -700)}`)).body;
    expect(far.weeks).toHaveLength(22);
    expect(far.weeks[13].week).toBe(addDays(WEEK, -700));
  });

  it("busca entrenos y actividades por texto", async () => {
    const r = await req("GET", "/api/search?q=10k");
    expect(r.body.workouts.map((w: { title: string }) => w.title)).toEqual(["Series 6×1000"]);
    // El % se busca literal, no como comodín.
    const pct = await req("GET", "/api/search?q=50%25");
    expect(pct.body.activities.map((a: { title: string }) => a.title)).toEqual(["Bici al 50%"]);
    expect((await req("GET", "/api/search?q=zz")).body).toEqual({ workouts: [], activities: [] });
    expect((await req("GET", "/api/search?q=a")).status).toBe(400);
  });
});
