import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let session = "";
const BASE = "https://trainiq.example.com";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

const json = async (method: string, url: string, body?: unknown, token?: string) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, headers: res.headers, body: res.body ? res.json() : null };
};
const form = async (url: string, fields: Record<string, string>) => {
  const res = await app.inject({ method: "POST", url, headers: { "content-type": "application/x-www-form-urlencoded" }, payload: new URLSearchParams(fields).toString() });
  return { status: res.statusCode, headers: res.headers, body: res.json() };
};
const mcpList = (token: string) =>
  app.inject({
    method: "POST",
    url: "/mcp",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), publicUrl: BASE });
  const r = await json("POST", "/api/auth/register", { email: "yo@example.com", password: "supersecreta", name: "Atleta" });
  session = r.body.token;
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("OAuth para conectores MCP", () => {
  let clientId = "";
  let refresh = "";
  let access = "";

  it("el MCP sin token dice dónde está la metadata", async () => {
    const r = await mcpList("");
    expect(r.statusCode).toBe(401);
    expect(r.headers["www-authenticate"]).toBe(`Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource"`);
    const pr = await json("GET", "/.well-known/oauth-protected-resource");
    expect(pr.body).toMatchObject({ resource: `${BASE}/mcp`, authorization_servers: [BASE] });
    const as = await json("GET", "/.well-known/oauth-authorization-server");
    expect(as.body).toMatchObject({ issuer: BASE, token_endpoint: `${BASE}/oauth/token`, code_challenge_methods_supported: ["S256"] });
  });

  it("registro dinámico: https o localhost", async () => {
    expect((await json("POST", "/oauth/register", { client_name: "Malo", redirect_uris: ["http://evil.example.com/cb"] })).body.error).toBe("invalid_redirect_uri");
    const r = await json("POST", "/oauth/register", { client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" });
    expect(r.status).toBe(201);
    clientId = r.body.client_id;
    expect(clientId).toMatch(/^tqc_/);
    expect((await json("GET", `/api/oauth/client?client_id=${clientId}&redirect_uri=${encodeURIComponent(REDIRECT)}`)).body).toEqual({ name: "Claude", redirectHost: "claude.ai" });
    expect((await json("GET", `/api/oauth/client?client_id=${clientId}&redirect_uri=${encodeURIComponent("https://otro.example.com/cb")}`)).status).toBe(400);
  });

  it("apps nativas: esquema privado con forma de dominio (RFC 8252), no cualquiera", async () => {
    for (const bad of ["mapride://trainiq", "javascript:alert(1)", "data:text/html,x"]) {
      expect((await json("POST", "/oauth/register", { client_name: "Malo", redirect_uris: [bad] })).body.error).toBe("invalid_redirect_uri");
    }
    const app = "com.pliksys.mapride:/trainiq";
    const r = await json("POST", "/oauth/register", { client_name: "MapRide", redirect_uris: [app], token_endpoint_auth_method: "none" });
    expect(r.status).toBe(201);
    expect((await json("GET", `/api/oauth/client?client_id=${r.body.client_id}&redirect_uri=${encodeURIComponent(app)}`)).body).toEqual({ name: "MapRide", redirectHost: "la app (com.pliksys.mapride)" });
  });

  const authorize = (approve: boolean) =>
    json("POST", "/api/oauth/authorize", { client_id: clientId, redirect_uri: REDIRECT, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "xyz", approve }, session);

  it("autoriza con sesión y canjea el código con PKCE", async () => {
    expect((await json("POST", "/api/oauth/authorize", { client_id: clientId })).status).toBe(401); // sin sesión
    const denied = new URL((await authorize(false)).body.redirect);
    expect(denied.searchParams.get("error")).toBe("access_denied");

    const url = new URL((await authorize(true)).body.redirect);
    expect(url.origin + url.pathname).toBe(REDIRECT);
    expect(url.searchParams.get("state")).toBe("xyz");
    const code = url.searchParams.get("code")!;

    const bad = await form("/oauth/token", { grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: "x".repeat(43) });
    expect(bad.body.error).toBe("invalid_grant");
    // Un código vale una vez, aunque el primer intento fallara.
    const again = await form("/oauth/token", { grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier });
    expect(again.body.error).toBe("invalid_grant");

    const code2 = new URL((await authorize(true)).body.redirect).searchParams.get("code")!;
    const ok = await form("/oauth/token", { grant_type: "authorization_code", code: code2, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier });
    expect(ok.status).toBe(200);
    expect(ok.headers["cache-control"]).toBe("no-store");
    expect(ok.body).toMatchObject({ token_type: "Bearer", expires_in: 3600 });
    access = ok.body.access_token;
    refresh = ok.body.refresh_token;
    expect((await mcpList(access)).statusCode).toBe(200);
  });

  it("el refresco rota y el antiguo deja de valer", async () => {
    const r = await form("/oauth/token", { grant_type: "refresh_token", refresh_token: refresh, client_id: clientId });
    expect(r.status).toBe(200);
    expect(r.body.refresh_token).not.toBe(refresh);
    expect((await form("/oauth/token", { grant_type: "refresh_token", refresh_token: refresh, client_id: clientId })).body.error).toBe("invalid_grant");
    access = r.body.access_token;
    refresh = r.body.refresh_token;
    expect((await mcpList(access)).statusCode).toBe(200);
  });

  it("se lista como app conectada y se puede revocar", async () => {
    expect((await json("GET", "/api/tokens", undefined, session)).body).toHaveLength(0); // no se mezcla con los personales
    const list = await json("GET", "/api/oauth/connections", undefined, session);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ clientId, name: "Claude" });
    expect((await json("DELETE", `/api/oauth/connections/${clientId}`, undefined, session)).status).toBe(204);
    expect((await mcpList(access)).statusCode).toBe(401);
    expect((await form("/oauth/token", { grant_type: "refresh_token", refresh_token: refresh })).body.error).toBe("invalid_grant");
  });

  // 12 logins con hash de contraseña gastan CPU: con el resto de ficheros en paralelo
  // pasa de los 5 s por defecto.
  it("limita los intentos de login", { timeout: 20_000 }, async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await json("POST", "/api/auth/login", { email: "yo@example.com", password: "malamala1" })).status;
    expect(last).toBe(429);
  });
});
