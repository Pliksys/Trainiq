import { inflateRawSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { Cipher } from "../src/crypto.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { CerebroService } from "../src/services/cerebro.js";
import { crc32 } from "../src/zip.js";

/** GitHub de mentira: un cerebro con reglas, wiki, raw/ (no se lee), una imagen y un nombre raro. */
const BLOBS: Record<string, string> = {
  c1: "# Reglas\n\nNunca dos días seguidos de series.",
  w1: "# Salud\n\nFascitis plantar en 2025: cuidado con la pista.",
  x1: "# Raro",
};
const github = (async (url: string) => {
  const p = new URL(url).pathname;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (p === "/repos/ana/cerebro") return json(200, { default_branch: "main" });
  if (p === "/repos/ana/cerebro/branches/main") return json(200, {});
  if (p === "/repos/ana/cerebro/git/trees/main")
    return json(200, {
      truncated: false,
      tree: [
        { path: "CLAUDE.md", type: "blob", sha: "c1", size: 40 },
        { path: "wiki/salud.md", type: "blob", sha: "w1", size: 50 },
        { path: "raw/garmin.md", type: "blob", sha: "r1", size: 10 },
        { path: "foto.png", type: "blob", sha: "p1", size: 10 },
        { path: "wiki/a b?.md", type: "blob", sha: "x1", size: 6 },
      ],
    });
  const blob = p.match(/^\/repos\/ana\/cerebro\/git\/blobs\/(\w+)$/);
  if (blob && BLOBS[blob[1]!]) return new Response(BLOBS[blob[1]!], { status: 200 });
  return json(404, {});
}) as typeof fetch;

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let mcpToken = "";

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, headers: res.headers, raw: res.rawPayload, body: res.headers["content-type"]?.includes("json") ? res.json() : null };
};
const mcp = async (name: string, args: Record<string, unknown> = {}) => {
  const res = await app.inject({
    method: "POST",
    url: "/mcp",
    headers: { authorization: `Bearer ${mcpToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const r = res.json().result as { isError?: boolean; content: { text: string }[] };
  const text = r.content[0]!.text;
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* mensaje de error */
  }
  return { error: !!r.isError, data: data as any };
};

/** Lee las entradas de un .zip (nombre y contenido) recorriendo las cabeceras locales. */
function unzip(buf: Buffer) {
  const out: Record<string, string> = {};
  let o = 0;
  while (buf.readUInt32LE(o) === 0x04034b50) {
    const method = buf.readUInt16LE(o + 8);
    const crc = buf.readUInt32LE(o + 14);
    const size = buf.readUInt32LE(o + 18);
    const nameLen = buf.readUInt16LE(o + 26);
    const extra = buf.readUInt16LE(o + 28);
    const name = buf.subarray(o + 30, o + 30 + nameLen).toString("utf8");
    const data = buf.subarray(o + 30 + nameLen + extra, o + 30 + nameLen + extra + size);
    const content = method === 8 ? inflateRawSync(data) : data;
    expect(crc32(content)).toBe(crc);
    out[name] = content.toString("utf8");
    o += 30 + nameLen + extra + size;
  }
  return out;
}

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  const cerebro = new CerebroService({ cipher: new Cipher("k".repeat(40)), fetch: github });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), cerebro });
  token = (await req("POST", "/api/auth/register", { email: "ana@x.es", password: "supersecreta", name: "Ana" })).body.token;
  mcpToken = (await req("POST", "/api/tokens", { name: "Claude" })).body.token;
  await req("PUT", "/api/cerebro", { repo: "ana/cerebro", token: "github_pat_" + "x".repeat(30) });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Cerebro de GitHub", () => {
  it("se descarga en .zip solo con los .md de fuera de raw/", async () => {
    const r = await req("GET", "/api/cerebro/export.zip");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("application/zip");
    expect(r.headers["content-disposition"]).toMatch(/^attachment; filename="cerebro-\d{4}-\d{2}-\d{2}\.zip"$/);
    const files = unzip(r.raw);
    expect(Object.keys(files).sort()).toEqual(["cerebro/CLAUDE.md", "cerebro/wiki/a b?.md", "cerebro/wiki/salud.md"]);
    expect(files["cerebro/wiki/salud.md"]).toContain("Fascitis");
  });

  it("se busca sin tildes ni mayúsculas, pero no se puede editar desde Claude", async () => {
    const s = await mcp("search_cerebro", { query: "fascitis PLANTAR" });
    expect(s.data.matches).toEqual([{ path: "wiki/salud.md", line: 3, text: "Fascitis plantar en 2025: cuidado con la pista." }]);
    expect((await mcp("search_cerebro", { query: "salud" })).data.matches[0]).toMatchObject({ path: "wiki/salud.md", line: 0 });
    const e = await mcp("edit_cerebro_file", { path: "CLAUDE.md", old_text: "Nunca", new_text: "Jamás", message: "x" });
    expect(e.error).toBe(true);
    expect(e.data).toContain("GitHub");
  });

  it("se importa a Trainiq: copia los .md, avisa de lo que no cabe y quita GitHub", async () => {
    const r = await req("POST", "/api/cerebro/import");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ imported: 2, skipped: [{ path: "wiki/a b?.md", reason: "nombre no admitido" }], repo: "ana/cerebro", branch: "main" });
    const st = (await req("GET", "/api/cerebro")).body;
    expect(st.connection).toMatchObject({ kind: "trainiq" });
    const h = (await req("GET", "/api/cerebro/history")).body;
    expect(h).toHaveLength(2);
    expect(h[0]).toMatchObject({ author: "atleta", message: "Importado de GitHub (ana/cerebro@main)" });
    // Ya no hay GitHub que importar.
    expect((await req("POST", "/api/cerebro/import")).status).toBe(409);
  });
});

describe("Herramientas MCP del cerebro en Trainiq", () => {
  it("edita un fragmento exacto y solo si es único", async () => {
    const ok = await mcp("edit_cerebro_file", { path: "CLAUDE.md", old_text: "Nunca dos días", new_text: "Jamás $& dos días", message: "Más claro" });
    expect(ok.error).toBe(false);
    expect((await req("GET", "/api/cerebro/file?path=CLAUDE.md")).body.content).toBe("# Reglas\n\nJamás $& dos días seguidos de series.");
    const missing = await mcp("edit_cerebro_file", { path: "CLAUDE.md", old_text: "no está", new_text: "x", message: "x" });
    expect(missing.error).toBe(true);
    await mcp("write_cerebro_file", { path: "notas.md", content: "a\na\n", message: "x" });
    const twice = await mcp("edit_cerebro_file", { path: "notas.md", old_text: "a", new_text: "b", message: "x" });
    expect(twice.error).toBe(true);
    expect(twice.data).toContain("2 veces");
  });

  it("mueve, borra y deja todo en el historial", async () => {
    expect((await mcp("move_cerebro_file", { from: "notas.md", to: "wiki/salud.md" })).error).toBe(true);
    const m = await mcp("move_cerebro_file", { from: "notas.md", to: "operaciones/notas.md" });
    expect(m.data).toEqual({ from: "notas.md", to: "operaciones/notas.md" });
    const d = await mcp("delete_cerebro_file", { path: "operaciones/notas.md", message: "Ya no hace falta" });
    expect(d.data).toEqual({ deleted: "operaciones/notas.md" });
    expect((await mcp("delete_cerebro_file", { path: "operaciones/notas.md" })).error).toBe(true);
    const h = (await mcp("cerebro_history", { path: "operaciones/notas.md" })).data;
    expect(h.map((v: { author: string; deleted: boolean }) => [v.author, v.deleted])).toEqual([
      ["claude", true],
      ["claude", false],
    ]);
    const v = (await mcp("cerebro_history", { version_id: h[1].id })).data;
    expect(v).toMatchObject({ path: "operaciones/notas.md", content: "a\na\n" });
    const files = (await req("GET", "/api/cerebro/overview")).body.files.map((f: { path: string }) => f.path);
    expect(files).toEqual(["CLAUDE.md", "wiki/salud.md"]);
  });

  it("el .zip sale de Trainiq tras importar", async () => {
    const files = unzip((await req("GET", "/api/cerebro/export.zip")).raw);
    expect(files["cerebro/CLAUDE.md"]).toContain("Jamás");
    expect((await req("GET", "/api/cerebro/search?q=pista")).body.matches).toHaveLength(1);
  });
});

describe("Informes y propuestas por MCP", () => {
  it("da la forma y la semana como en las pantallas", async () => {
    const f = (await mcp("get_form_report")).data;
    expect(f.form).toMatchObject({ ctl: 0, atl: 0, tsb: 0 });
    expect(f.pmc).toBeUndefined();
    expect((await mcp("get_form_report", { series: true })).data.pmc.length).toBeGreaterThan(90);
    const w = (await mcp("get_week_report")).data;
    expect(w.days).toHaveLength(7);
  });

  it("sin propuestas pendientes, aplicar da error", async () => {
    const r = await mcp("apply_ai_plan");
    expect(r.error).toBe(true);
    expect(r.data).toContain("No hay ninguna propuesta pendiente");
  });

  it("anota las herramientas nuevas", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${mcpToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const tools = Object.fromEntries((res.json().result.tools as { name: string; annotations: Record<string, boolean> }[]).map((t) => [t.name, t.annotations]));
    expect(tools.search_cerebro?.readOnlyHint).toBe(true);
    expect(tools.cerebro_history?.readOnlyHint).toBe(true);
    expect(tools.delete_cerebro_file?.destructiveHint).toBe(true);
    expect(tools.apply_ai_plan?.destructiveHint).toBe(true);
    expect(tools.edit_cerebro_file?.destructiveHint).toBe(false);
  });
});
