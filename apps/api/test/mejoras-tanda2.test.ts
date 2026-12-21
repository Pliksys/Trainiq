import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { PushService } from "../src/services/push.js";
import { setWeatherFetch } from "../src/services/weather.js";

// Jueves 24/12/2026 a las 18:30 en Madrid: hay lunes a miércoles pasados en la semana.
const NOW = new Date("2026-12-24T17:30:00Z");
const TODAY = "2026-12-24";

const pushed: { title: string; body: string }[] = [];
const pushFetch = (async (_url: string | URL, init?: RequestInit) => {
  const msgs = JSON.parse(String(init?.body)) as { title: string; body: string }[];
  pushed.push(...msgs);
  return new Response(JSON.stringify({ data: msgs.map(() => ({ status: "ok", id: "x" })) }), { status: 200 });
}) as typeof fetch;

/** Open-Meteo de mentira: 14 días; lluvia de 14 a 18 h todos los días. */
const meteoUrls: string[] = [];
const meteo = (async (url: string | URL) => {
  const u = String(url);
  meteoUrls.push(u);
  if (u.includes("geocoding")) {
    const name = new URL(u).searchParams.get("name");
    return Response.json({ results: [{ name: name === "Barcelona" ? "Barcelona" : "Sant Cugat del Vallès", latitude: 41.47321, longitude: 2.08611, country: "España", admin1: "Cataluña" }] });
  }
  const days = Array.from({ length: 14 }, (_, i) => addDays(TODAY, i));
  const time: string[] = [];
  const temp: number[] = [];
  const prob: number[] = [];
  for (const d of days)
    for (let h = 0; h < 24; h++) {
      time.push(`${d}T${String(h).padStart(2, "0")}:00`);
      temp.push(8 + h / 3);
      prob.push(h >= 14 && h <= 18 ? 70 : 5);
    }
  const n = time.length;
  return Response.json({
    hourly: {
      time,
      temperature_2m: temp,
      precipitation_probability: prob,
      precipitation: prob.map((p) => (p > 50 ? 1 : 0)),
      wind_speed_10m: Array(n).fill(12),
      wind_gusts_10m: Array(n).fill(20),
      wind_direction_10m: Array(n).fill(0),
      weather_code: prob.map((p) => (p > 50 ? 61 : 1)),
    },
    daily: {
      time: days,
      weather_code: days.map(() => 61),
      temperature_2m_max: days.map(() => 16),
      temperature_2m_min: days.map(() => 8),
      precipitation_probability_max: days.map(() => 70),
      wind_speed_10m_max: days.map(() => 12),
    },
  });
}) as typeof fetch;

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let push: PushService;
let token = "";
let apiToken = "";

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};

const mcp = async (name: string, args: Record<string, unknown>) => {
  const res = await app.inject({
    method: "POST",
    url: "/mcp",
    headers: { authorization: `Bearer ${apiToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const r = res.json().result;
  return { error: !!r.isError, data: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
};

const series = { primaryMetric: "pace", items: [{ type: "repeat", count: 5, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 180 } }] }] };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  setWeatherFetch(meteo);
  handle = await openDb("pglite:memory");
  push = new PushService({ fetch: pushFetch });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true, push });
  token = (await req("POST", "/api/auth/register", { email: "t@x.es", password: "supersecreta", name: "T" })).body.token;
  apiToken = (await req("POST", "/api/tokens", { name: "Claude" })).body.token;
  await req("PATCH", "/api/me", { thresholdPace: 270 });
  await req("PUT", "/api/push/devices", { token: "ExponentPushToken[t]", platform: "ios" });
});

afterAll(async () => {
  setWeatherFetch(null);
  vi.useRealTimers();
  await app.close();
  await handle.close();
});

describe("tiempo", () => {
  it("sin localidad no hay previsión", async () => {
    const r = await req("GET", "/api/weather");
    expect(r.body).toMatchObject({ place: null, day: null, events: [] });
  });

  it("busca localidades y guarda la elegida en el perfil", async () => {
    const r = await req("GET", "/api/weather/places?q=Sant%20Cugat");
    expect(r.body).toEqual([{ name: "Sant Cugat del Vallès", lat: 41.473, lon: 2.086, detail: "Cataluña, España" }]);
    const me = await req("PATCH", "/api/me", { weatherPlace: { name: "Sant Cugat", lat: 41.473, lon: 2.086 } });
    expect(me.body.weatherPlace).toEqual({ name: "Sant Cugat", lat: 41.473, lon: 2.086 });
  });

  it("da el día por horas con consejos solo si hay entreno de fuera", async () => {
    await req("POST", "/api/workouts", { date: TODAY, sport: "bike", title: "Rodillo Z2", plannedDurationS: 3600 });
    let r = await req("GET", `/api/weather?date=${TODAY}`);
    expect(r.body.day.outdoor).toBe(false);
    expect(r.body.day.tips).toEqual([]);
    expect(r.body.day.day.hours[0].hour).toBe(6);
    await req("POST", "/api/workouts", { date: TODAY, sport: "run", title: "Tirada larga", plannedDurationS: 105 * 60 });
    r = await req("GET", `/api/weather?date=${TODAY}`);
    expect(r.body.day).toMatchObject({ outdoor: true, outdoorTitle: "Tirada larga" });
    expect(r.body.day.tips[0].text).toContain("Lluvia de 14 a 19 h");
    // Fuera de los 14 días, nada.
    expect((await req("GET", `/api/weather?date=${addDays(TODAY, 20)}`)).body.day).toBeNull();
  });

  it("previsión de las carreras de los próximos 14 días en su lugar", async () => {
    await req("POST", "/api/events", { date: addDays(TODAY, 9), name: "Maratón de Barcelona", priority: "A", sport: "run", subtype: "marathon", distanceM: 42195, location: "Barcelona", goal: "Bajar de 3:15" });
    const r = await req("GET", "/api/weather");
    expect(r.body.events).toHaveLength(1);
    expect(r.body.events[0]).toMatchObject({ name: "Maratón de Barcelona", day: { place: "Barcelona", maxC: 16 } });
    expect(meteoUrls.some((u) => u.includes("name=Barcelona"))).toBe(true);
  });
});

describe("avituallamiento", () => {
  let eventId = "";

  it("propone el plan de la carrera con el objetivo de tiempo y el calor previsto", async () => {
    eventId = (await req("GET", `/api/events?from=${TODAY}&to=${addDays(TODAY, 30)}`)).body[0].id;
    const r = await req("GET", `/api/events/${eventId}/fueling`);
    expect(r.body).toMatchObject({ suggested: true, tempC: 16, settings: { carbsPerHour: 75, segments: [{ sport: "run", durationS: 3 * 3600 + 15 * 60 }] } });
    expect(r.body.plan.items.length).toBeGreaterThan(5);
    expect(r.body.products.map((p: { id: string }) => p.id)).toEqual(["gel", "gel-cafe", "iso"]);
  });

  it("guarda los ajustes y los productos propios", async () => {
    const products = [
      { id: "maurten", name: "Maurten 100", kind: "gel", carbsG: 25, sodiumMg: 0, fluidMl: 0, caffeineMg: 0 },
      { id: "maurten-caf", name: "Maurten 100 CAF", kind: "gel", carbsG: 25, sodiumMg: 0, fluidMl: 0, caffeineMg: 100 },
    ];
    expect((await req("PUT", "/api/fuel-products", { products })).body).toMatchObject({ custom: true });
    expect((await req("PUT", "/api/fuel-products", { products: [products[0], products[0]] })).status).toBe(400);
    const r = await req("PUT", `/api/events/${eventId}/fueling`, { settings: { segments: [{ sport: "run", durationS: 11700 }], carbsPerHour: 60, fluidMlPerHour: 500, sodiumMgPerHour: 500 } });
    expect(r.body).toMatchObject({ suggested: false, settings: { carbsPerHour: 60, intervalMin: 20 } });
    expect(r.body.plan.carry.map((c: { name: string }) => c.name)).toEqual(expect.arrayContaining(["Maurten 100", "Maurten 100 CAF"]));
    expect(r.body.plan.totals.caffeineMg).toBe(100);
    expect((await req("PUT", `/api/events/${eventId}/fueling`, { settings: null })).body.suggested).toBe(true);
  });

  it("los entrenos largos llevan plan propuesto; los cortos, no", async () => {
    const cal = (await req("GET", `/api/calendar?from=${TODAY}&to=${TODAY}`)).body.days[0].workouts as { id: string; title: string }[];
    const long = cal.find((w) => w.title === "Tirada larga")!;
    const short = cal.find((w) => w.title === "Rodillo Z2")!;
    expect((await req("GET", `/api/workouts/${long.id}/fueling`)).body.settings.carbsPerHour).toBe(60);
    expect((await req("GET", `/api/workouts/${short.id}/fueling`)).body).toBeNull();
  });

  it("MCP: get_fueling_plan y set_fueling_plan", async () => {
    const g = await mcp("get_fueling_plan", { eventId });
    expect(g.data.suggested).toBe(true);
    const s = await mcp("set_fueling_plan", { eventId, settings: { ...g.data.settings, carbsPerHour: 70 } });
    expect(s.data).toMatchObject({ suggested: false, settings: { carbsPerHour: 70 } });
    expect((await mcp("get_fueling_plan", {})).error).toBe(true);
  });
});

describe("avisos", () => {
  it("entrenos clave sin hacer y tiempo de mañana; se pueden apagar", async () => {
    await req("POST", "/api/workouts", { date: addDays(TODAY, -3), sport: "run", title: "Series 5×3'", structure: series });
    await req("POST", "/api/workouts", { date: addDays(TODAY, -1), sport: "bike", title: "Salida larga", plannedDurationS: 3 * 3600 });
    await req("POST", "/api/workouts", { date: addDays(TODAY, 1), sport: "run", title: "Rodaje", plannedDurationS: 2700 });
    const r = await req("GET", "/api/alerts");
    const kinds = r.body.alerts.map((a: { kind: string }) => a.kind);
    expect(kinds).toEqual(expect.arrayContaining(["missed", "weather"]));
    expect(r.body.alerts.find((a: { kind: string }) => a.kind === "missed").title).toBe("2 entrenos clave sin hacer");
    expect(r.body.alerts.find((a: { kind: string }) => a.kind === "weather").title).toBe("Mañana: Rodaje");
    const s = await req("PATCH", "/api/alerts/settings", { off: ["weather"] });
    expect(s.body).toEqual({ off: ["weather"], push: true, pushTime: "19:00" });
    // Un cambio parcial no toca lo demás.
    expect((await req("PATCH", "/api/alerts/settings", { pushTime: "18:30" })).body).toEqual({ off: ["weather"], push: true, pushTime: "18:30" });
    expect((await req("GET", "/api/alerts")).body.alerts.map((a: { kind: string }) => a.kind)).not.toContain("weather");
    expect((await mcp("get_alerts", {})).data.settings.pushTime).toBe("18:30");
  });

  it("avisa en el móvil una vez al día a su hora, sin repetir", async () => {
    pushed.length = 0;
    // 18:30 en Madrid = 17:30 UTC (NOW).
    await push.alertsTick(handle.db, NOW);
    expect(pushed).toHaveLength(1);
    expect(pushed[0]!.title).toMatch(/avisos de Trainiq|entrenos clave|en 9 días/);
    await push.alertsTick(handle.db, new Date(NOW.getTime() + 60_000));
    expect(pushed).toHaveLength(1);
    // Al día siguiente, los mismos avisos no se repiten.
    await push.alertsTick(handle.db, new Date(NOW.getTime() + 24 * 3600_000));
    expect(pushed).toHaveLength(1);
  });

  it("el aviso de la mañana lleva el tiempo si hay entreno de fuera", async () => {
    pushed.length = 0;
    await req("POST", "/api/push/test");
    expect(pushed[0]!.body).toContain("8–16 °C · lluvia 70 %");
  });
});

describe("MCP: get_weather", () => {
  it("devuelve la localidad, el día y las carreras", async () => {
    const r = await mcp("get_weather", { date: TODAY });
    expect(r.data.place.name).toBe("Sant Cugat");
    expect(r.data.day.outdoor).toBe(true);
    expect(r.data.events[0].name).toBe("Maratón de Barcelona");
  });
});
