import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today, type HomeTrack } from "@trainiq/core";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { activities, activityStreams, dailyMetrics } from "../src/db/schema.js";
import { decodePng, encodePng } from "../src/services/png.js";
import { configureRelief } from "../src/services/relief.js";

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let other = "";
const TODAY = today("Europe/Madrid");
const asked: string[] = [];

const call = (url: string, auth = token) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${auth}` } });
const register = async (email: string) =>
  (await app.inject({ method: "POST", url: "/api/auth/register", headers: { "content-type": "application/json" }, payload: JSON.stringify({ email, password: "supersecreta", name: "A" }) })).json().token as string;

/** Tesela Terrarium inventada: una loma. */
const TILE = (() => {
  const px = new Uint8Array(256 * 256 * 3);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const v = 32768 + Math.round(300 * Math.exp(-((x - 128) ** 2 + (y - 128) ** 2) / 3000));
      px.set([v >> 8, v & 255, 0], (y * 256 + x) * 3);
    }
  }
  return encodePng(256, 256, px, 3);
})();

async function activity(date: string, gps: boolean, title: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/activities",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    payload: JSON.stringify({ sport: "run", startTime: `${date}T08:00:00Z`, title, durationS: 1200, distanceM: 3600 }),
  });
  const id = res.json().activity.id as string;
  const col = <T,>(f: (i: number) => T) => Array.from({ length: 1200 }, (_, i) => f(i));
  await handle.db.insert(activityStreams).values({
    activityId: id,
    data: { t: col((i) => i), distance: col((i) => i * 3), hr: col(() => 140), ...(gps ? { lat: col((i) => 42.5 + i / 1e5), lng: col((i) => 1.5 + Math.sin(i / 200) / 100) } : {}) },
  });
  return id;
}

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true });
  token = await register("a@example.com");
  other = await register("b@example.com");
  configureRelief({
    url: "https://teselas.example/{z}/{x}/{y}.png",
    fetch: (async (url: string) => {
      asked.push(url);
      return new Response(new Uint8Array(TILE));
    }) as typeof fetch,
  });
}, 60_000);
afterAll(async () => {
  configureRelief({});
  await app.close();
  await handle.close();
});

describe("Inicio", () => {
  let old = "";
  it("sin nada: ni sesiones ni fondo, y la constancia vacía", async () => {
    expect((await call("/api/home")).json()).toMatchObject({ today: TODAY, tracks: {}, terrain: null, night: null, bodyBattery: null, consistency: { sessions: 0 } });
  });

  it("sin GPS hoy, el fondo es el del último recorrido", async () => {
    old = await activity(addDays(TODAY, -5), true, "Rodaje");
    const indoor = await activity(TODAY, false, "Cinta");
    const h = (await call("/api/home")).json();
    expect(h.terrain).toBe(old);
    expect(Object.keys(h.tracks)).toEqual([indoor]);
    expect(h.tracks[indoor].lat).toBeNull();
    expect(h.consistency.sessions).toBe(2);
    await handle.db.delete(activities).where(eq(activities.id, indoor));
  });

  it("la sesión de hoy lleva su recorrido, y la noche y el Body Battery salen de Garmin", async () => {
    const id = await activity(TODAY, true, "Series");
    const [a] = await handle.db.select().from(activities).where(eq(activities.id, id));
    await handle.db.insert(dailyMetrics).values({
      userId: a!.userId,
      date: TODAY,
      series: { night: { stepMin: 5, levels: [[0, 60, 1], [60, 90, 0]] }, day: { stepMin: 15, bodyBattery: [20, 40, 77, 60] } },
    });
    const h = (await call("/api/home")).json();
    expect(h.terrain).toBe(id);
    const t = h.tracks[id] as HomeTrack;
    expect(t.lat).toHaveLength(240);
    expect(t.axis).toBe("km");
    expect(h.night.levels).toHaveLength(2);
    expect(h.bodyBattery).toMatchObject({ stepMin: 15, wake: 77 });
    expect((await call("/api/home", other)).json()).toMatchObject({ tracks: {}, terrain: null, night: null });
  });

  it("el relieve se pide una vez y solo lo ve quien hizo la actividad", async () => {
    const r = (await call(`/api/activities/${old}/relief`)).json().relief;
    expect(r).toMatchObject({ w: 256, h: 192 });
    expect(r.heights.length).toBeGreaterThan(100_000);
    const n = asked.length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(9);
    expect(asked[0]).toMatch(/^https:\/\/teselas\.example\/\d+\/\d+\/\d+\.png$/);
    await call(`/api/activities/${old}/relief`);
    expect(asked).toHaveLength(n);
    expect((await call(`/api/activities/${old}/relief`, other)).statusCode).toBe(404);
    expect((await call(`/api/activities/${old}/relief.png?theme=dark&light=0`, other)).statusCode).toBe(404);
  });

  it("la imagen de la app es un PNG con las medidas del diseño", async () => {
    const res = await call(`/api/activities/${old}/relief.png?theme=dark&light=0`);
    expect(res.headers["content-type"]).toBe("image/png");
    const img = decodePng(res.rawPayload);
    expect([img.width, img.height]).toEqual([540, 1296]);
    expect(new Set(img.pixels.subarray(540 * 3 * 500, 540 * 3 * 501)).size).toBeGreaterThan(10);
  });

  it("si las teselas fallan o están apagadas, no hay relieve ni error", async () => {
    configureRelief({ fetch: (async () => new Response("", { status: 503 })) as typeof fetch });
    expect((await call(`/api/activities/${old}/relief`)).json()).toEqual({ relief: null });
    configureRelief({ url: "off" });
    expect((await call(`/api/activities/${old}/relief`)).json()).toEqual({ relief: null });
    expect((await call(`/api/activities/${old}/relief.png?theme=light&light=1`)).statusCode).toBe(404);
  });
});
