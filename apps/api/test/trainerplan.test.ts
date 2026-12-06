import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { addDays, startOfWeek, today, type TpWorkout } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { Cipher } from "../src/crypto.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { TrainerPlanService } from "../src/services/trainerplan.js";

const KEY = "tp_live_" + "a1b2".repeat(10);
// Semana que viene: lunes a domingo.
const MON = addDays(startOfWeek(today("Europe/Madrid")), 7);
const day = (n: number) => addDays(MON, n);

const tp = {
  workouts: [] as TpWorkout[],
  calls: [] as string[],
};

/** Endpoint MCP de TrainerPlan falso (como el real: /v1/mcp/{clave}, herramientas get_me y list_workouts). */
function fakeTrainerPlan(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(async (req, res) => {
    const m = req.url?.match(/^\/v1\/mcp\/([^/?]+)/);
    if (!m || m[1] !== KEY) {
      res.writeHead(401).end(JSON.stringify({ error: "invalid key" }));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    const mcp = new McpServer({ name: "trainerplan", version: "1" });
    mcp.registerTool("get_me", { description: "me" }, async () => {
      tp.calls.push("get_me");
      return { content: [{ type: "text", text: JSON.stringify({ coach: null, athlete: { id: 95867, first_name: "Genis", last_name: "V" } }) }] };
    });
    mcp.registerTool(
      "list_workouts",
      { description: "workouts", inputSchema: { athlete_id: z.number(), from: z.string(), to: z.string(), include: z.string().optional() } },
      async ({ athlete_id, from, to, include }) => {
        tp.calls.push(`list_workouts ${athlete_id} ${include}`);
        const data = tp.workouts.filter((w) => w.date >= from && w.date <= to);
        return { content: [{ type: "text", text: JSON.stringify({ from, to, data }) }] };
      },
    );
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}/v1`, close: () => new Promise((r) => server.close(() => r())) });
    }),
  );
}

const base: TpWorkout[] = [
  { id: 1, type: "plan_workout", date: day(0), activity: "swimming", title: "NATACIÓN", planned: { distance_km: 2.3 }, steps: [{ distance_km: 2.3 }] },
  {
    id: 2,
    type: "plan_workout",
    date: day(1),
    activity: "running",
    title: "CARRERA (20')",
    description: "10' z1\n10' z2\n4x5' RPE 7",
    planned: { duration_seconds: 3480 },
    steps: [
      { duration_seconds: 600, target: { type: "pace_zone", zone: 1 } },
      { duration_seconds: 300, target: { type: "pace_zone", zone: 4 }, repeat: { id: 9, times: 4 } },
      { duration_seconds: 120, target: { type: "pace_zone", zone: 1 }, repeat: { id: 9, times: 4 } },
      { duration_seconds: 600, target: { type: "pace_zone", zone: 1 } },
    ],
  },
  { id: 3, type: "plan_workout", date: day(2), activity: "gym", title: "FUERZA", steps: [] },
  { id: 4, type: "plan_workout", date: day(4), activity: "swimming", title: "NATACIÓN", planned: { distance_km: 2.4 }, steps: [{ distance_km: 2.4 }] },
  { id: 5, type: "plan_workout", date: day(5), activity: "cycling", title: "CICLISMO", description: "2H RODAJE EN GRUPO", planned: { duration_seconds: 9000 }, steps: [{ duration_seconds: 9000 }] },
  { id: 6, type: "plan_workout", date: day(6), activity: "cycling", title: "CICLISMO o LIBRE", steps: [{}] },
];

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let svc: TrainerPlanService;
let fake: Awaited<ReturnType<typeof fakeTrainerPlan>>;
const changed: string[] = [];

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const week = async () => (await req("GET", `/api/workouts?from=${day(0)}&to=${day(6)}`)).body as { id: string; date: string; sport: string; title: string; structure: unknown }[];

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  fake = await fakeTrainerPlan();
  svc = new TrainerPlanService({ cipher: new Cipher("k".repeat(40)), apiUrl: `${fake.url}/`, onChanged: (ctx) => changed.push(ctx.userId) });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), trainerplan: svc });
  token = (await req("POST", "/api/auth/register", { email: "t@x.es", password: "supersecreta", name: "T" })).body.token;
  tp.workouts = structuredClone(base);
});

afterAll(async () => {
  await fake.close();
  await app.close();
  await handle.close();
});

describe("TrainerPlan", () => {
  it("rechaza una clave mala", async () => {
    expect((await req("GET", "/api/trainerplan")).body).toEqual({ available: true, connection: null });
    expect((await req("PUT", "/api/trainerplan", { key: "no es una clave" })).status).toBe(400);
    expect((await req("PUT", "/api/trainerplan", { key: "tp_live_" + "f".repeat(40) })).status).toBe(400);
  });

  it("importa carrera, natación del viernes y bici del sábado", async () => {
    // Vale pegar la URL del conector entera.
    const r = await req("PUT", "/api/trainerplan", { key: `https://api.trainerplan.co/api/v1/mcp/${KEY}`, rules: { run: [1, 2, 3, 4, 5, 6, 7], swim: [5], bike: [6] } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ athleteId: "95867", athleteName: "Genis V", lastError: null });
    expect(JSON.stringify(r.body)).not.toContain(KEY);
    const ws = await week();
    expect(ws.map((w) => [w.date, w.sport, w.title])).toEqual([
      [day(1), "run", "Carrera (20')"],
      [day(4), "swim", "Natación"],
      [day(5), "bike", "Ciclismo"],
    ]);
    expect(changed.length).toBe(1);
    expect(tp.calls).toContain("list_workouts 95867 steps");
    // Sin cambios, no se toca nada.
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ created: 0, updated: 0, deleted: 0 });
  });

  it("sigue los cambios de la entrenadora y respeta lo borrado en Trainiq", async () => {
    // Acepta el plan (copia del atleta con otro id): no se duplica.
    tp.workouts.push({ ...structuredClone(base[1]!), id: 99, type: "workout" });
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ created: 0, deleted: 0 });
    // Cambia la bici del sábado: se actualiza.
    tp.workouts = tp.workouts.map((w) => (w.id === 5 ? { ...w, planned: { duration_seconds: 7200 }, steps: [{ duration_seconds: 7200 }] } : w));
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ updated: 1 });
    expect((await week()).find((w) => w.sport === "bike")).toMatchObject({ plannedDurationS: 7200 });
    // Quita la natación del viernes: se quita en Trainiq.
    tp.workouts = tp.workouts.filter((w) => w.id !== 4);
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ deleted: 1 });
    // El atleta borra la carrera en Trainiq: no vuelve.
    const run = (await week()).find((w) => w.sport === "run")!;
    await req("DELETE", `/api/workouts/${run.id}`);
    expect((await req("POST", "/api/trainerplan/sync")).body).toMatchObject({ created: 0 });
    expect((await week()).map((w) => w.sport)).toEqual(["bike"]);
  });

  it("cambia las reglas y desconecta sin borrar lo importado", async () => {
    const r = await req("PATCH", "/api/trainerplan/rules", { run: [], swim: [1, 5], bike: [6] });
    expect(r.body.rules).toEqual({ run: [], swim: [1, 5], bike: [6] });
    expect((await week()).map((w) => w.sport).sort()).toEqual(["bike", "swim"]);
    expect((await req("DELETE", "/api/trainerplan")).status).toBe(204);
    expect((await req("GET", "/api/trainerplan")).body.connection).toBeNull();
    expect((await week()).length).toBe(2);
  });
});
