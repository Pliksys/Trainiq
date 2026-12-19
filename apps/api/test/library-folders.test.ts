import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { seedExercises } from "../src/services/exercises.js";

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let other = "";
let apiToken = "";

const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${auth}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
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

const intervals = {
  primaryMetric: "power",
  items: [
    { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.65 } },
    { type: "repeat", count: 4, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 240 }, target: { metric: "power", unit: "pct_ftp", low: 1.05, high: 1.1 } }] },
  ],
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  await seedExercises(handle.db);
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true });
  token = (await req("POST", "/api/auth/register", { email: "f@x.es", password: "supersecreta", name: "F" })).body.token;
  other = (await req("POST", "/api/auth/register", { email: "g@x.es", password: "supersecreta", name: "G" })).body.token;
  await req("PATCH", "/api/me", { ftp: 250 });
  apiToken = (await req("POST", "/api/tokens", { name: "Claude" })).body.token;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("carpetas de la biblioteca", () => {
  it("crea carpetas vacías, sin duplicar, y solo para su usuario", async () => {
    expect((await req("POST", "/api/template-folders", { name: "Pretemporada" })).status).toBe(201);
    expect((await req("POST", "/api/template-folders", { name: "Pretemporada" })).status).toBe(409);
    expect((await req("GET", "/api/template-folders")).body).toEqual([{ name: "Pretemporada", count: 0 }]);
    expect((await req("GET", "/api/template-folders", undefined, other)).body).toEqual([]);
  });

  it("crea una plantilla desde cero en una carpeta nueva y la carpeta se queda al vaciarla", async () => {
    const t = (await req("POST", "/api/templates", { sport: "bike", title: "4×4' VO2", folder: "Calidad", structure: intervals })).body;
    expect(t.estimate.durationS).toBe(600 + 4 * 240);
    expect((await req("GET", "/api/template-folders")).body).toEqual([
      { name: "Calidad", count: 1 },
      { name: "Pretemporada", count: 0 },
    ]);
    await req("PATCH", `/api/templates/${t.id}`, { folder: "Pretemporada" });
    expect((await req("GET", "/api/template-folders")).body).toEqual([
      { name: "Calidad", count: 0 },
      { name: "Pretemporada", count: 1 },
    ]);
  });

  it("cambia el nombre (con sus plantillas) y borra moviendo o borrando las plantillas", async () => {
    const r = await req("PATCH", "/api/template-folders", { from: "Pretemporada", to: "Base" });
    expect(r.body).toEqual({ name: "Base", count: 1 });
    expect((await req("GET", "/api/templates")).body[0].folder).toBe("Base");
    expect((await req("PATCH", "/api/template-folders", { from: "No existe", to: "X" })).status).toBe(404);

    const moved = await req("DELETE", "/api/template-folders?name=Base");
    expect(moved.body).toEqual({ deleted: "Base", templatesMoved: 1, templatesDeleted: 0 });
    const list = (await req("GET", "/api/templates")).body;
    expect(list).toHaveLength(1);
    expect(list[0].folder).toBeNull();

    await req("PATCH", `/api/templates/${list[0].id}`, { folder: "Calidad" });
    const gone = await req("DELETE", "/api/template-folders?name=Calidad&templates=delete");
    expect(gone.body.templatesDeleted).toBe(1);
    expect((await req("GET", "/api/templates")).body).toEqual([]);
    expect((await req("GET", "/api/template-folders")).body).toEqual([]);
  });
});

describe("biblioteca por MCP", () => {
  it("crea, busca, cambia y borra plantillas y carpetas", async () => {
    expect((await mcp("create_library_folder", { name: "Rodillo" })).data).toEqual({ name: "Rodillo", count: 0 });
    const t = await mcp("create_library_workout", { sport: "bike", title: "VO2 cortas", folder: "Rodillo", structure: intervals });
    expect(t.error, String(t.data)).toBe(false);
    await mcp("create_library_workout", { sport: "run", title: "Rodaje suave", structure: { primaryMetric: "pace", items: [] } });

    const found = (await mcp("list_library_workouts", { search: "vo2" })).data;
    expect(found.templates.map((x: { title: string }) => x.title)).toEqual(["VO2 cortas"]);
    expect(found.folders).toEqual([{ name: "Rodillo", count: 1 }]);
    expect((await mcp("list_library_workouts", { folder: "" })).data.templates.map((x: { title: string }) => x.title)).toEqual(["Rodaje suave"]);

    const up = await mcp("update_library_workout", { id: t.data.id, title: "VO2 4×4'" });
    expect(up.data.title).toBe("VO2 4×4'");
    expect(up.data.structure.items).toHaveLength(2);

    const str = await mcp("create_library_workout", { sport: "strength", title: "Fuerza", strength: { blocks: [{ type: "single", exercises: [{ exerciseId: "back-squat", sets: [{ reps: 5 }] }] }] } });
    expect(str.error, String(str.data)).toBe(false);
    expect(str.data.strength.blocks[0].exercises[0].name).toBe("Sentadilla trasera con barra");
    expect((await mcp("create_library_workout", { sport: "strength", title: "x", strength: { blocks: [{ type: "single", exercises: [{ exerciseId: "no-existe", sets: [{ reps: 1 }] }] }] } })).error).toBe(true);

    expect((await mcp("rename_library_folder", { from: "Rodillo", to: "Interior" })).data).toEqual({ name: "Interior", count: 1 });
    expect((await mcp("delete_library_workout", { id: str.data.id })).data).toEqual({ deleted: str.data.id });
    expect((await mcp("delete_library_folder", { name: "Interior" })).data.templatesMoved).toBe(1);
  });
});
