import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, runPaceFromSource, today, vdotFromRace } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { importFit } from "../src/services/activities.js";
import { makeFit } from "./fit-fixture.js";

const TODAY = today("Europe/Madrid");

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

/** Rodaje con potencia y ritmo constantes `daysAgo` días antes de hoy. */
const run = (daysAgo: number, watts: number, speed: number, serial: number) =>
  importFit(
    { db: handle.db, userId },
    makeFit({ start: new Date(`${addDays(TODAY, -daysAgo)}T07:00:00Z`), minutes: 40, watts, hr: 150, sport: "running", speed, serial }),
    `Rodaje ${serial}`,
  );

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40) });
  const r = await req("POST", "/api/auth/register", { email: "p@x.es", password: "supersecreta", name: "P" });
  token = r.body.token;
  userId = r.body.user.id;
  await req("PATCH", "/api/me", { ftp: 250, thresholdPace: 270 });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Rendimiento", () => {
  it("estima CP, VDOT y predicciones con los entrenos de 90 días", async () => {
    await run(120, 330, 3.6, 1); // fuera de la ventana de 90 días
    await run(10, 280, 3.4, 2);
    const { status, body } = await req("GET", "/api/performance");
    expect(status).toBe(200);
    expect(body.runCp.cp).toBe(280);
    expect(body.bikeFtp).toBeNull();
    const five = body.bestEfforts.find((e: { distanceM: number }) => e.distanceM === 5000);
    expect(Math.abs(five.timeS - 5000 / 3.4)).toBeLessThan(2);
    expect(five.title).toBe("Rodaje 2");
    expect(body.vdot.vdot).toBeCloseTo(vdotFromRace(body.vdot.distanceM, body.vdot.timeS), 0);
    expect(body.predictions.map((p: { key: string }) => p.key)).toEqual(["5k", "10k", "half", "marathon"]);
    expect(body.history).toHaveLength(52);
    // Sin modo automático no cambia nada.
    expect(body.inUse).toMatchObject({ runCp: null, bikeFtp: 250, runPace: 270 });
    expect(body.applied).toEqual([]);
  });

  it("en automático actualiza el CP y el ritmo umbral, sin tocar el TSS ya calculado", async () => {
    const before = (await req("GET", `/api/activities?from=${addDays(TODAY, -30)}&to=${TODAY}`)).body;
    const { body } = await req("PATCH", "/api/performance/auto", { runCp: true, runPace: "vdot_t" });
    expect(body.auto).toMatchObject({ runCp: true, bikeFtp: false, runPace: "vdot_t" });
    expect(body.inUse.runCp).toBe(280);
    expect(body.inUse.runPace).toBe(runPaceFromSource("vdot_t", body.vdot.vdot));
    expect(body.applied.length).toBe(2);
    const me = (await req("GET", "/api/me")).body;
    expect(me.zones.power.find((s: { sport: string }) => s.sport === "run")).toMatchObject({ threshold: 280, method: "stryd" });

    // Un entreno mejor actualiza el CP al importarlo.
    await run(1, 300, 3.5, 3);
    const after = (await req("GET", "/api/me")).body;
    expect(after.zones.power.find((s: { sport: string }) => s.sport === "run").threshold).toBe(300);
    const list = (await req("GET", `/api/activities?from=${addDays(TODAY, -30)}&to=${TODAY}`)).body;
    const old = (xs: { title: string; tss: number }[]) => xs.find((a) => a.title === "Rodaje 2")!.tss;
    expect(old(list)).toBe(old(before));
  });

  it("a mano fija el valor y deja de actualizarse solo", async () => {
    await req("PATCH", "/api/performance/auto", { runCp: true });
    const { status, body } = await req("PATCH", "/api/performance/manual", { runCp: 293 });
    expect(status).toBe(200);
    expect(body.inUse.runCp).toBe(293);
    expect(body.auto.runCp).toBe(false);
    // Un entreno nuevo ya no lo pisa.
    await run(0, 310, 3.5, 4);
    expect((await req("GET", "/api/performance")).body.inUse.runCp).toBe(293);
    expect((await req("PATCH", "/api/performance/manual", { runCp: 5 })).status).toBe(400);
  });

  it("caminar no cuenta como carrera", async () => {
    const before = (await req("GET", "/api/performance")).body.vdot.vdot;
    await importFit(
      { db: handle.db, userId },
      makeFit({ start: new Date(`${addDays(TODAY, -2)}T09:00:00Z`), minutes: 60, hr: 110, sport: "walking", speed: 1.5, serial: 77 }),
      "Paseo",
    );
    const after = (await req("GET", "/api/performance")).body;
    expect(after.vdot.vdot).toBe(before);
    expect(after.bestEfforts.some((e: { title: string }) => e.title === "Paseo")).toBe(false);
  });

  it("lee la potencia de Stryd de un campo de Connect IQ", async () => {
    const r = await importFit(
      { db: handle.db, userId },
      makeFit({ start: new Date(`${addDays(TODAY, -1)}T18:00:00Z`), minutes: 30, hr: 160, sport: "running", speed: 3.6, serial: 88, ciqPower: 305 }),
      "Rodaje Stryd",
    );
    expect(r.activity.avgPower).toBe(305);
    expect((await req("GET", "/api/performance")).body.runCurve.find((p: { durationS: number }) => p.durationS === 1200).power).toBe(310);
  });

  it("vuelve a manual sin tocar los valores", async () => {
    const { body } = await req("PATCH", "/api/performance/auto", { runCp: false, runPace: null });
    expect(body.auto).toMatchObject({ runCp: false, bikeFtp: false, runPace: null });
    expect(body.inUse.runCp).toBe(293);
  });
});
