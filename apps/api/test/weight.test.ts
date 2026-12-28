import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
const TODAY = today("Europe/Madrid");
const at = (daysAgo: number, time = "06:00:00") => `${addDays(TODAY, -daysAgo)}T${time}Z`;

const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${auth}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const profileKg = async () => (await req("GET", "/api/me")).body.weightKg;

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true });
  token = (await req("POST", "/api/auth/register", { email: "a@example.com", password: "supersecreta", name: "A" }, "")).body.token;
}, 60_000);
afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("peso y báscula", () => {
  it("sin pesajes, ni gráfica ni tarjeta en Inicio; dice qué falta en el perfil", async () => {
    expect((await req("GET", "/api/weight")).body).toMatchObject({ entries: [], latest: null, missing: ["heightCm", "birthDate", "gender"] });
    expect((await req("GET", "/api/dashboard")).body.weight).toBeNull();
  });

  it("guarda el pesaje, estima la composición y actualiza el perfil", async () => {
    await req("PATCH", "/api/me", { heightCm: 180, birthDate: "1990-05-10", gender: "male", ftp: 240 });
    const r = await req("POST", "/api/weight", { weightKg: 70, impedance: 500, measuredAt: at(1), source: "scale" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ weightKg: 70, impedance: 500, source: "scale", bmi: 21.6, avg7: { weightKg: 70 } });
    expect(r.body.fatPct).toBeGreaterThan(5);
    expect(await profileKg()).toBe(70);
    expect((await req("GET", "/api/mapride/athlete")).body.weightKg).toBe(70);
  });

  it("reenviar el mismo pesaje no lo duplica", async () => {
    await req("POST", "/api/weight", { weightKg: 70, impedance: 500, measuredAt: at(1), source: "scale" });
    expect((await req("GET", "/api/weight")).body.entries).toHaveLength(1);
  });

  it("uno antiguo entra en la evolución sin cambiar el perfil; con la media de 7 días", async () => {
    await req("POST", "/api/weight", { weightKg: 72, measuredAt: at(3) });
    await req("POST", "/api/weight", { weightKg: 73, measuredAt: at(35) });
    expect(await profileKg()).toBe(70);
    const r = (await req("GET", `/api/weight?from=${addDays(TODAY, -2)}`)).body;
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0].avg7.weightKg).toBe(71);
    const w = (await req("GET", "/api/dashboard")).body.weight;
    expect(w).toMatchObject({ latest: { weightKg: 70 }, change30: -2 });
    expect(w.trend).toHaveLength(3);
  });

  it("corregir y borrar recolocan el peso del perfil", async () => {
    const id = (await req("GET", "/api/weight")).body.latest.id;
    expect((await req("PATCH", `/api/weight/${id}`, { weightKg: 70.5 })).body.weightKg).toBe(70.5);
    expect(await profileKg()).toBe(70.5);
    expect((await req("PATCH", `/api/weight/${id}`, { measuredAt: at(3) })).status).toBe(409);
    expect((await req("DELETE", `/api/weight/${id}`)).status).toBe(204);
    expect(await profileKg()).toBe(72);
    expect((await req("DELETE", `/api/weight/${id}`)).status).toBe(404);
  });

  it("el peso cambiado a mano en el perfil queda en la evolución; guardar sin cambiarlo, no", async () => {
    await req("PATCH", "/api/me", { weightKg: 71.4 });
    await req("PATCH", "/api/me", { weightKg: 71.4, restHr: 47 });
    const r = (await req("GET", "/api/weight")).body;
    expect(r.entries).toHaveLength(3);
    expect(r.latest).toMatchObject({ weightKg: 71.4, source: "manual", fatPct: null, bmi: 22 });
  });

  it("rechaza pesos imposibles y fechas futuras", async () => {
    expect((await req("POST", "/api/weight", { weightKg: 6 })).status).toBe(400);
    expect((await req("POST", "/api/weight", { weightKg: 76, measuredAt: at(-2) })).status).toBe(400);
  });

  it("cada uno ve y toca solo lo suyo; borrar el primer pesaje devuelve el peso de antes", async () => {
    const other = (await req("POST", "/api/auth/register", { email: "b@example.com", password: "supersecreta", name: "B" }, "")).body.token;
    expect((await req("GET", "/api/weight", undefined, other)).body.entries).toEqual([]);
    const mine = (await req("GET", "/api/weight")).body.latest.id;
    expect((await req("DELETE", `/api/weight/${mine}`, undefined, other)).status).toBe(404);
    expect((await req("PATCH", `/api/weight/${mine}`, { weightKg: 60 }, other)).status).toBe(404);
    const w = (await req("POST", "/api/weight", { weightKg: 60, source: "scale" }, other)).body;
    expect((await req("DELETE", `/api/weight/${w.id}`, undefined, other)).status).toBe(204);
    expect((await req("GET", "/api/me", undefined, other)).body.weightKg).toBeNull();
  });
});
