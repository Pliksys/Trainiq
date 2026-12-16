import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { seedExercises } from "../src/services/exercises.js";

const TODAY = today("Europe/Madrid");

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};

const strength = {
  blocks: [{ type: "single", exercises: [{ exerciseId: "back-squat", name: "Sentadilla", sets: [{ setType: "working", reps: 5, load: { type: "kg", value: 80 } }] }] }],
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  await seedExercises(handle.db);
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40) });
  token = (await req("POST", "/api/auth/register", { email: "f@x.es", password: "supersecreta", name: "F" })).body.token;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Fuerza: vídeos y modo entrenamiento", () => {
  it("pone vídeo a un ejercicio del catálogo solo para este usuario", async () => {
    const id = (await req("GET", "/api/exercises?q=sentadilla&limit=1")).body[0].id;
    const r = await req("PUT", `/api/exercises/${id}/video`, { videoUrl: "https://youtu.be/dQw4w9WgXcQ" });
    expect(r.body.videoUrl).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect((await req("GET", `/api/exercises/videos?ids=${id},otro`)).body).toEqual({ [id]: "https://youtu.be/dQw4w9WgXcQ" });
    expect((await req("PUT", `/api/exercises/${id}/video`, { videoUrl: null })).body.videoUrl ?? null).toBeNull();
    expect((await req("PUT", `/api/exercises/${id}/video`, { videoUrl: "nope" })).status).toBe(400);
  });

  it("guarda el vídeo del entreno y al terminar el modo guiado queda hecho", async () => {
    // Dos entrenos de fuerza el mismo día: la actividad debe ir al que se ha hecho.
    const other = (await req("POST", "/api/workouts", { date: TODAY, sport: "strength", title: "Movilidad", strength })).body;
    const w = (await req("POST", "/api/workouts", { date: TODAY, sport: "strength", title: "Gym A", strength, videoUrl: "https://www.instagram.com/reel/C1aBcD2eF3g/" })).body;
    expect(w.videoUrl).toBe("https://www.instagram.com/reel/C1aBcD2eF3g/");
    const result = {
      startedAt: `${TODAY}T07:00:00.000Z`,
      finishedAt: `${TODAY}T07:40:00.000Z`,
      durationS: 2280,
      sets: [{ blockIdx: 0, exIdx: 0, setIdx: 0, done: true, reps: 6, loadKg: 82.5 }],
    };
    const r = await req("POST", `/api/workouts/${w.id}/complete`, { result, rpe: 7, feel: 4 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ rpe: 7, feel: 4, strengthResult: { durationS: 2280 } });
    expect(r.body.activityId).toBeTruthy();
    const cal = (await req("GET", `/api/calendar?from=${TODAY}&to=${TODAY}`)).body.days[0].workouts;
    const done = cal.find((x: { id: string }) => x.id === w.id);
    expect(done.status).not.toBe("planned");
    expect(done.activity.durationS).toBe(2280);
    expect(cal.find((x: { id: string }) => x.id === other.id).activityId).toBeNull();
    // Un entreno sin bloques de fuerza no se hace en modo guiado.
    const run = (await req("POST", "/api/workouts", { date: TODAY, sport: "run", title: "Rodaje", plannedDurationS: 1800 })).body;
    expect((await req("POST", `/api/workouts/${run.id}/complete`, { result })).status).toBe(400);
  });
});

describe("Fuerza: análisis de la sesión", () => {
  const sq = (kg: number, reps: number) => ({
    blocks: [{ type: "single", exercises: [{ exerciseId: "back-squat", name: "Sentadilla", sets: [{ setType: "working", reps, load: { type: "kg", value: kg } }, { setType: "working", reps, load: { type: "kg", value: kg } }] }] }],
  });
  const done = async (date: string, kg: number, reps: number) => {
    const w = (await req("POST", "/api/workouts", { date, sport: "strength", title: "Pierna", strength: sq(kg, reps) })).body;
    const result = { startedAt: `${date}T07:00:00.000Z`, finishedAt: `${date}T07:40:00.000Z`, durationS: 2400, sets: [0, 1].map((i) => ({ blockIdx: 0, exIdx: 0, setIdx: i, done: true, reps, loadKg: kg })) };
    expect((await req("POST", `/api/workouts/${w.id}/complete`, { result, rpe: 8 })).status).toBe(200);
    return w.id as string;
  };

  it("devuelve series, músculos, rangos y récords frente a sesiones anteriores", async () => {
    await done("2026-11-02", 90, 6);
    const id = await done("2026-11-09", 100, 6);
    const r = await req("GET", `/api/workouts/${id}/strength`);
    expect(r.status).toBe(200);
    expect(r.body.source).toBe("result");
    expect(r.body.totals).toMatchObject({ exercises: 1, sets: 2, reps: 12, volumeKg: 1200 });
    expect(r.body.exercises[0].records.map((x: { kind: string }) => x.kind)).toEqual(["weight", "e1rm", "volume"]);
    expect(r.body.muscles[0]).toMatchObject({ muscle: "quadriceps", sets: 2, level: 3 });
    expect(r.body.repRanges.find((x: { key: string }) => x.key === "4-7").sets).toBe(2);
    expect(r.body.rpe).toBe(8);
  });

  it("rechaza entrenos que no son de fuerza", async () => {
    const w = (await req("POST", "/api/workouts", { date: TODAY, sport: "run", title: "Rodaje" })).body;
    expect((await req("GET", `/api/workouts/${w.id}/strength`)).status).toBe(400);
  });
});

describe("Ejercicios: imágenes e historial", () => {
  it("el catálogo trae sus fotos y el usuario puede poner su imagen o GIF", async () => {
    const [ex] = (await req("GET", "/api/exercises/by-ids?ids=back-squat")).body;
    expect(ex.images).toHaveLength(1);
    expect(ex.images[0]).toMatch(/^https:\/\/static\.exercisedb\.dev\/media\/.+\.gif$/);
    const catalogImage = ex.images[0];
    const r = await req("PUT", "/api/exercises/back-squat/image", { imageUrl: "https://example.com/sentadilla.gif" });
    expect(r.body.images).toEqual(["https://example.com/sentadilla.gif"]);
    // El vídeo y la imagen conviven; quitar la imagen vuelve a las del catálogo.
    await req("PUT", "/api/exercises/back-squat/video", { videoUrl: "https://youtu.be/dQw4w9WgXcQ" });
    const back = await req("PUT", "/api/exercises/back-squat/image", { imageUrl: null });
    expect(back.body.images[0]).toBe(catalogImage);
    expect(back.body.videoUrl).toBe("https://youtu.be/dQw4w9WgXcQ");
    await req("PUT", "/api/exercises/back-squat/video", { videoUrl: null });
    expect((await req("PUT", "/api/exercises/back-squat/image", { imageUrl: "nope" })).status).toBe(400);
    expect((await req("GET", "/api/exercises/gif-search?q=a")).status).toBe(400);
  });

  it("devuelve las sesiones hechas de un ejercicio y sus récords", async () => {
    const h = (await req("GET", "/api/exercises/back-squat/history")).body;
    expect(h.sessions.length).toBeGreaterThanOrEqual(2);
    // De la más reciente a la más antigua.
    expect(h.sessions[0].date >= h.sessions[1].date).toBe(true);
    expect(h.records.weight.valueKg).toBeGreaterThanOrEqual(100);
    expect(h.records.weight.reps).toBeGreaterThan(0);
    expect(h.records.e1rm.valueKg).toBeGreaterThan(h.records.weight.valueKg);
    expect((await req("GET", "/api/exercises/plank/history")).body.sessions).toEqual([]);
  });
});


describe("Búsqueda de animaciones", () => {
  it("devuelve las animaciones de ExerciseDB y guarda la búsqueda en memoria", async () => {
    const { searchExerciseGifs } = await import("../src/services/exercises.js");
    let calls = 0;
    const fake = (async () => {
      calls++;
      return new Response(JSON.stringify({ data: [{ name: "cable rear delt row", gifUrl: "https://static.exercisedb.dev/media/x.gif", targetMuscles: ["delts"], equipments: ["cable"] }, { name: "roto", gifUrl: "http://no" }] }));
    }) as typeof fetch;
    const r = await searchExerciseGifs("Rear delt row test", fake);
    expect(r).toEqual([{ name: "cable rear delt row", gifUrl: "https://static.exercisedb.dev/media/x.gif", targetMuscles: ["delts"], equipments: ["cable"] }]);
    await searchExerciseGifs("rear delt row test ", fake);
    expect(calls).toBe(1);
  });
});

describe("Búsqueda de animaciones sin conexión", () => {
  it("responde 502 si ExerciseDB no está disponible", async () => {
    const { searchExerciseGifs } = await import("../src/services/exercises.js");
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(searchExerciseGifs("sin red xyz", failing)).rejects.toMatchObject({ statusCode: 502 });
  });
});
