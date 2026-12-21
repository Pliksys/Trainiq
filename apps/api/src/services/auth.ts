import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { apiTokens, users } from "../db/schema.js";
import { HttpError, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { publicUser } from "./profile.js";

const TOKEN_PREFIX = "tiq_";
let dummyHash: string | undefined;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function userCount(db: Db): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(users);
  return r?.n ?? 0;
}

export async function register(db: Db, input: { email: string; password: string; name: string }, role: "athlete" | "admin" = "athlete") {
  const email = input.email.trim().toLowerCase();
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) throw new HttpError(409, "Ya existe un usuario con ese email");
  const passwordHash = await bcrypt.hash(input.password, 12);
  const [u] = await db.insert(users).values({ email, passwordHash, name: input.name, role }).returning();
  return publicUser(u!);
}

export async function login(db: Db, email: string, password: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  // Comparar siempre para no revelar si el email existe por el tiempo de respuesta.
  dummyHash ??= await bcrypt.hash("trainiq", 12);
  const ok = await bcrypt.compare(password, u?.passwordHash ?? dummyHash);
  if (!u || !ok) throw new HttpError(401, "Email o contraseña incorrectos");
  return publicUser(u);
}

/** Crea un token personal. Se devuelve en claro solo esta vez. */
export async function createApiToken(ctx: Ctx, name: string) {
  const token = TOKEN_PREFIX + randomBytes(24).toString("base64url");
  const [row] = await ctx.db
    .insert(apiTokens)
    .values({ userId: ctx.userId, name, tokenHash: hashToken(token), prefix: token.slice(0, 10) })
    .returning({ id: apiTokens.id, name: apiTokens.name, prefix: apiTokens.prefix, createdAt: apiTokens.createdAt });
  return { ...row!, token };
}

export async function listApiTokens(ctx: Ctx) {
  return ctx.db
    .select({ id: apiTokens.id, name: apiTokens.name, prefix: apiTokens.prefix, lastUsedAt: apiTokens.lastUsedAt, createdAt: apiTokens.createdAt })
    .from(apiTokens)
    // Los de OAuth (conectores) se listan aparte, como aplicaciones conectadas.
    .where(and(eq(apiTokens.userId, ctx.userId), isNull(apiTokens.clientId)))
    .orderBy(desc(apiTokens.createdAt));
}

export async function deleteApiToken(ctx: Ctx, id: string) {
  const r = await ctx.db
    .delete(apiTokens)
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, ctx.userId), isNull(apiTokens.clientId)))
    .returning({ id: apiTokens.id });
  if (r.length === 0) throw notFound("Token");
}

/** Devuelve el usuario dueño del token (si no ha caducado), o null. */
export async function verifyApiToken(db: Db, token: string): Promise<string | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const [row] = await db
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, new Date()))))
    .returning({ userId: apiTokens.userId });
  return row?.userId ?? null;
}
