import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { activities, type Lap } from "../src/db/schema.js";
import { seedExercises } from "../src/services/exercises.js";
import { makeFit } from "./fit-fixture.js";

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
const TODAY = today("Europe/Madrid");

const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${auth}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};

function multipart(name: string, bytes: Uint8Array) {
  const boundary = "----trainiq";
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, Buffer.from(bytes), tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  await seedExercises(handle.db);
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40) });
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("autenticación", () => {
  it("registra al primer usuario y cierra el registro", async () => {
    const r = await req("POST", "/api/auth/register", { email: "Yo@Example.com", password: "supersecreta", name: "Atleta" }, "");
    expect(r.status).toBe(200);
    token = r.body.token;
    expect(r.body.user.email).toBe("yo@example.com");
    expect(r.body.user.passwordHash).toBeUndefined();
    const again = await req("POST", "/api/auth/register", { email: "otro@example.com", password: "supersecreta", name: "B" }, "");
    expect(again.status).toBe(403);
    expect((await req("POST", "/api/auth/login", { email: "yo@example.com", password: "mala-clave" }, "")).status).toBe(401);
    expect((await req("GET", "/api/me", undefined, "")).status).toBe(401);
  });

  it("guarda umbrales", async () => {
    const r = await req("PATCH", "/api/me", { ftp: 250, lthr: 165, thresholdPace: 250, css: 100 });
    expect(r.status).toBe(200);
    expect(r.body.ftp).toBe(250);
  });

  it("guarda el proyecto de Claude del coach (solo enlaces de proyecto) y se puede quitar", async () => {
    expect((await req("PATCH", "/api/me", { claudeProjectUrl: "https://ejemplo.com/x" })).status).toBe(400);
    const url = "https://claude.ai/project/0193a6f2-1c2d-7e8f-9a0b-1c2d3e4f5a6b";
    expect((await req("PATCH", "/api/me", { claudeProjectUrl: ` ${url} ` })).body.claudeProjectUrl).toBe(url);
    expect((await req("GET", "/api/me")).body.claudeProjectUrl).toBe(url);
    expect((await req("PATCH", "/api/me", { claudeProjectUrl: null })).body.claudeProjectUrl).toBeNull();
  });
});

describe("entrenos y fuerza", () => {
  it("crea un entreno estructurado y estima TSS", async () => {
    const r = await req("POST", "/api/workouts", {
      date: TODAY,
      sport: "bike",
      title: "4x5' umbral",
      structure: {
        primaryMetric: "power",
        items: [
          { type: "step", kind: "warmup", duration: { type: "time", seconds: 900 }, target: { metric: "power", unit: "pct_ftp", low: 0.55, high: 0.65 } },
          { type: "repeat", count: 4, steps: [
            { type: "step", kind: "active", duration: { type: "time", seconds: 300 }, target: { metric: "power", unit: "pct_ftp", low: 0.98, high: 1.02 } },
            { type: "step", kind: "recovery", duration: { type: "time", seconds: 180 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.5 } },
          ] },
          { type: "step", kind: "cooldown", duration: { type: "time", seconds: 600 } },
        ],
      },
    });
    expect(r.status).toBe(201);
    expect(r.body.plannedDurationS).toBe(900 + 4 * 480 + 600);
    expect(r.body.plannedTss).toBeGreaterThan(40);
  });

  it("da a MapRide los entrenos de bici estructurados en su formato", async () => {
    const r = await req("GET", `/api/mapride/workouts?from=${TODAY}&to=${TODAY}`);
    expect(r.status).toBe(200);
    expect(r.body.ftp).toBe(250);
    const w = r.body.workouts.find((x: { title: string }) => x.title === "4x5' umbral");
    expect(w).toMatchObject({ date: TODAY, done: false, workout: { format: "mapride", author: "Trainiq" } });
    expect(w.workout.steps).toHaveLength(1 + 8 + 1);
    expect(w.workout.steps[0]).toMatchObject({ durationS: 900, intensity: "warmup", target: { kind: "ftp", start: 0.6, end: 0.6 } });
    expect(w.workout.steps[1]).toMatchObject({ durationS: 300, target: { kind: "ftp", start: 1 }, repeat: { index: 1, of: 4 } });
    expect(w.workout.steps[9]).toMatchObject({ intensity: "cooldown" });
    expect((await req("GET", `/api/mapride/workouts?from=${TODAY}&to=2099-01-01`)).status).toBe(400);
  });

  it("da a MapRide un entreno concreto para el enlace «Abrir en MapRide»", async () => {
    const list = await req("GET", `/api/mapride/workouts?from=${TODAY}&to=${TODAY}`);
    const id = list.body.workouts.find((x: { title: string }) => x.title === "4x5' umbral").id;
    const r = await req("GET", `/api/mapride/workouts/${id}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id, ftp: 250, workout: { format: "mapride" } });
    expect(r.body.workout.steps).toHaveLength(10);
    // Uno que no es de bici con estructura no se puede abrir en MapRide.
    const run = (await req("POST", "/api/workouts", { date: TODAY, sport: "run", title: "Rodaje" })).body;
    expect((await req("GET", `/api/mapride/workouts/${run.id}`)).status).toBe(404);
  });

  it("da a MapRide los datos del ciclista", async () => {
    const r = await req("GET", "/api/mapride/athlete");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ftp: 250 });
    expect(Object.keys(r.body).sort()).toEqual(["ftp", "lthr", "maxHr", "restHr", "updatedAt", "weightKg"]);
    const w = await req("GET", `/api/mapride/workouts?from=${TODAY}&to=${TODAY}`);
    expect(w.body.athlete).toEqual(r.body);
  });

  it("rechaza datos inválidos", async () => {
    const r = await req("POST", "/api/workouts", { date: "hoy", sport: "bike", title: "x" });
    expect(r.status).toBe(400);
  });

  it("busca ejercicios sin tildes", async () => {
    const r = await req("GET", "/api/exercises?q=sentadilla bulgara");
    // La de Trainiq va la primera; detrás, las variantes de MoveKit.
    const ids = r.body.map((e: { id: string }) => e.id);
    expect(ids[0]).toBe("bulgarian-split-squat");
    expect(ids).toContain("mk-barbell-bulgarian-split-squat");
    const m = await req("GET", "/api/exercises?muscle=calves&category=isolation");
    expect(m.body.length).toBeGreaterThanOrEqual(3);
  });
});

describe("actividades .fit", () => {
  it("importa, calcula TSS por potencia, vincula y no duplica", async () => {
    const start = new Date(`${TODAY}T08:00:00+01:00`);
    const fit = makeFit({ start, minutes: 60, watts: 250, hr: 150 });
    const mp = multipart("salida.fit", fit);
    const res = await app.inject({ method: "POST", url: "/api/activities/upload", headers: { authorization: `Bearer ${token}`, "content-type": mp.contentType }, payload: mp.payload });
    expect(res.statusCode).toBe(200);
    const [result] = res.json().results;
    expect(result.duplicate).toBe(false);
    expect(result.matchedWorkoutId).toBeTruthy();

    const a = await req("GET", `/api/activities/${result.activityId}`);
    expect(a.body.sport).toBe("bike");
    expect(a.body.tssMethod).toBe("power");
    expect(a.body.tss).toBeCloseTo(100, 0);
    expect(a.body.date).toBe(TODAY);
    // Análisis como TrainingPeaks: trabajo, IV, temperatura, bajada y VAM.
    expect(a.body.analysis).toMatchObject({ workKj: 900, variabilityIndex: 1, temperature: { min: 18, max: 22 }, elevationGainM: 40, elevationLossM: 35, vam: 40 });
    expect(a.body.analysis.efficiencyFactor).toBeCloseTo(250 / 150, 2);

    const s = await req("GET", `/api/activities/${result.activityId}/streams?points=100`);
    expect(s.body.t).toHaveLength(100);
    expect(s.body.power[10]).toBe(250);

    // Máximos: 250 W constantes, 60 min → hasta la ventana de 1 h.
    const peaks = await req("GET", `/api/activities/${result.activityId}/peaks`);
    expect(peaks.body.power.at(-1)).toMatchObject({ durationS: 3600 });
    expect(peaks.body.power[0].value).toBeCloseTo(250, 0);

    const res2 = await app.inject({ method: "POST", url: "/api/activities/upload", headers: { authorization: `Bearer ${token}`, "content-type": mp.contentType }, payload: mp.payload });
    expect(res2.json().results[0].duplicate).toBe(true);
  });

  it("informa de ficheros no válidos", async () => {
    const mp = multipart("roto.fit", new Uint8Array([1, 2, 3]));
    const res = await app.inject({ method: "POST", url: "/api/activities/upload", headers: { authorization: `Bearer ${token}`, "content-type": mp.contentType }, payload: mp.payload });
    expect(res.json().results[0].error).toMatch(/fit/);
  });
});

describe("portada y calendario", () => {
  it("devuelve forma, semana y calendario", async () => {
    await req("POST", "/api/events", { date: addDays(TODAY, 60), name: "Maratón", type: "race", priority: "A", sport: "run", distanceM: 42195 });
    const d = await req("GET", "/api/dashboard");
    expect(d.status).toBe(200);
    expect(d.body.form.ctl).toBeGreaterThan(0);
    expect(d.body.nextKeyEvent.daysToGo).toBe(60);
    expect(d.body.week.compliance.completed).toBe(1);
    const c = await req("GET", `/api/calendar?from=${TODAY}&to=${TODAY}`);
    const day = c.body.days[0];
    expect(day.workouts[0].status).toBe("completed");
    // Cumplimiento como TrainingPeaks: realizado frente a planificado.
    // Plan 57 min (3420 s), hecho 60 min → 105 %, verde.
    expect(day.workouts[0].compliance).toEqual({ basis: "duration", pct: 105, color: "green" });
    expect(day.workouts[0].activity.tss).toBeCloseTo(100, 0);
  });

  it("guarda notas del día y las muestra en el calendario", async () => {
    const n = await req("POST", "/api/notes", { date: addDays(TODAY, 3), title: "Para la entrenadora", body: "Molestia leve en el gemelo izquierdo tras la calidad." });
    expect(n.status).toBe(201);
    const c = await req("GET", `/api/calendar?from=${addDays(TODAY, 3)}&to=${addDays(TODAY, 3)}`);
    expect(c.body.days[0].notes).toMatchObject([{ id: n.body.id, title: "Para la entrenadora" }]);
    expect((await req("PATCH", `/api/notes/${n.body.id}`, { body: "Ya está bien." })).body.body).toBe("Ya está bien.");
    expect((await req("DELETE", `/api/notes/${n.body.id}`)).status).toBe(204);
    expect((await req("GET", `/api/notes/${n.body.id}`)).status).toBe(404);
  });

  it("guarda el subtipo del evento y lo devuelve por id", async () => {
    const e = await req("POST", "/api/events", { date: addDays(TODAY, 30), name: "Triatlón de Elche", sport: "brick", subtype: "triathlon", priority: "B" });
    expect(e.status).toBe(201);
    const got = await req("GET", `/api/events/${e.body.id}`);
    expect(got.body).toMatchObject({ name: "Triatlón de Elche", sport: "brick", subtype: "triathlon", priority: "B" });
    const up = await req("PATCH", `/api/events/${e.body.id}`, { subtype: "duathlon" });
    expect(up.body.subtype).toBe("duathlon");
  });
});

describe("entreno hecho en varias partes y datos editados", () => {
  const D = addDays(TODAY, -20);
  it("vincula varias actividades, suma las partes y no las saca sueltas", async () => {
    const w = await req("POST", "/api/workouts", { date: D, sport: "bike", title: "Rodillo Z2", plannedDurationS: 5400, plannedDistanceM: 41200, plannedTss: 60 });
    const at = (h: string) => new Date(`${D}T${h}:00+01:00`).toISOString();
    const p1 = (await req("POST", "/api/activities", { sport: "bike", startTime: at("18:00"), durationS: 660, distanceM: 6000, avgPower: 168 })).body.activity;
    const p2 = (await req("POST", "/api/activities", { sport: "bike", startTime: at("23:15"), durationS: 2280, distanceM: 17200, avgPower: 180 })).body.activity;
    // La primera se vincula sola; la segunda queda suelta (el entreno ya tenía actividad).
    expect((await req("GET", `/api/workouts/${w.body.id}`)).body.activityIds).toEqual([p1.id]);

    const up = await req("PATCH", `/api/workouts/${w.body.id}`, { addActivityId: p2.id });
    expect(up.body.activityIds).toEqual([p1.id, p2.id]);
    const day = (await req("GET", `/api/calendar?from=${D}&to=${D}`)).body.days[0];
    expect(day.activities).toHaveLength(0);
    const cw = day.workouts[0];
    expect(cw.parts.map((p: { id: string }) => p.id)).toEqual([p1.id, p2.id]);
    expect(cw.activity.durationS).toBe(2940);
    expect(cw.activity.distanceM).toBe(23200);
    expect(cw.activity.avgPower).toBeCloseTo((168 * 660 + 180 * 2280) / 2940, 1);
    expect(cw.compliance).toMatchObject({ basis: "duration", pct: 54 });

    // Quitar la principal: la otra parte pasa a serlo.
    const rm = await req("PATCH", `/api/workouts/${w.body.id}`, { removeActivityId: p1.id });
    expect(rm.body.activityId).toBe(p2.id);
    expect(rm.body.activityIds).toEqual([p2.id]);
    // Las partes van por hora aunque la principal sea la última.
    const again = await req("PATCH", `/api/workouts/${w.body.id}`, { addActivityId: p1.id });
    expect(again.body.activityId).toBe(p2.id);
    expect(again.body.activityIds).toEqual([p1.id, p2.id]);
    const cal = (await req("GET", `/api/calendar?from=${D}&to=${D}`)).body.days[0].workouts[0];
    expect(cal.parts.map((p: { id: string }) => p.id)).toEqual([p1.id, p2.id]);
    await req("PATCH", `/api/workouts/${w.body.id}`, { removeActivityId: p1.id });
    // Vincular otra vez la primera y desvincular todo con activityId null.
    await req("PATCH", `/api/workouts/${w.body.id}`, { addActivityId: p1.id });
    const none = await req("PATCH", `/api/workouts/${w.body.id}`, { activityId: null });
    expect(none.body.activityIds).toEqual([]);
    const loose = (await req("GET", `/api/calendar?from=${D}&to=${D}`)).body.days[0].activities;
    expect(loose).toHaveLength(2);
  });

  it("edita los datos de lo hecho: tiempo, km, TSS a mano y vuelta al calculado", async () => {
    const a = (await req("POST", "/api/activities", { sport: "bike", startTime: new Date(`${D}T09:00:00+01:00`).toISOString(), durationS: 3600, avgPower: 200 })).body.activity;
    const tss0 = a.tss;
    const longer = await req("PATCH", `/api/activities/${a.id}`, { durationS: 5400, distanceM: 45000, elevationGainM: 300, calories: 1100 });
    expect(longer.status).toBe(200);
    expect(longer.body).toMatchObject({ durationS: 5400, distanceM: 45000, elevationGainM: 300, calories: 1100 });
    expect(longer.body.tss).toBeGreaterThan(tss0);
    const manual = await req("PATCH", `/api/activities/${a.id}`, { tss: 80 });
    expect(manual.body).toMatchObject({ tss: 80, tssMethod: "manual" });
    expect(manual.body.intensityFactor).toBeCloseTo(Math.sqrt(80 / 150), 2);
    // Un TSS a mano no lo pisa otro cambio (ni recalcular tras cambiar el FTP).
    expect((await req("PATCH", `/api/activities/${a.id}`, { avgPower: 220 })).body.tss).toBe(80);
    const re = await req("POST", "/api/me/recompute-tss");
    expect(re.status).toBe(200);
    expect((await req("GET", `/api/activities/${a.id}`)).body.tss).toBe(80);
    const auto = await req("PATCH", `/api/activities/${a.id}`, { tss: null });
    expect(auto.body.tssMethod).not.toBe("manual");
    expect(auto.body.tss).toBeGreaterThan(80);
    expect((await req("PATCH", `/api/activities/${a.id}`, { durationS: -5 })).status).toBe(400);
  });

  it("recalcula el ritmo medio al corregir la distancia o el tiempo", async () => {
    // Media maratón que el GPS dejó en 20,89 km.
    const a = (await req("POST", "/api/activities", { sport: "run", startTime: new Date(`${D}T10:00:00+01:00`).toISOString(), durationS: 6000, distanceM: 20890, avgHr: 156 })).body.activity;
    const patch = async (body: unknown) => (await req("PATCH", `/api/activities/${a.id}`, body)).body;
    expect((await patch({ distanceM: 21097 })).avgSpeed).toBeCloseTo(21097 / 6000, 4);
    expect((await req("GET", `/api/activities/${a.id}`)).body.avgSpeed).toBeCloseTo(21097 / 6000, 4);
    // Manda el tiempo en movimiento si lo hay.
    expect((await patch({ movingTimeS: 5900 })).avgSpeed).toBeCloseTo(21097 / 5900, 4);
    expect((await patch({ movingTimeS: null, durationS: 6100 })).avgSpeed).toBeCloseTo(21097 / 6100, 4);
    // Con el TSS fijado a mano también, y otros datos no lo tocan.
    expect((await patch({ tss: 100, distanceM: 21000 })).avgSpeed).toBeCloseTo(21000 / 6100, 4);
    await handle.db.update(activities).set({ avgSpeed: 3.3 }).where(eq(activities.id, a.id));
    expect((await patch({ avgHr: 150, distanceM: 21000 })).avgSpeed).toBeCloseTo(3.3, 4);
    expect((await patch({ distanceM: null })).avgSpeed).toBeNull();
  });

  it("la migración 0035 repara solo los ritmos que se quedaron con la distancia original", async () => {
    const make = async (over: Partial<typeof activities.$inferInsert>) => {
      const id = (await req("POST", "/api/activities", { sport: "run", startTime: new Date(`${D}T11:00:00+01:00`).toISOString(), durationS: 6000, distanceM: 21090 })).body.activity.id as string;
      const lap = { startOffsetS: 0, durationS: 6000, distanceM: 20890, avgHr: null, maxHr: null, avgPower: null, avgSpeed: null, avgCadence: null } as Lap;
      await handle.db.update(activities).set({ source: "garmin", movingTimeS: 6000, avgSpeed: 20890 / 6000, laps: [lap], ...over }).where(eq(activities.id, id));
      return id;
    };
    const edited = await make({});
    const intact = await make({ distanceM: 20890, avgSpeed: 3.48 });
    // Ritmo del reloj con otro criterio (p. ej. natación sin descansos): no se toca.
    const other = await make({ avgSpeed: 3.8 });
    const noLaps = await make({ laps: null });
    const manual = await make({ source: "manual", laps: null });
    await handle.db.execute(sql.raw(readFileSync(new URL("../drizzle/0035_ritmo_distancia_editada.sql", import.meta.url), "utf8")));
    const speed = async (id: string) => (await req("GET", `/api/activities/${id}`)).body.avgSpeed;
    expect(await speed(edited)).toBeCloseTo(21090 / 6000, 4);
    expect(await speed(intact)).toBeCloseTo(3.48, 4);
    expect(await speed(other)).toBeCloseTo(3.8, 4);
    expect(await speed(noLaps)).toBeCloseTo(20890 / 6000, 4);
    expect(await speed(manual)).toBeCloseTo(21090 / 6000, 4);
  });
});

describe("MCP", () => {
  let apiToken = "";
  const mcp = async (method: string, params: unknown = {}) => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

  it("crea un token personal", async () => {
    const r = await req("POST", "/api/tokens", { name: "Claude" });
    apiToken = r.body.token;
    expect(apiToken).toMatch(/^tiq_/);
    expect((await mcp("tools/list")).status).toBe(200);
    apiToken = "tiq_falso";
    expect((await mcp("tools/list")).status).toBe(401);
    apiToken = r.body.token;
  });

  it("lista herramientas y crea un entreno de fuerza", async () => {
    const list = await mcp("tools/list");
    const names = list.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("create_strength_workout");
    expect(names).toContain("get_dashboard");

    const call = await mcp("tools/call", {
      name: "create_strength_workout",
      arguments: {
        date: addDays(TODAY, 1),
        title: "Fuerza A",
        blocks: [
          { type: "single", exercises: [{ exerciseId: "back-squat", sets: [{ reps: 5, load: { type: "pct_1rm", value: 0.8 }, restS: 150 }, { reps: 5, load: { type: "pct_1rm", value: 0.8 }, restS: 150 }] }] },
          { type: "superset", rounds: 3, exercises: [{ exerciseId: "pull-up", sets: [{ reps: 6 }] }, { exerciseId: "plank", sets: [{ durationS: 45 }] }] },
        ],
      },
    });
    expect(call.body.result.isError).toBeFalsy();
    const w = JSON.parse(call.body.result.content[0].text);
    expect(w.sport).toBe("strength");
    expect(w.strength.blocks[0].exercises[0].name).toBe("Sentadilla trasera con barra");
    expect(w.summary.totalSets).toBe(8);

    const th = await mcp("tools/call", { name: "update_athlete_thresholds", arguments: { css: 120, recomputeTss: true } });
    expect(th.body.result.isError, th.body.result.content[0].text).toBeFalsy();
    expect(JSON.parse(th.body.result.content[0].text).user.css).toBe(120);

    const bad = await mcp("tools/call", { name: "create_strength_workout", arguments: { date: TODAY, title: "x", blocks: [{ type: "single", exercises: [{ exerciseId: "no-existe", sets: [{ reps: 1 }] }] }] } });
    expect(bad.body.result.isError).toBe(true);
  });

  it("zonas por disciplina: Stryd en carrera y get_zones", async () => {
    const bad = await req("PATCH", "/api/me", { zones: { power: [{ sport: "run", method: "no-existe" }] } });
    expect(bad.status).toBe(400);
    const zones = {
      hr: [{ sport: "default", method: "friel_run" }, { sport: "bike", method: "friel_bike", lthr: 158 }],
      power: [{ sport: "default", method: "coggan" }, { sport: "run", method: "stryd", threshold: 300 }],
      pace: [],
    };
    const r = await req("PATCH", "/api/me", { zones });
    expect(r.status).toBe(200);
    expect(r.body.zones.power[1]).toMatchObject({ sport: "run", threshold: 300 });

    const run = await req("POST", "/api/activities", { sport: "run", startTime: `${addDays(TODAY, -3)}T08:00:00Z`, durationS: 3600, distanceM: 12_000, avgPower: 286 });
    expect(run.body.activity.tssMethod).toBe("power");
    expect(run.body.activity.tss).toBeCloseTo(100, -1); // 286 · 1,05 ≈ 300 W = CP

    const z = await mcp("tools/call", { name: "get_zones", arguments: {} });
    const out = JSON.parse(z.body.result.content[0].text);
    const power = out.zones.find((k: { kind: string }) => k.kind === "power");
    const runSet = power.sets.find((s: { sport: string }) => s.sport === "run");
    expect(runSet.model).toMatch(/Stryd/);
    expect(runSet.zones[0]).toEqual({ name: "Z1 Easy", min: 195, max: 240 });
    const hr = out.zones.find((k: { kind: string }) => k.kind === "hr");
    expect(hr.sets.find((s: { sport: string }) => s.sport === "bike").thresholds.lthr).toBe(158);
    // La CSS del perfil aparece como natación aunque no se haya añadido la disciplina.
    expect(out.zones.find((k: { kind: string }) => k.kind === "pace").sets.map((s: { sport: string }) => s.sport)).toContain("swim");
    expect(out.models.some((m: { id: string }) => m.id === "stryd")).toBe(true);
  });

  it("lee el calendario", async () => {
    const r = await mcp("tools/call", { name: "get_calendar", arguments: { from: TODAY, to: addDays(TODAY, 1) } });
    const cal = JSON.parse(r.body.result.content[0].text);
    expect(cal.days).toHaveLength(2);
    expect(cal.days[1].workouts[0].title).toBe("Fuerza A");
  });
});
