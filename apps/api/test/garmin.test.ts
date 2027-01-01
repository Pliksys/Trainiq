import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "@trainiq/core";
import { and, eq, lt } from "drizzle-orm";
import { buildApp } from "../src/app.js";
import { Cipher } from "../src/crypto.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { activities, activityStreams, dailyMetrics, garminConnections, garminUploads, garminWorkouts, trainerplanWorkouts, workouts } from "../src/db/schema.js";
import { seedExercises } from "../src/services/exercises.js";
import { GarminService, wellnessDaysDue } from "../src/services/garmin.js";
import { Decoder, Stream } from "@garmin/fitsdk";
import { makeFit } from "./fit-fixture.js";

const TODAY = today("Europe/Madrid");
const cipher = new Cipher("k".repeat(40));

/** Puente de Garmin falso: mismo contrato que apps/garmin-bridge. */
const bridge = {
  tokens: JSON.stringify({ gen: 0 }),
  refreshOnList: false,
  expired: false,
  fitness: { vo2max: { run: 54.3, bike: 57.6 }, vo2History: [{ date: "2026-11-23", run: 53.8, bike: 57.7 }], status: "MAINTAINING" } as Record<string, unknown>,
  downloads: 0,
  activities: [
    // ciq: potencia solo en un campo de Connect IQ (Stryd).
    { activityId: 1001, name: "Rodillo Garmin", type: "virtual_ride", startTimeGMT: `${addDays(TODAY, -1)} 07:00:00`, manual: false },
    { activityId: 1002, name: "Carrera Garmin", type: "running", startTimeGMT: `${TODAY} 06:00:00`, manual: false },
  ],
  calls: [] as { path: string; body: Record<string, unknown> }[],
  /** Calendario de entrenos de Garmin: id → fecha y JSON. */
  garminWorkouts: new Map<string, { date: string; workout: Record<string, any> }>(),
  nextWorkoutId: 5000,
  /** Actividades subidas por Trainiq; `uploadId` es el id que devuelve Garmin (null = aún no lo da). */
  uploads: [] as { name: string; fit: Uint8Array }[],
  uploadId: 9001 as number | null,
  uploadFails: false,
  deletedActivities: [] as string[],
  names: {} as Record<string, string>,
};

/** Métricas de un día como las devuelve el puente (sin VFC el día 2 de cada mes). */
const wellnessDay = (date: string) => ({
  date,
  sleepSeconds: 26100,
  deepSleepSeconds: 5400,
  lightSleepSeconds: 14400,
  remSleepSeconds: 5700,
  awakeSleepSeconds: 600,
  sleepScore: 82,
  sleepStartLocal: Date.parse(`${addDays(date, -1)}T23:12:00Z`),
  sleepEndLocal: Date.parse(`${date}T07:05:00Z`),
  bodyBatteryHigh: 78,
  bodyBatteryLow: 21,
  restingHr: 48,
  hrvLastNight: date.endsWith("-02") ? null : 54,
  hrvWeeklyAvg: 51,
  hrvStatus: "BALANCED",
  details: { day: { steps: 9120, stressAvg: 24 }, sleep: { awakeCount: 3, respirationAvg: 14 }, readiness: { score: 71, level: "HIGH" } },
  series: { night: { stepMin: 5, levels: [[0, 40, 1], [40, 95, 0]], hr: [52, 50, null, 48] }, day: { stepMin: 15, stress: [20, 22], bodyBattery: [30, 31] } },
});

const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
  const path = new URL(String(url)).pathname;
  const body = JSON.parse(String(init?.body ?? "{}"));
  bridge.calls.push({ path, body });
  if (path === "/login") {
    if (body.password !== "buena") return json(401, { code: "auth", message: "credenciales" });
    if (body.email === "mfa@x.es") return json(200, { status: "mfa_required", state: { cookies: "c" } });
    return json(200, { status: "connected", tokens: bridge.tokens, displayName: "Atleta" });
  }
  if (path === "/login/mfa") {
    if (body.code !== "123456" || body.state.cookies !== "c") return json(401, { code: "auth", message: "código" });
    return json(200, { status: "connected", tokens: bridge.tokens, displayName: "Atleta MFA" });
  }
  if (bridge.expired) return json(401, { code: "auth", message: "caducada" });
  if (path === "/hr-thresholds") {
    return json(200, {
      sports: [
        { sport: "default", method: "LACTATE_THRESHOLD", maxHr: 186, restHr: 46, lthr: 168 },
        { sport: "bike", method: "LACTATE_THRESHOLD", maxHr: 180, restHr: 46, lthr: 160 },
      ],
      lactateThreshold: { heartRate: 172, heartRateCycling: null, date: "2026-11-03" },
      tokens: null,
    });
  }
  if (path === "/workouts") {
    for (const id of body.delete as string[]) bridge.garminWorkouts.delete(id);
    const results = (body.upsert as { key: string; date: string; workout: { workoutName: string }; garminWorkoutId: string | null }[]).map((u) => {
      if (u.garminWorkoutId) bridge.garminWorkouts.delete(u.garminWorkoutId);
      const id = String(++bridge.nextWorkoutId);
      bridge.garminWorkouts.set(id, { date: u.date, workout: u.workout });
      return { key: u.key, workoutId: id, scheduleId: `s${id}`, error: null };
    });
    return json(200, { results, deleted: body.delete, tokens: null });
  }
  if (path === "/fitness") return json(200, { fitness: bridge.fitness, tokens: null });
  if (path === "/wellness") {
    return json(200, { days: (body.dates as string[]).map(wellnessDay), tokens: null });
  }
  if (path === "/activities") {
    const fresh = bridge.refreshOnList ? JSON.stringify({ gen: 1 }) : null;
    return json(200, { activities: bridge.activities, tokens: fresh });
  }
  if (path === "/activities/upload") {
    if (bridge.uploadFails) return json(502, { code: "upload_failed", message: "Garmin no aceptó la actividad" });
    bridge.uploads.push({ name: body.name, fit: new Uint8Array(Buffer.from(body.fit, "base64")) });
    return json(200, { activityId: bridge.uploadId, tokens: null });
  }
  const named = /^\/activities\/(\d+)\/name$/.exec(path);
  if (named) {
    bridge.names[named[1]!] = body.name;
    return json(200, { tokens: null });
  }
  const del = /^\/activities\/(\d+)\/delete$/.exec(path);
  if (del) {
    bridge.deletedActivities.push(del[1]!);
    bridge.activities = bridge.activities.filter((a) => String(a.activityId) !== del[1]);
    return json(200, { tokens: null });
  }
  const m = /^\/activities\/(\d+)\/fit$/.exec(path);
  if (m) {
    bridge.downloads++;
    const a = bridge.activities.find((x) => String(x.activityId) === m[1])!;
    const start = new Date(`${a.startTimeGMT.replace(" ", "T")}Z`);
    const ciq = (a as { ciq?: number }).ciq;
    const sets = (a as { sets?: { reps?: number; weight?: number; duration: number }[] }).sets;
    const strength = a.type.includes("strength");
    const fit = makeFit({
      start,
      minutes: 45,
      hr: 150,
      watts: a.type.includes("ride") ? 200 : undefined,
      ciqPower: ciq,
      sport: a.type.includes("ride") ? "cycling" : strength ? "training" : "running",
      subSport: strength ? "strengthTraining" : undefined,
      sets,
      serial: Number(m[1]),
      speed: a.type.includes("ride") ? 9 : strength ? 0 : 3.4,
    });
    return json(200, { fit: Buffer.from(fit).toString("base64"), tokens: null });
  }
  return json(404, { code: "error", message: "?" });
}) as typeof fetch;

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let userId = "";
let garminSvc: GarminService;
const notified: string[] = [];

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
  await seedExercises(handle.db);
  const garmin = new GarminService({
    bridgeUrl: "http://bridge.test",
    cipher,
    fetch: fakeFetch,
    onBackgroundImport: (_ctx, list) => void notified.push(...list.map((a) => a.title ?? "")),
  });
  garminSvc = garmin;
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), garmin });
  const r = await req("POST", "/api/auth/register", { email: "g@x.es", password: "supersecreta", name: "G" });
  token = r.body.token;
  userId = r.body.user.id;
  await req("PATCH", "/api/me", { ftp: 250, lthr: 165, thresholdPace: 270 });
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Garmin", () => {
  it("cifrado AES-GCM ligado al contexto", () => {
    const blob = cipher.encrypt("hola", "garmin:a");
    expect(cipher.decrypt(blob, "garmin:a")).toBe("hola");
    expect(() => cipher.decrypt(blob, "garmin:b")).toThrow();
  });

  it("informa del estado sin conectar y rechaza credenciales malas", async () => {
    expect((await req("GET", "/api/garmin")).body).toEqual({ available: true, connected: false });
    const bad = await req("POST", "/api/garmin/connect", { email: "a@x.es", password: "mala" });
    expect(bad.status).toBe(400);
    expect((await req("POST", "/api/garmin/sync", {})).status).toBe(409);
    // Al abrir la app sin Garmin conectado no hay error.
    expect(await req("POST", "/api/garmin/sync", { auto: true })).toEqual({ status: 200, body: { ran: false, imported: 0, failed: 0 } });
  });

  it("conecta con código de verificación sin guardar estado en el servidor", async () => {
    const r = await req("POST", "/api/garmin/connect", { email: "mfa@x.es", password: "buena" });
    expect(r.body.status).toBe("mfa_required");
    expect(JSON.stringify(r.body)).not.toContain("cookies"); // el estado va cifrado
    expect((await req("POST", "/api/garmin/mfa", { mfaSession: r.body.mfaSession, code: "000000" })).status).toBe(400);
    const ok = await req("POST", "/api/garmin/mfa", { mfaSession: r.body.mfaSession, code: "123456" });
    expect(ok.body).toEqual({ status: "connected", displayName: "Atleta MFA" });
    const [row] = await handle.db.select().from(garminConnections).where(eq(garminConnections.userId, userId));
    // Con las comillas del JSON: «gen» a secas puede salir por azar en el base64 del cifrado.
    expect(row!.tokensEnc).not.toContain('"gen"');
    expect(cipher.decrypt(row!.tokensEnc, `garmin:${userId}`)).toBe(bridge.tokens);
  });

  it("importa actividades, vincula lo planificado y no duplica", async () => {
    await req("POST", "/api/workouts", { date: TODAY, sport: "run", title: "Rodaje plan", plannedDurationS: 2700 });
    bridge.refreshOnList = true;
    const r = await req("POST", "/api/garmin/sync", {});
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ imported: 2, skipped: 0, failed: 0 });
    // Los tokens renovados se guardan cifrados.
    const [row] = await handle.db.select().from(garminConnections).where(eq(garminConnections.userId, userId));
    expect(cipher.decrypt(row!.tokensEnc, `garmin:${userId}`)).toBe(JSON.stringify({ gen: 1 }));
    expect(bridge.calls.at(-1)!.body.tokens).toBe(JSON.stringify({ gen: 1 }));

    const acts = await req("GET", "/api/activities");
    expect(acts.body.map((a: { title: string }) => a.title).sort()).toEqual(["Carrera Garmin", "Rodillo Garmin"]);
    expect(acts.body.every((a: { source: string }) => a.source === "garmin")).toBe(true);
    const bike = acts.body.find((a: { sport: string }) => a.sport === "bike");
    expect(bike.tssMethod).toBe("power");
    const cal = await req("GET", `/api/calendar?from=${TODAY}&to=${TODAY}`);
    expect(cal.body.days[0].workouts[0].status).toBe("completed");

    const downloads = bridge.downloads;
    const again = await req("POST", "/api/garmin/sync", { days: 7 });
    expect(again.body).toMatchObject({ imported: 0, skipped: 2 });
    expect(bridge.downloads).toBe(downloads);
    const status = await req("GET", "/api/garmin");
    expect(status.body).toMatchObject({ available: true, connected: true, status: "connected", importedCount: 2, displayName: "Atleta MFA" });
  });

  it("no importa lo que ya se subió a mano como .fit", async () => {
    bridge.activities.push({ activityId: 1003, name: "Duplicada", type: "running", startTimeGMT: `${addDays(TODAY, -2)} 08:00:00`, manual: false });
    await req("POST", "/api/activities", { sport: "run", startTime: `${addDays(TODAY, -2)}T08:00:30Z`, durationS: 2700, distanceM: 9000 });
    const r = await req("POST", "/api/garmin/sync", { days: 7 });
    expect(r.body).toMatchObject({ imported: 0, skipped: 3 });
  });

  it("completa con el reloj la fuerza registrada en la app, sin duplicarla", async () => {
    const start = `${addDays(TODAY, -3)}T18:37:44Z`;
    const manual = await req("POST", "/api/activities", { sport: "strength", startTime: start, durationS: 1634, title: "Movilidad", rpe: 2 });
    expect(manual.status).toBe(201);
    bridge.activities.push({ activityId: 1010, name: "Fuerza", type: "strength_training", startTimeGMT: `${addDays(TODAY, -3)} 18:37:35`, manual: false });
    const r = await req("POST", "/api/garmin/sync", { days: 7 });
    expect(r.body).toMatchObject({ imported: 0, merged: 1 });
    const [a] = await handle.db.select().from(activities).where(eq(activities.id, manual.body.activity.id));
    expect(a).toMatchObject({ source: "manual", externalId: "1010", title: "Movilidad", durationS: 1634, rpe: 2, avgHr: 150 });
    const [s] = await handle.db.select().from(activityStreams).where(eq(activityStreams.activityId, manual.body.activity.id));
    expect(s?.data.hr?.length).toBeGreaterThan(0);
    // La siguiente vez ya está: ni se importa ni se vuelve a completar.
    const again = await req("POST", "/api/garmin/sync", { days: 7 });
    expect(again.body).toMatchObject({ imported: 0 });
    expect(again.body.merged).toBeUndefined();
    expect((await handle.db.select().from(activities).where(eq(activities.externalId, "1010"))).length).toBe(1);
  });

  it("sincroniza desde el MCP", async () => {
    const t = await req("POST", "/api/tokens", { name: "ia" });
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${t.body.token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "sync_garmin", arguments: {} } }),
    });
    const out = JSON.parse(res.json().result.content[0].text);
    expect(out.imported).toBe(0);
  });

  it("al abrir la app solo sincroniza si la última vez fue hace más de 2 min", async () => {
    // Recién sincronizado: no toca.
    let r = await req("POST", "/api/garmin/sync", { auto: true });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ran: false, imported: 0, failed: 0 });

    // Hace 10 min y una actividad nueva en Garmin: sincroniza y la importa.
    await handle.db.update(garminConnections).set({ lastSyncAt: new Date(Date.now() - 10 * 60_000) }).where(eq(garminConnections.userId, userId));
    bridge.activities.push({ activityId: 1003, name: "Bici de hoy", type: "road_biking", startTimeGMT: `${TODAY} 16:00:00`, manual: false });
    r = await req("POST", "/api/garmin/sync", { auto: true });
    expect(r.body).toMatchObject({ ran: true, imported: 1 });
    // Al abrir la app el atleta ya lo ve: sin aviso al móvil.
    expect(notified).not.toContain("Bici de hoy");
  });

  it("con el aviso de Strava sincroniza al momento aunque sea reciente", async () => {
    bridge.activities.push({ activityId: 1004, name: "Rodaje aviso", type: "running", startTimeGMT: `${TODAY} 18:00:00`, manual: false });
    const logs: string[] = [];
    garminSvc.syncAfterEvent({ db: handle.db, userId }, (m) => logs.push(m), { first: 5, retry: 5 });
    await new Promise((r) => setTimeout(r, 400));
    expect(logs.join(" ")).toContain("1 importadas por aviso de Strava");
    const list = await req("GET", `/api/activities?from=${TODAY}&to=${TODAY}`);
    expect(JSON.stringify(list.body)).toContain("Rodaje aviso");
    // Entró sola: aviso al móvil de que ya está cargada.
    expect(notified).toContain("Rodaje aviso");
  });

  it("importa el histórico en segundo plano con progreso", async () => {
    bridge.activities.push({ activityId: 1005, name: "Antigua", type: "running", startTimeGMT: `${addDays(TODAY, -200)} 07:00:00`, manual: false });
    const start = await req("POST", "/api/garmin/backfill", { days: 365 });
    expect(start.status).toBe(202);
    expect(start.body).toMatchObject({ running: true, days: 365 });
    let b = start.body;
    for (let i = 0; i < 50 && b.running; i++) {
      await new Promise((r) => setTimeout(r, 50));
      b = (await req("GET", "/api/garmin")).body.backfill;
    }
    expect(b).toMatchObject({ running: false, imported: 1, error: null });
    expect(b.done).toBe(b.total);
  });

  it("recupera en el histórico la potencia de Stryd de las carreras ya importadas", async () => {
    // «Carrera Garmin» se importó sin potencia; ahora su .fit la trae por Connect IQ.
    Object.assign(bridge.activities.find((a) => a.activityId === 1002)!, { ciq: 290 });
    await req("POST", "/api/garmin/backfill", { days: 365 });
    let b = (await req("GET", "/api/garmin")).body.backfill;
    for (let i = 0; i < 50 && b.running; i++) {
      await new Promise((r) => setTimeout(r, 50));
      b = (await req("GET", "/api/garmin")).body.backfill;
    }
    expect(b).toMatchObject({ running: false, refreshed: 1, imported: 0 });
    const list = (await req("GET", `/api/activities?from=${addDays(TODAY, -30)}&to=${TODAY}`)).body;
    const run = list.find((a: { title: string }) => a.title === "Carrera Garmin");
    expect(run.avgPower).toBe(290);
  });

  it("relee al sincronizar las actividades importadas con un lector anterior (temperatura)", async () => {
    await handle.db.update(activities).set({ fitVersion: 1 }).where(eq(activities.userId, userId));
    await handle.db.update(activityStreams).set({ data: { t: [0] } });
    const r = await garminSvc.sync({ db: handle.db, userId });
    expect(r.refreshed).toBeGreaterThan(0);
    const left = await handle.db.select().from(activities).where(and(eq(activities.userId, userId), eq(activities.source, "garmin"), lt(activities.fitVersion, 2)));
    expect(left).toHaveLength(0);
    const list = (await req("GET", `/api/activities?from=${addDays(TODAY, -30)}&to=${TODAY}`)).body;
    const one = list.find((a: { source: string }) => a.source === "garmin");
    const detail = (await req("GET", `/api/activities/${one.id}`)).body;
    expect(detail.analysis.temperature).toMatchObject({ min: 18, max: 22 });
    expect(detail.elevationLossM).toBe(35);
  });

  it("guarda las métricas diarias y las muestra en el calendario (con la noche, no las vuelve a pedir enseguida)", async () => {
    // Las sincronizaciones de antes ya las pidieron (hoy y ayer).
    const cal = await req("GET", `/api/calendar?from=${addDays(TODAY, -1)}&to=${TODAY}`);
    const today = cal.body.days.find((d: { date: string }) => d.date === TODAY);
    expect(today.metrics).toMatchObject({ sleepSeconds: 26100, sleepScore: 82, sleepStart: "23:12", sleepEnd: "07:05", bodyBatteryHigh: 78, bodyBatteryLow: 21, restingHr: 48, hrvStatus: "BALANCED" });
    const before = bridge.calls.filter((c) => c.path === "/wellness").length;
    await req("POST", "/api/garmin/sync", {});
    expect(bridge.calls.filter((c) => c.path === "/wellness").length).toBe(before);
  });

  it("abre el detalle de las métricas de un día con todo lo de Garmin, sus series y la tendencia", async () => {
    const cal = await req("GET", `/api/calendar?from=${TODAY}&to=${TODAY}`);
    // El calendario solo lleva el resumen.
    expect(cal.body.days[0].metrics.details).toBeUndefined();
    expect(cal.body.days[0].metrics.series).toBeUndefined();
    const r = await req("GET", `/api/metrics/${TODAY}`);
    expect(r.status).toBe(200);
    expect(r.body.metrics).toMatchObject({ date: TODAY, sleepScore: 82, details: { day: { steps: 9120 }, readiness: { score: 71 } } });
    expect(r.body.series.night.levels).toEqual([[0, 40, 1], [40, 95, 0]]);
    expect(r.body.trend.at(-1)).toMatchObject({ date: TODAY, readiness: 71, stressAvg: 24, sleepScore: 82 });
    expect((await req("GET", `/api/metrics/${addDays(TODAY, -300)}`)).status).toBe(404);
    // «Actualizar» pide a Garmin solo ese día.
    const before = bridge.calls.length;
    const u = await req("POST", `/api/metrics/${addDays(TODAY, -1)}/refresh`);
    expect(u.status).toBe(200);
    expect(bridge.calls.slice(before).map((c) => [c.path, c.body.dates])).toEqual([["/wellness", [addDays(TODAY, -1)]]]);
  });

  it("lleva a Inicio las kcal con su previsión, los pasos, la disposición y la condición", async () => {
    const at = (date: string) => and(eq(dailyMetrics.userId, userId), eq(dailyMetrics.date, date));
    const yesterday = addDays(TODAY, -1);
    const saved = await handle.db.select().from(dailyMetrics).where(eq(dailyMetrics.userId, userId));
    const set = (date: string, day: Record<string, number>) =>
      handle.db.update(dailyMetrics).set({ details: { day, readiness: { score: 26, level: "LOW", recoveryTimeMin: 955 } } }).where(at(date));
    // Ayer: 2000 de reposo. Hoy lleva la mitad: los datos llegan hasta las 12:00.
    await set(yesterday, { steps: 8000, activeKcal: 0, totalKcal: 2000 });
    await set(TODAY, { steps: 9120, stepGoal: 10000, activeKcal: 300, totalKcal: 1300, moderateMin: 2, vigorousMin: 86, intensityGoalMin: 150, bodyBatteryLatest: 10 });
    const g = (await req("GET", "/api/dashboard")).body.garmin;
    expect(g.condition).toEqual({ vo2max: { run: 54.3, bike: 57.6 }, status: "MAINTAINING" });
    // La evolución del VO₂máx va solo en Rendimiento.
    expect((await req("GET", "/api/performance")).body.vo2max).toEqual({ run: 54.3, bike: 57.6, history: [{ date: "2026-11-23", run: 53.8, bike: 57.7 }] });
    expect(g.recovery).toMatchObject({ date: TODAY, score: 26, level: "LOW", recoveryTimeMin: 955, bodyBatteryNow: 10 });
    expect(g.day.dataUntil).toBe("12:00");
    expect(typeof g.day.behind).toBe("boolean");
    expect(g.day.kcal).toMatchObject({ total: 1300, active: 300, resting: 1000, restLeft: 1000 });
    expect(g.day.kcal.forecast).toBe(2300 + g.day.kcal.workoutsLeft + g.day.kcal.movingLeft);
    expect(g.day.steps).toMatchObject({ today: 9120, goal: 10000 });
    expect(g.day.steps.days).toHaveLength(7);
    expect(g.day.intensity).toMatchObject({ today: 174, goal: 150 });
    // Un entreno de hoy por hacer sube la previsión.
    const w = await req("POST", "/api/workouts", { date: TODAY, sport: "swim", title: "Nado", plannedDurationS: 3600 });
    const g2 = (await req("GET", "/api/dashboard")).body.garmin;
    expect(g2.day.kcal.forecast).toBeGreaterThan(g.day.kcal.forecast);
    await req("DELETE", `/api/workouts/${w.body.id}`);
    // Sin datos de hoy (el reloj aún no ha sincronizado), los totales de ayer.
    await handle.db.update(dailyMetrics).set({ details: { readiness: { score: 53 } } }).where(at(TODAY));
    const g3 = (await req("GET", "/api/dashboard")).body.garmin;
    expect(g3).toMatchObject({ day: null, yesterday: { date: yesterday, totalKcal: 2000, steps: 8000 } });
    expect(g.yesterday).toBeNull();
    for (const r of saved) await handle.db.update(dailyMetrics).set({ details: r.details }).where(at(r.date));
  });

  it("si Garmin no da el estado de entrenamiento, conserva el último", async () => {
    const full = bridge.fitness;
    bridge.fitness = { vo2max: { run: 54.4, bike: 57.6 } };
    await handle.db.update(garminConnections).set({ fitnessFetchedAt: null }).where(eq(garminConnections.userId, userId));
    await req("POST", "/api/garmin/sync", {});
    expect((await req("GET", "/api/dashboard")).body.garmin.condition).toEqual({ vo2max: { run: 54.4, bike: 57.6 }, status: "MAINTAINING" });
    bridge.fitness = full;
  });

  it("al abrir Inicio vuelve a pedir los datos de hoy si tienen más de 5 min, aunque se acabe de sincronizar", async () => {
    const calls = () => bridge.calls.filter((c) => c.path === "/wellness").length;
    const age = (min: number) => handle.db.update(dailyMetrics).set({ updatedAt: new Date(Date.now() - min * 60_000) }).where(and(eq(dailyMetrics.userId, userId), eq(dailyMetrics.date, TODAY)));
    await handle.db.update(garminConnections).set({ lastSyncAt: new Date(), lastWellnessAt: new Date() }).where(eq(garminConnections.userId, userId));
    const before = calls();
    await age(3);
    expect((await req("POST", "/api/garmin/sync", { auto: true })).body.ran).toBe(false);
    await age(6);
    expect((await req("POST", "/api/garmin/sync", { auto: true })).body.ran).toBe(true);
    expect(calls()).toBe(before + 1);
    expect((await req("POST", "/api/garmin/sync", { auto: true })).body.ran).toBe(false);
  });

  it("pide las métricas de hoy más a menudo mientras por la mañana falte la noche", () => {
    const now = Date.parse("2026-12-18T07:00:00Z");
    const min = 60_000;
    const base = { now, lastFullAt: now - 60 * min, todayAt: now - 9 * min, todayHasSleep: false, localHour: 8 };
    // Sin la noche, por la mañana: otra vez a los pocos minutos (solo hoy).
    expect(wellnessDaysDue(base)).toBe(1);
    expect(wellnessDaysDue({ ...base, todayAt: now - 5 * min })).toBe(0);
    // Con la noche ya guardada: cada 30 min.
    expect(wellnessDaysDue({ ...base, todayHasSleep: true })).toBe(0);
    expect(wellnessDaysDue({ ...base, todayHasSleep: true, todayAt: now - 31 * min })).toBe(1);
    // Por la tarde ya no se insiste (sin reloj por la noche, por ejemplo).
    expect(wellnessDaysDue({ ...base, localHour: 15 })).toBe(0);
    // Cada 2 horas, hoy y ayer.
    expect(wellnessDaysDue({ ...base, lastFullAt: now - 121 * min })).toBe(2);
    expect(wellnessDaysDue({ ...base, lastFullAt: null, todayAt: null })).toBe(2);
  });

  it("con «Actualizar desde Garmin» toma la FC máxima, en reposo y el umbral de lactato", async () => {
    // Sin la opción no se piden.
    expect(bridge.calls.some((c) => c.path === "/hr-thresholds")).toBe(false);
    const p = await req("PATCH", "/api/performance/auto", { hrFromGarmin: true });
    expect(p.body.auto.hrFromGarmin).toBe(true);
    await req("POST", "/api/garmin/sync", {});
    const me = (await req("GET", "/api/me")).body;
    expect(me).toMatchObject({ lthr: 168, maxHr: 186, restHr: 46 });
    // Ciclismo con valores propios; carrera con el último umbral detectado (172).
    expect(me.zones.hr.find((s: { sport: string }) => s.sport === "bike")).toMatchObject({ lthr: 160, maxHr: 180, restHr: 46 });
    expect(me.zones.hr.find((s: { sport: string }) => s.sport === "run")).toMatchObject({ lthr: 172 });
    const perf = (await req("GET", "/api/performance")).body;
    expect(perf.garminHr.sports).toHaveLength(2);
    expect(perf.inUse.hr.bike.lthr).toBe(160);
    // No se vuelven a pedir antes de 2 horas.
    const n = bridge.calls.filter((c) => c.path === "/hr-thresholds").length;
    await req("POST", "/api/garmin/sync", {});
    expect(bridge.calls.filter((c) => c.path === "/hr-thresholds").length).toBe(n);
  });

  it("envía los entrenos estructurados de los próximos días al calendario de Garmin", async () => {
    const structure = {
      primaryMetric: "power",
      items: [
        { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.65 } },
        { type: "repeat", count: 3, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 480 }, target: { metric: "power", unit: "pct_ftp", low: 0.9, high: 0.95 } }] },
      ],
    };
    const w = await req("POST", "/api/workouts", { date: addDays(TODAY, 2), sport: "bike", title: "3 × 8' sweet spot", structure });
    await req("POST", "/api/workouts", { date: addDays(TODAY, 3), sport: "run", title: "Rodaje sin estructura" });
    await req("POST", "/api/workouts", { date: addDays(TODAY, 30), sport: "bike", title: "Lejano", structure });
    // Desactivado: no se envía nada.
    expect((await req("POST", "/api/garmin/workouts")).body).toEqual({ pushed: 0, deleted: 0, failed: 0, errors: [] });
    expect(bridge.garminWorkouts.size).toBe(0);

    const on = await req("PATCH", "/api/garmin/settings", { pushWorkouts: true });
    expect(on.body).toMatchObject({ pushed: 1, failed: 0 });
    const [first] = [...bridge.garminWorkouts.entries()];
    expect(first![1].date).toBe(addDays(TODAY, 2));
    const steps = first![1].workout.workoutSegments[0].workoutSteps;
    // FTP 250: 90-95 % → 225-238 W.
    expect(steps[1].workoutSteps[0]).toMatchObject({ targetValueOne: 225, targetValueTwo: 238 });
    expect((await req("GET", "/api/garmin")).body).toMatchObject({ pushWorkouts: true, pushedWorkouts: 1, workoutsError: null });

    // Sin cambios no se vuelve a enviar; al cambiar el FTP o el entreno, se sustituye.
    expect((await req("POST", "/api/garmin/workouts")).body.pushed).toBe(0);
    await req("PATCH", "/api/me", { ftp: 260 });
    const r = (await req("POST", "/api/garmin/workouts")).body;
    expect(r).toMatchObject({ pushed: 1 });
    expect(bridge.garminWorkouts.size).toBe(1);
    expect([...bridge.garminWorkouts.values()][0]!.workout.workoutSegments[0].workoutSteps[1].workoutSteps[0].targetValueOne).toBe(234);
    await req("PATCH", `/api/workouts/${w.body.id}`, { date: addDays(TODAY, 4) });
    await req("POST", "/api/garmin/workouts");
    expect([...bridge.garminWorkouts.values()].map((x) => x.date)).toEqual([addDays(TODAY, 4)]);

    // Al borrarlo en Trainiq se borra en Garmin; al desactivar, se quitan los que queden.
    await req("DELETE", `/api/workouts/${w.body.id}`);
    expect((await req("POST", "/api/garmin/workouts")).body).toMatchObject({ deleted: 1 });
    expect(bridge.garminWorkouts.size).toBe(0);
    const w2 = await req("POST", "/api/workouts", { date: addDays(TODAY, 1), sport: "bike", title: "Otro", structure });
    await req("POST", "/api/garmin/workouts");
    expect(bridge.garminWorkouts.size).toBe(1);
    expect((await req("PATCH", "/api/garmin/settings", { pushWorkouts: false })).body).toMatchObject({ deleted: 1 });
    expect(bridge.garminWorkouts.size).toBe(0);
    await req("DELETE", `/api/workouts/${w2.body.id}`);
  });

  it("envía a Garmin todo lo del calendario, también lo importado de TrainerPlan", async () => {
    const structure = { primaryMetric: "pace", items: [{ type: "step", kind: "active", duration: { type: "time", seconds: 1800 } }] };
    const own = await req("POST", "/api/workouts", { date: addDays(TODAY, 2), sport: "run", title: "Propio", structure });
    const imported = await req("POST", "/api/workouts", { date: addDays(TODAY, 3), sport: "run", title: "De TrainerPlan", structure });
    await handle.db.insert(trainerplanWorkouts).values({ userId, key: "k", tpId: "plan_workout:1", date: addDays(TODAY, 3), workoutId: imported.body.id, hash: "h" });
    await req("PATCH", "/api/garmin/settings", { pushWorkouts: true });
    const sent = [...bridge.garminWorkouts.values()].map((x) => x.workout.workoutName);
    expect(sent).toEqual(expect.arrayContaining(["Propio", "De TrainerPlan"]));
    // Una vez al día se vuelve a enviar aunque nada cambie (lo que entra en los 14 días).
    const later = await req("POST", "/api/workouts", { date: addDays(TODAY, 5), sport: "run", title: "Entra en la ventana", structure });
    await handle.db.delete(garminWorkouts).where(eq(garminWorkouts.workoutId, later.body.id));
    await handle.db.update(garminConnections).set({ workoutsPushedAt: new Date(Date.now() - 2 * 86400_000) }).where(eq(garminConnections.userId, userId));
    const log: string[] = [];
    await garminSvc.dailyPush({ db: handle.db, userId }, (m) => log.push(m));
    expect([...bridge.garminWorkouts.values()].map((x) => x.workout.workoutName)).toContain("Entra en la ventana");
    // El mismo día no se repite.
    const before = bridge.calls.length;
    await garminSvc.dailyPush({ db: handle.db, userId }, (m) => log.push(m));
    expect(bridge.calls.length).toBe(before);
    await req("DELETE", `/api/workouts/${later.body.id}`);
    await req("PATCH", "/api/garmin/settings", { pushWorkouts: false });
    await req("DELETE", `/api/workouts/${own.body.id}`);
    await req("DELETE", `/api/workouts/${imported.body.id}`);
  });

  it("envía la fuerza y la movilidad como entreno de Fuerza, con el ejercicio de Garmin", async () => {
    const own = await req("POST", "/api/exercises", { name: "Inversión de tobillo con goma", category: "mobility", primaryMuscles: ["calves"], equipment: ["band"] });
    const strength = {
      blocks: [
        { type: "single", exercises: [{ exerciseId: "goblet-squat", name: "Sentadilla goblet", sets: [1, 2, 3].map(() => ({ setType: "working", reps: 10, load: { type: "kg", value: 16 }, restS: 90 })) }] },
        { type: "single", exercises: [{ exerciseId: own.body.id, name: "Inversión de tobillo con goma", perSide: true, sets: [{ setType: "working", reps: 12 }] }] },
      ],
    };
    const w = await req("POST", "/api/workouts", { date: addDays(TODAY, 1), sport: "strength", title: "Fuerza y movilidad", strength });
    await req("PATCH", "/api/garmin/settings", { pushWorkouts: true });
    const sent = () => [...bridge.garminWorkouts.values()].find((x) => x.workout.workoutName === "Fuerza y movilidad")!.workout;
    expect(sent().sportType).toMatchObject({ sportTypeKey: "strength_training" });
    const [squat, ankle] = sent().workoutSegments[0].workoutSteps;
    expect(squat).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 3 });
    expect(squat.workoutSteps[0]).toMatchObject({ category: "SQUAT", exerciseName: "GOBLET_SQUAT", endConditionValue: 10, weightValue: 16 });
    expect(ankle).toMatchObject({ category: "WARM_UP", exerciseName: "", endConditionValue: 12 });

    // Al darle un ejercicio de Garmin a uno propio, se vuelve a enviar con él.
    expect((await req("PUT", `/api/exercises/${own.body.id}/garmin`, { garmin: { category: "SQUAT", name: "NO_EXISTE" } })).status).toBe(400);
    const found = (await req("GET", "/api/garmin/exercises?q=ankle%20dorsiflexion")).body;
    expect(found).toContainEqual({ category: "WARM_UP", name: "ANKLE_DORSIFLEXION_WITH_BAND" });
    await req("PUT", `/api/exercises/${own.body.id}/garmin`, { garmin: found[0] });
    expect((await req("POST", "/api/garmin/workouts")).body).toMatchObject({ pushed: 1 });
    expect(sent().workoutSegments[0].workoutSteps[1]).toMatchObject({ exerciseName: "ANKLE_DORSIFLEXION_WITH_BAND" });

    await req("PATCH", "/api/garmin/settings", { pushWorkouts: false });
    await req("DELETE", `/api/workouts/${w.body.id}`);
  });

  it("apunta en la fuerza planificada las series que registró el reloj", async () => {
    const day = addDays(TODAY, -4);
    const strength = {
      blocks: [
        { type: "single", exercises: [{ exerciseId: "goblet-squat", sets: [1, 2].map(() => ({ setType: "working", reps: 10, load: { type: "kg", value: 16 }, restS: 60 })) }] },
        { type: "single", exercises: [{ exerciseId: "plank", sets: [{ setType: "working", durationS: 45 }] }] },
      ],
    };
    const w = await req("POST", "/api/workouts", { date: day, sport: "strength", title: "Fuerza del reloj", strength });
    bridge.activities.push({
      activityId: 1020,
      name: "Fuerza del reloj",
      type: "strength_training",
      startTimeGMT: `${day} 17:00:00`,
      manual: false,
      sets: [{ reps: 10, weight: 16, duration: 40 }, { reps: 8, duration: 35 }, { duration: 50 }],
    } as never);
    await req("POST", "/api/garmin/sync", { days: 7 });
    const got = (await req("GET", `/api/workouts/${w.body.id}`)).body;
    expect(got.activityId).not.toBeNull();
    expect(got.strengthResult.sets).toEqual([
      { blockIdx: 0, exIdx: 0, setIdx: 0, done: true, reps: 10, loadKg: 16, durationS: null },
      // Sin peso en el reloj: el planificado.
      { blockIdx: 0, exIdx: 0, setIdx: 1, done: true, reps: 8, loadKg: 16, durationS: null },
      { blockIdx: 1, exIdx: 0, setIdx: 0, done: true, reps: null, loadKg: null, durationS: 50 },
    ]);
  });

  describe("movilidad con el reloj y gimnasio con la app el mismo día", () => {
    const sets = (n: number) => ({ blocks: [{ type: "single", exercises: [{ exerciseId: "goblet-squat", sets: Array.from({ length: n }, () => ({ setType: "working", reps: 10 })) }] }] });
    /** Gimnasio (creado antes) y movilidad de un día, y la movilidad del reloj a las 10:00 (45 min). */
    const setup = async (day: string, id: number, name: string) => {
      const gym = (await req("POST", "/api/workouts", { date: day, sport: "strength", title: "Gym torso", strength: sets(1) })).body;
      const mob = (await req("POST", "/api/workouts", { date: day, sport: "strength", title: "Movilidad", strength: sets(2) })).body;
      bridge.activities.push({ activityId: id, name, type: "strength_training", startTimeGMT: `${day} 10:00:00`, manual: false, sets: [{ reps: 10, duration: 40 }, { reps: 9, duration: 40 }] } as never);
      await req("POST", "/api/garmin/sync", { days: 14 });
      return { gym, mob };
    };
    const get = async (id: string) => (await req("GET", `/api/workouts/${id}`)).body;
    const session = (day: string) => ({
      startedAt: `${day}T10:46:00.000Z`,
      finishedAt: `${day}T11:26:00.000Z`,
      durationS: 2400,
      sets: [{ blockIdx: 0, exIdx: 0, setIdx: 0, done: true, reps: 8, loadKg: 20 }],
    });

    it("vincula la del reloj al entreno que se llama igual, no al primero", async () => {
      const day = addDays(TODAY, -8);
      const { gym, mob } = await setup(day, 1040, "Movilidad");
      expect((await get(gym.id)).activityId).toBeNull();
      const done = await get(mob.id);
      expect(done.activityId).not.toBeNull();
      expect(done.strengthResult.sets.map((x: { reps: number }) => x.reps)).toEqual([10, 9]);
    });

    it("al terminar en la app, devuelve la del reloj a su entreno y crea la suya con el pulso", async () => {
      const day = addDays(TODAY, -9);
      // Con otro nombre en Garmin se va al primero: el gimnasio.
      const { gym, mob } = await setup(day, 1041, "Fuerza");
      const watch = (await get(gym.id)).activityId;
      expect(watch).not.toBeNull();
      // El reloj ya había apuntado ahí las series de la movilidad.
      expect((await get(gym.id)).strengthResult.sets[0].reps).toBe(10);
      const r = await req("POST", `/api/workouts/${gym.id}/complete`, { result: session(day), rpe: 3, hr: Array(2400).fill(110) });
      expect(r.status).toBe(200);
      expect(r.body.activityId).not.toBe(watch);
      expect(r.body.strengthResult.sets[0]).toMatchObject({ reps: 8, loadKg: 20 });
      expect((await req("GET", `/api/activities/${r.body.activityId}`)).body).toMatchObject({ source: "manual", title: "Gym torso", durationS: 2400, avgHr: 110 });
      expect((await get(mob.id)).activityId).toBe(watch);
      // La siguiente sincronización apunta en la movilidad las series del reloj.
      await req("POST", "/api/garmin/sync", { days: 14 });
      expect((await get(mob.id)).strengthResult.sets.map((x: { reps: number }) => x.reps)).toEqual([10, 9]);
    });

    it("al mover a mano la del reloj, lo hecho en la app sigue hecho con su propia actividad", async () => {
      const day = addDays(TODAY, -10);
      const { gym, mob } = await setup(day, 1042, "Fuerza");
      const watch = (await get(gym.id)).activityId;
      await handle.db.update(workouts).set({ strengthResult: session(day), rpe: 3 }).where(eq(workouts.id, gym.id));
      expect((await req("PATCH", `/api/workouts/${mob.id}`, { activityId: watch })).status).toBe(200);
      const own = await get(gym.id);
      expect(own.activityId).not.toBeNull();
      expect(own.activityId).not.toBe(watch);
      expect(own.strengthResult.sets).toHaveLength(1);
      expect((await req("GET", `/api/activities/${own.activityId}`)).body).toMatchObject({ source: "manual", title: "Gym torso", durationS: 2400, rpe: 3 });
      expect((await get(mob.id)).activityId).toBe(watch);
    });

    it("al mover a mano la del reloj, sus series se van con ella", async () => {
      const day = addDays(TODAY, -11);
      const { gym, mob } = await setup(day, 1043, "Fuerza");
      const watch = (await get(gym.id)).activityId;
      await req("PATCH", `/api/workouts/${mob.id}`, { activityId: watch });
      expect(await get(gym.id)).toMatchObject({ activityId: null, strengthResult: null });
      await req("POST", "/api/garmin/sync", { days: 14 });
      expect((await get(mob.id)).strengthResult.sets).toHaveLength(2);
    });
  });

  describe("sube a Garmin la fuerza completada en Trainiq", () => {
    const strength = {
      blocks: [
        { type: "single", exercises: [{ exerciseId: "goblet-squat", name: "Sentadilla goblet", sets: [1, 2].map(() => ({ setType: "working", reps: 10, load: { type: "kg", value: 16 }, restS: 60 })) }] },
        { type: "single", exercises: [{ exerciseId: "plank", name: "Plancha", sets: [{ setType: "working", durationS: 45 }] }] },
      ],
    };
    const ago = (min: number) => new Date(Math.floor(Date.now() / 1000) * 1000 - min * 60_000);
    const gmt = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
    /** Completa una sesión que empezó hace `min` minutos y duró 20, registrada hace `savedMin`. */
    const complete = async (title: string, min: number, savedMin: number) => {
      const start = ago(min);
      const w = await req("POST", "/api/workouts", { date: today("Europe/Madrid"), sport: "strength", title, strength });
      const r = await req("POST", `/api/workouts/${w.body.id}/complete`, {
        result: {
          startedAt: new Date(start.getTime() + 528).toISOString(),
          finishedAt: new Date(start.getTime() + 1200_000).toISOString(),
          durationS: 1200,
          sets: [
            { blockIdx: 0, exIdx: 0, setIdx: 0, done: true, reps: 12, loadKg: 18 },
            { blockIdx: 0, exIdx: 0, setIdx: 1, done: false },
            { blockIdx: 1, exIdx: 0, setIdx: 0, done: true, durationS: 50 },
          ],
        },
      });
      const id: string = r.body.activityId;
      await handle.db.update(activities).set({ createdAt: ago(savedMin) }).where(eq(activities.id, id));
      return { id, start };
    };
    const sync = async () => (await req("POST", "/api/garmin/sync", { days: 7 })).body;
    const uploadOf = async (id: string) => (await handle.db.select().from(garminUploads).where(eq(garminUploads.activityId, id)))[0];
    const enable = async (sinceMin: number) => {
      await req("PATCH", "/api/garmin/settings", { pushActivities: true });
      await handle.db.update(garminConnections).set({ pushActivitiesSince: ago(sinceMin) }).where(eq(garminConnections.userId, userId));
    };

    it("solo si está activado, desde que se activó y tras esperar a la del reloj", async () => {
      const old = await complete("Anterior", 900, 880);
      await sync();
      expect(bridge.uploads).toHaveLength(0);

      expect((await req("PATCH", "/api/garmin/settings", {})).status).toBe(400);
      await enable(800);
      expect((await req("GET", "/api/garmin")).body).toMatchObject({ pushActivities: true, uploadedActivities: 0 });
      const s = await complete("Gym A", 700, 30);
      await sync();
      expect(bridge.uploads).toHaveLength(0); // aún no ha pasado la hora

      await handle.db.update(activities).set({ createdAt: ago(61) }).where(eq(activities.id, s.id));
      expect(await sync()).toMatchObject({ uploaded: 1, failed: 0 });
      expect(bridge.uploads.map((u) => u.name)).toEqual(["Gym A"]);
      expect(await uploadOf(s.id)).toMatchObject({ garminActivityId: "9001", startTime: s.start });
      expect(await uploadOf(old.id)).toBeUndefined();
      expect((await req("GET", "/api/garmin")).body).toMatchObject({ uploadedActivities: 1, activitiesError: null });

      const { messages, errors } = new Decoder(Stream.fromByteArray(bridge.uploads[0]!.fit)).read();
      expect(errors).toEqual([]);
      expect(messages.sessionMesgs![0]).toMatchObject({ startTime: s.start, sport: "training", subSport: "strengthTraining", totalElapsedTime: 1200 });
      const sets = messages.setMesgs!.filter((x) => x.setType === "active");
      expect(sets).toHaveLength(2); // la serie sin hacer no va
      expect(sets[0]).toMatchObject({ category: ["squat"], repetitions: 12, weight: 18 });
      expect(sets[1]).toMatchObject({ category: ["plank"], duration: 50 });
      expect(sets[1]!.repetitions).toBeUndefined();

      // La siguiente pasada la ve en Garmin: ni la importa ni la vuelve a subir.
      bridge.activities.push({ activityId: 9001, name: "Gym A", type: "strength_training", startTimeGMT: gmt(s.start), manual: false });
      const again = await sync();
      expect(again).toMatchObject({ imported: 0 });
      expect(again.uploaded).toBeUndefined();
      expect(again.merged).toBeUndefined();

      // Llega tarde la del reloj (con pulso): se queda esa y se quita la de Trainiq.
      bridge.activities.push({ activityId: 1030, name: "Fuerza", type: "strength_training", startTimeGMT: gmt(new Date(s.start.getTime() + 4000)), avgHr: 90, manual: false } as never);
      expect(await sync()).toMatchObject({ imported: 0, merged: 1 });
      expect(bridge.deletedActivities).toEqual(["9001"]);
      const [a] = await handle.db.select().from(activities).where(eq(activities.id, s.id));
      expect(a).toMatchObject({ externalId: "1030", avgHr: 150 });
    });

    it("a mano, una sesión ya completada: sin esperar y aunque sea anterior a activarlo", async () => {
      bridge.uploads.length = 0;
      bridge.uploadId = 9050;
      await req("PATCH", "/api/garmin/settings", { pushActivities: false });
      const s = await complete("De hoy", 400, 0);
      const [w] = (await req("GET", `/api/workouts?from=${addDays(TODAY, -1)}&to=${addDays(TODAY, 1)}`)).body.filter((x: { activityId: string }) => x.activityId === s.id);
      const url = `/api/workouts/${w.id}/garmin`;
      expect((await req("GET", url)).body).toEqual({ state: "pending", uploadedAt: null });
      bridge.uploadFails = true;
      expect((await req("POST", url)).status).toBe(502);
      bridge.uploadFails = false;
      expect((await req("POST", url)).body.state).toBe("uploaded");
      expect((await req("POST", url)).body.state).toBe("uploaded"); // no se repite
      expect(bridge.uploads.map((u) => u.name)).toEqual(["De hoy"]);
      expect(await uploadOf(s.id)).toMatchObject({ garminActivityId: "9050" });
      // Un plan sin hacer no se puede enviar.
      const plan = await req("POST", "/api/workouts", { date: TODAY, sport: "strength", title: "Plan", strength });
      expect((await req("GET", `/api/workouts/${plan.body.id}/garmin`)).body.state).toBe("unavailable");
      expect((await req("POST", `/api/workouts/${plan.body.id}/garmin`)).status).toBe(400);
      // Con la del reloj ya en Garmin, tampoco.
      const watch = await complete("Con reloj a mano", 300, 0);
      bridge.activities.push({ activityId: 1040, name: "Fuerza", type: "strength_training", startTimeGMT: gmt(new Date(watch.start.getTime() + 180_000)), duration: 1100, avgHr: 90, manual: false } as never);
      const [ww] = await handle.db.select().from(workouts).where(eq(workouts.activityId, watch.id));
      expect((await req("POST", `/api/workouts/${ww!.id}/garmin`)).status).toBe(409);
      expect(bridge.uploads).toHaveLength(1);
      await enable(800);
      bridge.uploadId = 9001;
    });

    it("no la sube si se grabó con el reloj, aunque no empezara a la vez", async () => {
      const s = await complete("Con reloj", 600, 580);
      bridge.activities.push({ activityId: 1031, name: "Cardio", type: "indoor_cardio", startTimeGMT: gmt(new Date(s.start.getTime() - 300_000)), duration: 1500, avgHr: 100, manual: false } as never);
      expect((await sync()).uploaded).toBeUndefined();
      expect(await uploadOf(s.id)).toBeUndefined();
    });

    it("reintenta si falla y la reconoce aunque Garmin no dé su id", async () => {
      const s = await complete("Movilidad", 500, 480);
      bridge.uploadFails = true;
      expect((await sync()).errors.join()).toContain("Garmin no aceptó la actividad");
      expect((await req("GET", "/api/garmin")).body.activitiesError).toContain("Movilidad");
      expect(await uploadOf(s.id)).toMatchObject({ attempts: 1, uploadedAt: null });
      bridge.uploadFails = false;
      bridge.uploadId = null;
      expect(await sync()).toMatchObject({ uploaded: 1 });
      expect((await req("GET", "/api/garmin")).body.activitiesError).toBeNull();
      expect((await uploadOf(s.id))!.garminActivityId).toBeNull();
      bridge.activities.push({ activityId: 9002, name: "Fuerza", type: "strength_training", startTimeGMT: gmt(s.start), avgHr: null, manual: false } as never);
      const r = await sync();
      expect(r).toMatchObject({ imported: 0 });
      expect(r.merged).toBeUndefined();
      expect((await uploadOf(s.id))!.garminActivityId).toBe("9002");
      expect(bridge.names).toEqual({ "9002": "Movilidad" }); // Garmin la había dejado como «Fuerza»

      // Borrada en Trainiq: la de Garmin no vuelve a importarse.
      await req("DELETE", `/api/activities/${s.id}`);
      expect(await sync()).toMatchObject({ imported: 0 });
      await req("PATCH", "/api/garmin/settings", { pushActivities: false });
    });
  });

  it("no vuelve a importar una actividad de Garmin borrada en Trainiq", async () => {
    const list = (await req("GET", `/api/activities?from=${addDays(TODAY, -3)}&to=${TODAY}`)).body;
    const ride = list.find((a: { title: string }) => a.title === "Rodillo Garmin");
    expect((await req("DELETE", `/api/activities/${ride.id}`)).status).toBe(204);
    const r = await garminSvc.sync({ db: handle.db, userId }, { days: 10 });
    expect(r.failed).toBe(0);
    const after = (await req("GET", `/api/activities?from=${addDays(TODAY, -3)}&to=${TODAY}`)).body;
    expect(after.find((a: { title: string }) => a.title === "Rodillo Garmin")).toBeUndefined();
  });

  it("marca la conexión para volver a conectar si la sesión caduca", async () => {
    bridge.expired = true;
    const r = await req("POST", "/api/garmin/sync", {});
    expect(r.status).toBe(409);
    expect((await req("GET", "/api/garmin")).body.status).toBe("reauth");
    bridge.expired = false;
    await req("POST", "/api/garmin/connect", { email: "a@x.es", password: "buena" });
    expect((await req("GET", "/api/garmin")).body.status).toBe("connected");
    expect((await req("DELETE", "/api/garmin")).status).toBe(204);
    expect((await req("GET", "/api/garmin")).body.connected).toBe(false);
  });
});
