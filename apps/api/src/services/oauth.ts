import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, lt, max, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { apiTokens, oauthClients, oauthCodes, oauthRefreshTokens } from "../db/schema.js";
import { HttpError, notFound } from "../errors.js";
import { hashToken } from "./auth.js";
import type { Ctx } from "./context.js";

/**
 * Servidor OAuth 2.1 mínimo para el MCP (lo que piden los conectores de claude.ai):
 * registro dinámico de clientes (RFC 7591), código de autorización con PKCE S256 y
 * tokens de refresco que rotan. Los tokens de acceso son tokens `tiq_` normales con
 * caducidad y la app a la que pertenecen, así que el MCP los valida igual que los
 * personales.
 */

export const ACCESS_TTL_S = 3600;
const REFRESH_TTL_MS = 90 * 24 * 3600 * 1000;
const CODE_TTL_MS = 10 * 60 * 1000;

/** Error con el formato de OAuth (RFC 6749 §5.2). */
export class OAuthError extends Error {
  constructor(
    public code: "invalid_request" | "invalid_client" | "invalid_grant" | "unsupported_grant_type" | "invalid_redirect_uri" | "invalid_client_metadata",
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const random = (bytes = 32) => randomBytes(bytes).toString("base64url");

/** https, o http solo en localhost (Claude Code y apps de escritorio). */
export function validRedirectUri(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    // Apps nativas (RFC 8252 §7.1): esquema privado con forma de dominio invertido,
    // p. ej. com.pliksys.mapride:/trainiq (MapRide). Siempre con PKCE.
    if (/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:$/.test(u.protocol)) return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

export const RegisterInput = z.object({
  client_name: z.string().min(1).max(100).optional(),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().optional(),
});

export async function registerClient(db: Db, raw: unknown) {
  const parsed = RegisterInput.safeParse(raw);
  if (!parsed.success) throw new OAuthError("invalid_client_metadata", "Datos de registro no válidos");
  const input = parsed.data;
  const bad = input.redirect_uris.find((u) => !validRedirectUri(u));
  if (bad) throw new OAuthError("invalid_redirect_uri", `redirect_uri no permitida: ${bad}`);
  if (input.token_endpoint_auth_method && input.token_endpoint_auth_method !== "none") {
    throw new OAuthError("invalid_client_metadata", "Solo clientes públicos (token_endpoint_auth_method none) con PKCE");
  }
  // Limpieza: clientes de más de un día que nunca llegaron a autorizarse.
  await db.execute(sql`
    delete from oauth_clients c where c.created_at < now() - interval '1 day'
      and not exists (select 1 from oauth_refresh_tokens r where r.client_id = c.id)
      and not exists (select 1 from api_tokens t where t.client_id = c.id)`);
  const [c] = await db
    .insert(oauthClients)
    .values({ id: `tqc_${random(16)}`, name: input.client_name ?? "Aplicación", redirectUris: input.redirect_uris })
    .returning();
  return {
    client_id: c!.id,
    client_name: c!.name,
    redirect_uris: c!.redirectUris,
    client_id_issued_at: Math.floor(c!.createdAt.getTime() / 1000),
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  };
}

async function getClient(db: Db, clientId: string) {
  const [c] = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId));
  return c;
}

/** Datos para la pantalla de consentimiento. Valida cliente y redirect_uri. */
export async function clientInfo(db: Db, clientId: string, redirectUri: string) {
  const c = await getClient(db, clientId);
  if (!c) throw new HttpError(400, "Aplicación desconocida: vuelve a añadir el conector");
  if (!c.redirectUris.includes(redirectUri)) throw new HttpError(400, "La dirección de vuelta no es la registrada por la aplicación");
  const u = new URL(redirectUri);
  // App nativa (esquema privado): se muestra la app, no un dominio.
  return { name: c.name, redirectHost: u.host || `la app (${u.protocol.slice(0, -1)})` };
}

export const AuthorizeInput = z.object({
  client_id: z.string().min(1),
  redirect_uri: z.string().min(1),
  response_type: z.literal("code"),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal("S256"),
  state: z.string().max(2000).optional(),
  scope: z.string().max(500).optional(),
  resource: z.string().max(2000).optional(),
  approve: z.boolean(),
});

/** El usuario (con sesión) aprueba o rechaza: devuelve a dónde redirigir. */
export async function authorize(ctx: Ctx, raw: unknown): Promise<{ redirect: string }> {
  const input = AuthorizeInput.parse(raw);
  await clientInfo(ctx.db, input.client_id, input.redirect_uri);
  const url = new URL(input.redirect_uri);
  if (input.state) url.searchParams.set("state", input.state);
  if (!input.approve) {
    url.searchParams.set("error", "access_denied");
    return { redirect: url.toString() };
  }
  const code = random();
  await ctx.db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, new Date()));
  await ctx.db.insert(oauthCodes).values({
    codeHash: hashToken(code),
    clientId: input.client_id,
    userId: ctx.userId,
    redirectUri: input.redirect_uri,
    codeChallenge: input.code_challenge,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  url.searchParams.set("code", code);
  return { redirect: url.toString() };
}

async function issueTokens(db: Db, userId: string, clientId: string) {
  const c = await getClient(db, clientId);
  const access = `tiq_${random(24)}`;
  const refresh = `tqr_${random(32)}`;
  // Fuera los tokens de acceso caducados de esta app.
  await db.delete(apiTokens).where(and(eq(apiTokens.clientId, clientId), lt(apiTokens.expiresAt, new Date())));
  await db.insert(apiTokens).values({
    userId,
    clientId,
    name: c?.name ?? "OAuth",
    tokenHash: hashToken(access),
    prefix: access.slice(0, 10),
    expiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
  });
  await db.insert(oauthRefreshTokens).values({ tokenHash: hashToken(refresh), clientId, userId, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: "trainiq" };
}

/** S256: base64url(sha256(verifier)) == challenge. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  return createHash("sha256").update(verifier).digest("base64url") === challenge;
}

/** Endpoint /oauth/token (application/x-www-form-urlencoded). */
export async function token(db: Db, body: Record<string, string | undefined>) {
  const clientId = body.client_id;
  if (body.grant_type === "authorization_code") {
    const { code, redirect_uri: redirectUri, code_verifier: verifier } = body;
    if (!code || !redirectUri || !verifier || !clientId) throw new OAuthError("invalid_request", "Faltan code, redirect_uri, code_verifier o client_id");
    // Un solo uso: se borra al canjearlo, salga bien o mal.
    const [row] = await db.delete(oauthCodes).where(eq(oauthCodes.codeHash, hashToken(code))).returning();
    if (!row || row.expiresAt < new Date()) throw new OAuthError("invalid_grant", "Código no válido o caducado");
    if (row.clientId !== clientId || row.redirectUri !== redirectUri) throw new OAuthError("invalid_grant", "El código no es de esta aplicación");
    if (!pkceMatches(verifier, row.codeChallenge)) throw new OAuthError("invalid_grant", "code_verifier incorrecto");
    return issueTokens(db, row.userId, row.clientId);
  }
  if (body.grant_type === "refresh_token") {
    if (!body.refresh_token) throw new OAuthError("invalid_request", "Falta refresh_token");
    const [row] = await db.delete(oauthRefreshTokens).where(eq(oauthRefreshTokens.tokenHash, hashToken(body.refresh_token))).returning();
    if (!row || row.expiresAt < new Date()) throw new OAuthError("invalid_grant", "Token de refresco no válido o caducado");
    if (clientId && clientId !== row.clientId) throw new OAuthError("invalid_grant", "El token no es de esta aplicación");
    return issueTokens(db, row.userId, row.clientId);
  }
  throw new OAuthError("unsupported_grant_type", "grant_type no soportado");
}

/** Apps conectadas por OAuth del usuario (para revocarlas en Ajustes). */
export async function listConnections(ctx: Ctx) {
  const rows = await ctx.db
    .select({
      clientId: oauthRefreshTokens.clientId,
      name: oauthClients.name,
      connectedAt: sql<Date>`min(${oauthRefreshTokens.createdAt})`.mapWith((v) => new Date(v)),
      lastUsedAt: max(oauthRefreshTokens.createdAt),
    })
    .from(oauthRefreshTokens)
    .innerJoin(oauthClients, eq(oauthClients.id, oauthRefreshTokens.clientId))
    .where(eq(oauthRefreshTokens.userId, ctx.userId))
    .groupBy(oauthRefreshTokens.clientId, oauthClients.name)
    .orderBy(desc(max(oauthRefreshTokens.createdAt)));
  return rows.map((r) => ({ ...r, lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt) : null }));
}

/** Revoca una app: borra sus tokens de acceso y de refresco de este usuario. */
export async function revokeConnection(ctx: Ctx, clientId: string) {
  const a = await ctx.db.delete(apiTokens).where(and(eq(apiTokens.userId, ctx.userId), eq(apiTokens.clientId, clientId))).returning({ id: apiTokens.id });
  const r = await ctx.db
    .delete(oauthRefreshTokens)
    .where(and(eq(oauthRefreshTokens.userId, ctx.userId), eq(oauthRefreshTokens.clientId, clientId)))
    .returning({ id: oauthRefreshTokens.id });
  if (a.length + r.length === 0) throw notFound("Conexión");
}

