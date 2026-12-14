import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { PushService } from "../src/services/push.js";

const sent: { title: string; body: string }[] = [];
const fakeFetch = (async (_url: string | URL, init?: RequestInit) => {
  const msgs = JSON.parse(String(init?.body)) as { title: string; body: string }[];
  sent.push(...msgs);
  return new Response(JSON.stringify({ data: msgs.map(() => ({ status: "ok", id: "x" })) }), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
const TODAY = today("Europe/Madrid");

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const run = async (km: number, sport = "run") =>
  (await req("POST", "/api/activities", { sport, startTime: new Date(`${TODAY}T08:00:00Z`).toISOString(), durationS: km * 300, distanceM: km * 1000 })).body.activity.id as string;

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), push: new PushService({ fetch: fakeFetch }) });
  token = (await req("POST", "/api/auth/register", { email: "g@x.es", password: "supersecreta", name: "G" })).body.token;
  await req("PUT", "/api/push/devices", { token: "ExponentPushToken[g]", platform: "ios" });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Material", () => {
  let shoes = "";
  let older = "";
  let front = "";
  let rear = "";

  it("da de alta zapatillas con km de inicio, máximo y aviso; unas por deporte", async () => {
    older = (await req("POST", "/api/gear", { kind: "shoes", brand: "Nike", model: "Pegasus 41", defaultSport: "run", maxKm: 800 })).body.id;
    const r = await req("POST", "/api/gear", {
      kind: "shoes",
      brand: "Puma",
      model: "Deviate Nitro Elite 4",
      name: "Puma de competir",
      purchasedOn: "2026-11-01",
      defaultSport: "run",
      startKm: 640,
      maxKm: 700,
      notifyKm: 650,
    });
    expect(r.status).toBe(201);
    shoes = r.body.id;
    expect(r.body).toMatchObject({ label: "Puma de competir", totalKm: 640, progress: { over: false }, alert: false });
    const list = (await req("GET", "/api/gear")).body;
    // Las Nike dejan de ser las predeterminadas de carrera.
    expect(list.find((g: { id: string }) => g.id === older).defaultSport).toBeNull();
    expect((await req("POST", "/api/gear", { kind: "shoes", defaultSport: "bike" })).status).toBe(400);
  });

  it("las actividades nuevas llevan el material predeterminado y suman sus km (se puede pasar del máximo)", async () => {
    const a = await run(12);
    expect((await req("GET", `/api/activities/${a}/gear`)).body.map((g: { id: string }) => g.id)).toEqual([shoes]);
    // Al llegar al aviso (650 km), un push una sola vez.
    expect(sent.some((m) => m.title.includes("Tus zapatillas") && m.body.includes("650 km"))).toBe(true);
    const n = sent.length;
    await run(60);
    const g = (await req("GET", "/api/gear")).body.find((x: { id: string }) => x.id === shoes);
    expect(g).toMatchObject({ totalKm: 712, activityCount: 2, alert: true, progress: { pct: 1, over: true } });
    expect(sent.length).toBe(n);
  });

  it("neumáticos: hasta dos por actividad (delantero y trasero) y solo en bici", async () => {
    front = (await req("POST", "/api/gear", { kind: "tyres", brand: "Continental", model: "GP5000", name: "Delantero", defaultSport: "bike" })).body.id;
    rear = (await req("POST", "/api/gear", { kind: "tyres", brand: "Continental", model: "GP5000", name: "Trasero", defaultSport: "bike" })).body.id;
    const b = await run(80, "bike");
    expect((await req("GET", `/api/activities/${b}/gear`)).body.map((g: { id: string }) => g.id).sort()).toEqual([front, rear].sort());
    const r = await run(10);
    expect((await req("PUT", `/api/activities/${r}/gear`, { gearIds: [front] })).status).toBe(400);
    expect((await req("PUT", `/api/activities/${r}/gear`, { gearIds: [shoes, older] })).status).toBe(400);
    expect((await req("PUT", `/api/activities/${r}/gear`, { gearIds: [older] })).body.map((g: { id: string }) => g.id)).toEqual([older]);
    expect((await req("PUT", `/api/activities/${r}/gear`, { gearIds: [] })).body).toEqual([]);
  });

  it("se pone en actividades ya hechas desde una fecha (sin pisar las que ya llevan)", async () => {
    // Unas zapatillas nuevas, sin deporte predeterminado: valen para carrera, caminar y senderismo.
    const trail = (await req("POST", "/api/gear", { kind: "shoes", brand: "Salomon", model: "Speedcross 6" })).body.id;
    const walk = await run(4, "walk");
    const pre = await req("POST", `/api/gear/${trail}/backfill`, { from: TODAY, dryRun: true });
    // Solo la de caminar y la carrera de 10 km a la que se le quitaron (las demás ya llevan las Puma).
    expect(pre.body).toMatchObject({ activities: 2, km: 14 });
    expect((await req("GET", `/api/activities/${walk}/gear`)).body).toEqual([]);
    const done = await req("POST", `/api/gear/${trail}/backfill`, { from: TODAY });
    expect(done.body).toMatchObject({ activities: 2, km: 14, gear: { totalKm: 14, activityCount: 2 } });
    expect((await req("GET", `/api/activities/${walk}/gear`)).body.map((g: { id: string }) => g.id)).toEqual([trail]);
    expect((await req("POST", `/api/gear/${trail}/backfill`, { from: TODAY })).body.activities).toBe(0);
    // Neumáticos: hasta dos por actividad.
    const spare = (await req("POST", "/api/gear", { kind: "tyres", brand: "Kenda", name: "De repuesto" })).body.id;
    expect((await req("POST", `/api/gear/${spare}/backfill`, { from: TODAY, dryRun: true })).body.activities).toBe(0);
    expect((await req("POST", `/api/gear/${spare}/backfill`, { from: "2026-13-01" })).status).toBe(400);
  });

  it("retirar no borra (y deja de ponerse sola); eliminar sí", async () => {
    const r = await req("PATCH", `/api/gear/${shoes}`, { retired: true });
    expect(r.body.retiredAt).toBeTruthy();
    expect(r.body.defaultSport).toBeNull();
    const a = await run(5);
    expect((await req("GET", `/api/activities/${a}/gear`)).body).toEqual([]);
    expect((await req("PATCH", `/api/gear/${shoes}`, { retired: false })).body.retiredAt).toBeNull();
    expect((await req("DELETE", `/api/gear/${older}`)).status).toBe(204);
    expect((await req("GET", "/api/gear")).body.map((g: { id: string }) => g.id)).not.toContain(older);
  });
});
