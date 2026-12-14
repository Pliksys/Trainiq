import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { Cipher } from "../src/crypto.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { CerebroService } from "../src/services/cerebro.js";
import { createMcpServer } from "../src/mcp/server.js";

const TOKEN = "github_pat_" + "x".repeat(40);

/** Repo de GitHub falso con un cerebro pequeño. */
const files: Record<string, string> = {
  "CLAUDE.md": "# Reglas\n\nNo inventar datos.",
  "wiki/decisiones_vigentes.md": "# Decisiones\n\n- Umbral provisional 4:12/km",
  "operaciones/bloques/bloque_actual.md": "# Bloque actual\n\nSemana 2026-S49",
  "operaciones/semanas/2026-S47.md": "# S47",
  "operaciones/semanas/2026-S48.md": "# Revisión semanal 2026-S48",
  "operaciones/semanas/plantilla_revision_semanal.md": "# Plantilla",
  "raw/export.md": "# privado",
  "scripts/x.py": "print()",
};
const sha = (p: string) => `sha-${p}`;
const github = { calls: [] as string[] };
const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const fakeGithub = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  github.calls.push(u.pathname);
  const auth = new Headers(init?.headers).get("authorization");
  if (auth !== `Bearer ${TOKEN}`) return json(401, { message: "Bad credentials" });
  if (u.pathname === "/repos/yo/cerebro") return json(200, { default_branch: "main" });
  if (u.pathname === "/repos/yo/cerebro/branches/main") return json(200, { name: "main" });
  if (u.pathname === "/repos/yo/cerebro/git/trees/main") {
    return json(200, { truncated: false, tree: Object.entries(files).map(([path, c]) => ({ path, type: "blob", sha: sha(path), size: c.length })) });
  }
  const blob = u.pathname.match(/^\/repos\/yo\/cerebro\/git\/blobs\/(.+)$/);
  if (blob) {
    const path = Object.keys(files).find((p) => sha(p) === decodeURIComponent(blob[1]!));
    return path ? new Response(files[path]) : json(404, {});
  }
  return json(404, { message: "Not Found" });
}) as typeof fetch;

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let cerebro: CerebroService;
let userId = "";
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

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  cerebro = new CerebroService({ cipher: new Cipher("k".repeat(40)), fetch: fakeGithub });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), cerebro, allowSignup: true });
  const r = await req("POST", "/api/auth/register", { email: "c@x.es", password: "supersecreta", name: "Coach" });
  token = r.body.token;
  userId = r.body.user.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Cerebro", () => {
  it("sin conectar responde 409", async () => {
    expect((await req("GET", "/api/cerebro")).body).toEqual({ available: true, connection: null, creating: null });
    expect((await req("GET", "/api/cerebro/overview")).status).toBe(409);
  });

  it("rechaza un token que GitHub no acepta", async () => {
    const r = await req("PUT", "/api/cerebro", { repo: "yo/cerebro", token: "github_pat_" + "y".repeat(40) });
    expect(r.status).toBe(400);
  });

  it("conecta, resume y lee solo Markdown fuera de raw/", async () => {
    const r = await req("PUT", "/api/cerebro", { repo: "https://github.com/yo/cerebro", token: TOKEN });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ repo: "yo/cerebro", branch: "main" });
    const o = (await req("GET", "/api/cerebro/overview")).body;
    expect(o.sections.map((s: { key: string }) => s.key)).toEqual(["block", "week", "decisions"]);
    expect(o.sections[1]).toMatchObject({ path: "operaciones/semanas/2026-S48.md", content: "# Revisión semanal 2026-S48" });
    const paths = o.files.map((f: { path: string }) => f.path);
    expect(paths).toContain("CLAUDE.md");
    expect(paths).not.toContain("raw/export.md");
    expect(paths).not.toContain("scripts/x.py");
    expect((await req("GET", "/api/cerebro/file?path=raw/export.md")).status).toBe(404);
    expect((await req("GET", "/api/cerebro/file?path=wiki/decisiones_vigentes.md")).body.content).toContain("4:12/km");
    // El token no sale nunca en las respuestas.
    expect(JSON.stringify(o)).not.toContain(TOKEN);
  });
});

describe("MCP", () => {
  const connect = async (uid: string) => {
    const server = createMcpServer({ db: handle.db, userId: uid }, { cerebro });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "1.0.0" });
    await Promise.all([server.connect(b), client.connect(a)]);
    return client;
  };
  const text = (r: object) => ((r as { content: { text: string }[] }).content)[0]!.text;

  it("lee el cerebro con herramientas de solo lectura", async () => {
    const client = await connect(userId);
    const { tools } = await client.listTools();
    for (const name of ["list_cerebro_files", "read_cerebro_file"]) {
      expect(tools.find((t) => t.name === name)?.annotations?.readOnlyHint).toBe(true);
    }
    const files = JSON.parse(text(await client.callTool({ name: "list_cerebro_files", arguments: {} })));
    expect(files.repo).toBe("yo/cerebro");
    expect(files.files.map((f: { path: string }) => f.path)).toContain("wiki/decisiones_vigentes.md");
    const file = JSON.parse(text(await client.callTool({ name: "read_cerebro_file", arguments: { path: "CLAUDE.md" } })));
    expect(file.content).toContain("No inventar datos.");
    const raw = await client.callTool({ name: "read_cerebro_file", arguments: { path: "raw/export.md" } });
    expect(raw.isError).toBe(true);
    await client.close();
  });

  it("ofrece prompts de coach con las reglas", async () => {
    const client = await connect(userId);
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(["estado_semana", "revision_semanal", "proponer_semana", "pasar_plan_entrenadora", "afinar_propuesta", "ajustar_semana", "preparar_competicion", "crear_cerebro_github"]);
    const p = await client.getPrompt({ name: "revision_semanal", arguments: { semana: "2026-S48" } });
    const body = (p.messages[0]!.content as { text: string }).text;
    expect(body).toContain("2026-S48");
    expect(body).toContain("No inventes datos");
    expect(body).toContain("Trainiq es el calendario maestro");
    await client.close();
  });

  it("sin cerebro conectado, la herramienta da error", async () => {
    const other = await req("POST", "/api/auth/register", { email: "o@x.es", password: "supersecreta", name: "Otro" });
    const client = await connect(other.body.user.id);
    const r = await client.callTool({ name: "list_cerebro_files", arguments: {} });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("No hay ningún cerebro conectado");
    await client.close();
  });
});
