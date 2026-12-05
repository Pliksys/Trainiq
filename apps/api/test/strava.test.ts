import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { StravaService } from "../src/services/strava.js";

/** Strava falso: canje del código y suscripciones del webhook. */
const strava = {
  subs: [] as { id: number; callback_url: string }[],
  created: [] as Record<string, string>[],
};

const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  if (u.pathname === "/oauth/token") {
    const body = JSON.parse(String(init?.body));
    if (body.code !== "buen-codigo" || body.client_secret !== "secreto") return json(400, { message: "Bad Request" });
    return json(200, { access_token: "a", refresh_token: "r", athlete: { id: 98765, firstname: "Ana", lastname: "Ruiz" } });
  }
  if (u.pathname === "/api/v3/push_subscriptions" && (init?.method ?? "GET") === "GET") return json(200, strava.subs);
  if (u.pathname === "/api/v3/push_subscriptions" && init?.method === "POST") {
    const body = Object.fromEntries(new URLSearchParams(String(init.body)));
    strava.created.push(body);
    strava.subs.push({ id: 1, callback_url: body.callback_url! });
    return json(201, { id: 1 });
  }
  return json(404, {});
}) as typeof fetch;

const activitiesFor: string[] = [];
const service = new StravaService({
  clientId: "123",
  clientSecret: "secreto",
  verifyToken: "verifica",
  stateSecret: "s".repeat(40),
  onActivity: (userId) => activitiesFor.push(userId),
  fetch: fakeFetch,
});

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let userId = "";

const req = async (method: string, url: string, body?: unknown, bearer = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${bearer}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body && res.headers["content-type"]?.includes("json") ? res.json() : null, location: res.headers.location as string | undefined };
};

const event = (e: Record<string, unknown>) =>
  app.inject({ method: "POST", url: "/api/strava/webhook", headers: { "content-type": "application/json" }, payload: JSON.stringify({ subscription_id: 1, event_time: 1, object_id: 555, ...e }) });

const tick = () => new Promise((r) => setTimeout(r, 50));

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), strava: service, publicUrl: "https://trainiq.test" });
  const r = await req("POST", "/api/auth/register", { email: "s@x.es", password: "supersecreta", name: "S" });
  token = r.body.token;
  userId = r.body.user.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Strava (aviso de actividades nuevas)", () => {
  it("valida la suscripción del webhook solo con el verify_token", async () => {
    const ok = await app.inject({ method: "GET", url: "/api/strava/webhook?hub.mode=subscribe&hub.verify_token=verifica&hub.challenge=abc" });
    expect(ok.json()).toEqual({ "hub.challenge": "abc" });
    const bad = await app.inject({ method: "GET", url: "/api/strava/webhook?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=abc" });
    expect(bad.statusCode).toBe(403);
  });

  it("conecta con OAuth y guarda solo el atleta", async () => {
    expect((await req("GET", "/api/strava")).body).toEqual({ available: true, connected: false });
    const { body } = await req("POST", "/api/strava/authorize", {});
    const url = new URL(body.url);
    expect(url.origin).toBe("https://www.strava.com");
    expect(url.searchParams.get("redirect_uri")).toBe("https://trainiq.test/api/strava/callback");
    expect(url.searchParams.get("scope")).toBe("activity:read_all");
    const state = url.searchParams.get("state")!;

    // El state no sirve como sesión de Trainiq.
    expect((await req("GET", "/api/me", undefined, state)).status).toBe(401);

    const back = await req("GET", `/api/strava/callback?code=buen-codigo&scope=read,activity:read_all&state=${encodeURIComponent(state)}`);
    expect(back.location).toBe("https://trainiq.test/ajustes?s=garmin&strava=ok");
    expect((await req("GET", "/api/strava")).body).toMatchObject({ connected: true, athleteName: "Ana Ruiz", lastEventAt: null });
  });

  it("rechaza un state falso y la falta de permiso de actividades", async () => {
    const fake = await req("GET", "/api/strava/callback?code=buen-codigo&scope=activity:read_all&state=xx.yy");
    expect(fake.location).toContain("strava=error");
    const { body } = await req("POST", "/api/strava/authorize", { app: true });
    const state = new URL(body.url).searchParams.get("state")!;
    const noScope = await req("GET", `/api/strava/callback?code=buen-codigo&scope=read&state=${encodeURIComponent(state)}`);
    // Pedido desde la app de iOS: vuelve a la app.
    expect(noScope.location).toMatch(/^trainiq:\/\/ajustes\?strava=error&msg=/);
  });

  it("una actividad nueva avisa para sincronizar Garmin; las de otros atletas no", async () => {
    expect((await event({ object_type: "activity", aspect_type: "create", owner_id: 98765 })).statusCode).toBe(200);
    await event({ object_type: "activity", aspect_type: "update", owner_id: 98765 });
    await event({ object_type: "activity", aspect_type: "create", owner_id: 11111 });
    await tick();
    expect(activitiesFor).toEqual([userId]);
    expect((await req("GET", "/api/strava")).body.lastEventAt).toBeTruthy();
  });

  it("olvida al atleta si retira el permiso en Strava", async () => {
    await event({ object_type: "athlete", aspect_type: "update", owner_id: 98765, updates: { authorized: "false" } });
    await tick();
    expect((await req("GET", "/api/strava")).body.connected).toBe(false);
  });

  it("crea la suscripción del webhook una sola vez", async () => {
    expect(await service.ensureSubscription("https://trainiq.test/api/strava/webhook")).toBe("creada");
    expect(strava.created[0]).toMatchObject({ client_id: "123", callback_url: "https://trainiq.test/api/strava/webhook", verify_token: "verifica" });
    expect(await service.ensureSubscription("https://trainiq.test/api/strava/webhook")).toBe("existente");
    expect(strava.created).toHaveLength(1);
  });
});
