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
