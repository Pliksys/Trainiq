import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, intensityBuckets, distributionLabel, pickZones, startOfWeek, sumZones, today, type ZoneTimeReport } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { importFit } from "../src/services/activities.js";
import { makeFit } from "./fit-fixture.js";

const TODAY = today("Europe/Madrid");
const MONDAY = startOfWeek(TODAY);

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let other = "";
let userId = "";

const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${auth}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};

const sweetSpot = {
  primaryMetric: "power",
  items: [
    { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.55, high: 0.65 } },
    { type: "repeat", count: 3, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.84, high: 0.88 } }] },
  ],
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true });
  const r = await req("POST", "/api/auth/register", { email: "z@x.es", password: "supersecreta", name: "Z" });
  token = r.body.token;
  userId = r.body.user.id;
  other = (await req("POST", "/api/auth/register", { email: "o@x.es", password: "supersecreta", name: "O" })).body.token;
  await req("PATCH", "/api/me", { ftp: 250, lthr: 170, maxHr: 190 });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("tiempo en zonas (core)", () => {
  it("suma por posición y clasifica la distribución", () => {
    const a = [{ name: "Z1", seconds: 60 }, { name: "Z2", seconds: 120 }];
    const b = [{ name: "Recuperación", seconds: 30 }, { name: "Z2", seconds: 30 }, { name: "Z3", seconds: 10 }];
    expect(sumZones([a, b])).toEqual([{ name: "Z1", seconds: 90 }, { name: "Z2", seconds: 150 }, { name: "Z3", seconds: 10 }]);
    expect(intensityBuckets([...sumZones([a, b]), { name: "Z4", seconds: 5 }, { name: "Z5", seconds: 5 }])).toEqual({ low: 240, mid: 10, high: 10 });
    expect(distributionLabel({ low: 4000, mid: 1000, high: 900 })).toBe("pyramidal");
    expect(distributionLabel({ low: 4000, mid: 300, high: 900 })).toBe("polarized");
    expect(distributionLabel({ low: 1000, mid: 2000, high: 900 })).toBe("threshold");
    expect(distributionLabel({ low: 100, mid: 0, high: 0 })).toBeNull();
  });
});

describe("tiempo en zonas (API)", () => {
  it("da lo hecho (de las series) y lo planificado (de los pasos) por semana, y recalcula si cambian los umbrales", async () => {
    await importFit({ db: handle.db, userId }, makeFit({ start: new Date(`${MONDAY}T07:00:00Z`), minutes: 40, watts: 150, hr: 150, sport: "cycling", serial: 1 }), "Rodillo");
    await req("POST", "/api/workouts", { date: addDays(MONDAY, 2), sport: "bike", title: "Sweet spot", structure: sweetSpot });

    const r = (await req("GET", `/api/zone-time?from=${TODAY}&to=${TODAY}`)).body as ZoneTimeReport;
    expect(r.from).toBe(MONDAY);
    expect(r.weeks).toHaveLength(1);
    const e = r.weeks[0]!.entries;
    const power = pickZones(e, "power", "actual");
    const total = power.reduce((s, z) => s + z.seconds, 0);
    expect(total).toBeGreaterThan(38 * 60);
    expect(total).toBeLessThanOrEqual(40 * 60);
    // 150 W con FTP 250 = 60 %: Z2 de Coggan.
    expect(power[1]!.seconds).toBe(total);
    expect(pickZones(e, "hr", "actual").reduce((s, z) => s + z.seconds, 0)).toBe(total);
    // Planificado: 10' de calentamiento en Z2 y 30' de sweet spot (84-88 %) en Z3.
    const planned = pickZones(e, "power", "planned", ["bike"]);
    expect(planned[1]!.seconds).toBe(600);
    expect(planned[2]!.seconds).toBe(1800);
    expect(pickZones(e, "power", "actual", ["run"])).toEqual([]);

    // Con FTP 180, 150 W es el 83 %: pasa a Z3 (lo guardado ya no vale y se recalcula).
    await req("PATCH", "/api/me", { ftp: 180 });
    const r2 = (await req("GET", `/api/zone-time?from=${MONDAY}&to=${MONDAY}`)).body as ZoneTimeReport;
    expect(pickZones(r2.weeks[0]!.entries, "power", "actual")[2]!.seconds).toBe(total);
    await req("PATCH", "/api/me", { ftp: 250 });

    // Varias semanas; otro usuario no ve nada.
    const many = (await req("GET", `/api/zone-time?from=${addDays(MONDAY, -77)}&to=${TODAY}`)).body as ZoneTimeReport;
    expect(many.weeks).toHaveLength(12);
    expect(many.weeks.at(-1)!.week).toBe(MONDAY);
    expect((await req("GET", `/api/zone-time?from=${TODAY}&to=${TODAY}`, undefined, other)).body.weeks[0].entries).toEqual([]);
    expect((await req("GET", `/api/zone-time?from=${addDays(TODAY, -365)}&to=${TODAY}`)).status).toBe(400);
  });
});

describe("biblioteca de entrenos", () => {
  it("guarda un entreno, lo pone en el calendario con los umbrales de ahora y lo protege de otros usuarios", async () => {
    const w = (await req("POST", "/api/workouts", { date: addDays(TODAY, 3), sport: "bike", title: "Sweet spot 3×10'", description: "Cadencia 90", structure: sweetSpot })).body;
    const saved = await req("POST", "/api/templates", { workoutId: w.id, folder: "Umbral" });
    expect(saved.status).toBe(201);
    const t = saved.body;
    expect(t).toMatchObject({ folder: "Umbral", sport: "bike", title: "Sweet spot 3×10'", description: "Cadencia 90", uses: 0 });
    expect(t.estimate.durationS).toBe(2400);
    expect(t.estimate.tss).toBe(w.plannedTss);
    expect(t.userId).toBeUndefined();

    // A mano, sin estructura: cuentan los valores fijados.
    const manual = (await req("POST", "/api/templates", { sport: "run", title: "Rodaje libre", plannedDurationS: 2700 })).body;
    expect(manual.estimate.durationS).toBe(2700);
    expect((await req("POST", "/api/templates", { sport: "strength", title: "x", structure: sweetSpot })).status).toBe(400);

    // Con otro FTP la plantilla sigue valiendo y el entreno nuevo se calcula con él.
    await req("PATCH", "/api/me", { ftp: 300 });
    const day = addDays(TODAY, 10);
    const s = await req("POST", `/api/templates/${t.id}/schedule`, { date: day });
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({ date: day, sport: "bike", title: "Sweet spot 3×10'", plannedDurationS: 2400, description: "Cadencia 90" });
    expect(s.body.structure).toEqual(sweetSpot);
    const list = (await req("GET", "/api/templates")).body;
    expect(list.map((x: { title: string }) => x.title)).toEqual(["Sweet spot 3×10'", "Rodaje libre"]);
    expect(list.find((x: { id: string }) => x.id === t.id).uses).toBe(1);
    await req("PATCH", "/api/me", { ftp: 250 });

    expect((await req("PATCH", `/api/templates/${t.id}`, { folder: null, title: "SS" })).body).toMatchObject({ folder: null, title: "SS" });

    // Otro usuario: ni la ve, ni la usa, ni la borra, ni guarda mis entrenos.
    expect((await req("GET", "/api/templates", undefined, other)).body).toEqual([]);
    expect((await req("GET", `/api/templates/${t.id}`, undefined, other)).status).toBe(404);
    expect((await req("POST", `/api/templates/${t.id}/schedule`, { date: day }, other)).status).toBe(404);
    expect((await req("DELETE", `/api/templates/${t.id}`, undefined, other)).status).toBe(404);
    expect((await req("POST", "/api/templates", { workoutId: w.id }, other)).status).toBe(404);

    expect((await req("DELETE", `/api/templates/${t.id}`)).status).toBe(204);
    expect((await req("GET", `/api/templates/${t.id}`)).status).toBe(404);
  });
});
