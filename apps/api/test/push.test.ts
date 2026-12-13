import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { PushService, importedMessages } from "../src/services/push.js";

const TOKEN = "ExponentPushToken[abc123]";
const sent: { to: string; title: string; body: string }[][] = [];
let deadTokens = new Set<string>();
const fakeFetch = (async (_url: string | URL, init?: RequestInit) => {
  const msgs = JSON.parse(String(init?.body)) as { to: string; title: string; body: string }[];
  sent.push(msgs);
  const data = msgs.map((m) => (deadTokens.has(m.to) ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: "x" }));
  return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let svc: PushService;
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

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  svc = new PushService({ fetch: fakeFetch });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), push: svc });
  token = (await req("POST", "/api/auth/register", { email: "p@x.es", password: "supersecreta", name: "P" })).body.token;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Avisos push", () => {
  it("registra el móvil y activa el aviso diario a las 7:00", async () => {
    expect((await req("PUT", "/api/push/devices", { token: "no-vale" })).status).toBe(400);
    const r = await req("PUT", "/api/push/devices", { token: TOKEN });
    expect(r.body).toEqual({ dailyTime: "07:00", devices: 1 });
  });

  it("el aviso dice lo que toca hoy o descanso", async () => {
    let t = await req("POST", "/api/push/test");
    expect(t.body.message.title).toBe("Hoy: descanso");
    await req("POST", "/api/workouts", { date: TODAY, sport: "run", title: "Carrera (18')", plannedDurationS: 3240, plannedTss: 60 });
    await req("POST", "/api/notes", { date: TODAY, title: "Ojo con el gemelo" });
    t = await req("POST", "/api/push/test");
    expect(t.body.sent).toBe(1);
    expect(t.body.message.title).toBe("Hoy: Carrera (18')");
    expect(t.body.message.body).toBe("Carrera: Carrera (18') · 54' · 60 TSS\n📝 Ojo con el gemelo");
    expect(sent.at(-1)![0]).toMatchObject({ to: TOKEN, title: "Hoy: Carrera (18')" });
  });

  it("envía el aviso diario una vez al llegar la hora local", async () => {
    await req("PATCH", "/api/push", { dailyTime: "07:00" });
    const n0 = sent.length;
    // 05:59 UTC = 06:59 en Madrid (invierno): aún no.
    expect(await svc.dailyTick(handle.db, new Date("2026-12-10T05:59:00Z"))).toBe(0);
    // 06:05 UTC = 07:05: sí, una vez.
    expect(await svc.dailyTick(handle.db, new Date("2026-12-10T06:05:00Z"))).toBe(1);
    expect(await svc.dailyTick(handle.db, new Date("2026-12-10T06:30:00Z"))).toBe(0);
    expect(sent.length).toBe(n0 + 1);
  });

  it("apaga el aviso y borra los móviles que ya no existen", async () => {
    expect((await req("PATCH", "/api/push", { dailyTime: "25:00" })).status).toBe(400);
    expect((await req("PATCH", "/api/push", { dailyTime: null })).body.dailyTime).toBeNull();
    deadTokens = new Set([TOKEN]);
    await req("POST", "/api/push/test");
    expect((await req("GET", "/api/push")).body).toMatchObject({ available: true, devices: 0 });
  });
});

describe("Avisos de actividad cargada", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  const act = (i: number, hoursAgo: number) => ({
    id: `id-${i}`,
    title: `Salida ${i}`,
    sport: "bike" as const,
    startTime: new Date(now.getTime() - hoursAgo * 3600_000),
    durationS: 8563,
    movingTimeS: 8380,
    distanceM: 64215,
    tss: 200.7,
  });

  it("uno por actividad reciente, con tiempo, km y TSS, y abre la actividad", () => {
    const [m] = importedMessages([act(1, 3)], now);
    expect(m).toEqual({ title: "Actividad cargada · Ciclismo", body: "Salida 1 · 2h20 · 64,2 km · 201 TSS", data: { url: "/activity/id-1" } });
  });

  it("no avisa de lo antiguo y resume si son muchas", () => {
    expect(importedMessages([act(1, 72)], now)).toEqual([]);
    const many = importedMessages([1, 2, 3, 4].map((i) => act(i, 2)), now);
    expect(many).toHaveLength(1);
    expect(many[0]!.title).toBe("4 actividades cargadas");
  });
});
