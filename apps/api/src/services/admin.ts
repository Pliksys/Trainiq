import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { activities, garminConnections, invitations, passwordResets, stravaConnections, trainerplanConnections, userAvatars, users } from "../db/schema.js";
import { HttpError, badRequest, conflict, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { buildInvitationEmail, buildPasswordResetEmail, type EmailService } from "./email.js";
import { publicUser } from "./profile.js";

/**
 * Panel de admin: invitaciones (Trainiq es cerrado: solo entra quien invita el admin),
 * usuarios y estado del sistema. Todo lo de aquí exige rol `admin` en el servidor.
 *
 * Los enlaces (invitación y cambio de contraseña) son `<id>.<firma>`, con la firma HMAC del
 * id con un secreto del servidor: no se guarda ningún token, el admin puede volver a copiar
 * el enlace y la validez (caducidad, un solo uso, anulada) se decide en la base de datos.
 */

export const INVITE_DAYS = 14;
export const RESET_DAYS = 3;
const DAY = 86_400_000;

export interface AdminDeps {
  /** Secreto para firmar los enlaces (derivado del de JWT). */
  linkSecret: string;
  /** URL base de la web para los enlaces. */
  baseUrl: string;
  mail?: EmailService;
}

type LinkKind = "invite" | "reset";

const sign = (secret: string, kind: LinkKind, id: string) => createHmac("sha256", secret).update(`${kind}:${id}`).digest("base64url");
export const linkToken = (secret: string, kind: LinkKind, id: string) => `${id}.${sign(secret, kind, id)}`;

/** Id del enlace si la firma es buena; si no, null. */
export function parseLinkToken(secret: string, kind: LinkKind, token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  const want = Buffer.from(sign(secret, kind, m[1]!));
  const got = Buffer.from(m[2]!);
  return want.length === got.length && timingSafeEqual(want, got) ? m[1]! : null;
}

export const invitationUrl = (d: AdminDeps, id: string) => `${d.baseUrl}/invitacion/${linkToken(d.linkSecret, "invite", id)}`;
const resetUrl = (d: AdminDeps, id: string) => `${d.baseUrl}/contrasena/${linkToken(d.linkSecret, "reset", id)}`;

export async function isAdmin(db: Db, userId: string): Promise<boolean> {
  const [u] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return u?.role === "admin";
}

export async function requireAdmin(ctx: Ctx): Promise<void> {
  if (!(await isAdmin(ctx.db, ctx.userId))) throw new HttpError(403, "Solo para administradores");
}

// --- Último acceso ---------------------------------------------------------

const TOUCH_EVERY_MS = 5 * 60_000;
const touched = new Map<string, number>();

/** Apunta el último acceso del usuario, como mucho cada 5 minutos por proceso. */
export async function touchLastSeen(db: Db, userId: string, now = Date.now()): Promise<void> {
  if (now - (touched.get(userId) ?? 0) < TOUCH_EVERY_MS) return;
  touched.set(userId, now);
  await db.update(users).set({ lastSeenAt: new Date(now) }).where(eq(users.id, userId));
}

// --- Invitaciones ----------------------------------------------------------

export type InvitationStatus = "pending" | "accepted" | "expired" | "revoked";

const statusOf = (r: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): InvitationStatus =>
  r.acceptedAt ? "accepted" : r.revokedAt ? "revoked" : r.expiresAt <= now ? "expired" : "pending";

const normEmail = (e: string) => e.trim().toLowerCase();

async function invitationRow(db: Db, id: string) {
  const [r] = await db.select().from(invitations).where(eq(invitations.id, id));
  if (!r) throw notFound("Invitación");
  return r;
}

function invitationOut(d: AdminDeps, r: typeof invitations.$inferSelect, names: Map<string, string>) {
  const status = statusOf(r);
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    message: r.message,
    status,
    createdAt: r.createdAt,
    sentAt: r.sentAt,
    expiresAt: r.expiresAt,
    acceptedAt: r.acceptedAt,
    revokedAt: r.revokedAt,
    invitedByName: r.invitedBy ? (names.get(r.invitedBy) ?? null) : null,
    acceptedUserName: r.acceptedUserId ? (names.get(r.acceptedUserId) ?? null) : null,
    // El enlace solo mientras sirve.
    url: status === "pending" ? invitationUrl(d, r.id) : null,
  };
}

async function userNames(db: Db): Promise<Map<string, string>> {
  const rows = await db.select({ id: users.id, name: users.name }).from(users);
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function listInvitations(ctx: Ctx, d: AdminDeps) {
  const rows = await ctx.db.select().from(invitations).orderBy(desc(invitations.createdAt)).limit(200);
  const names = await userNames(ctx.db);
  return rows.map((r) => invitationOut(d, r, names));
}

async function sendInvitation(ctx: Ctx, d: AdminDeps, r: typeof invitations.$inferSelect): Promise<void> {
  if (!d.mail?.available) throw new HttpError(503, "El envío de correos no está configurado en el servidor: copia el enlace y pásaselo tú");
  const [me] = await ctx.db.select({ name: users.name }).from(users).where(eq(users.id, ctx.userId));
  await d.mail.send(buildInvitationEmail({ to: r.email, inviter: me?.name ?? "Trainiq", name: r.name, message: r.message, url: invitationUrl(d, r.id), expiresAt: r.expiresAt }));
  await ctx.db.update(invitations).set({ sentAt: new Date() }).where(eq(invitations.id, r.id));
}

export async function createInvitation(ctx: Ctx, d: AdminDeps, input: { email: string; name?: string | null; message?: string | null; send: boolean }) {
  const email = normEmail(input.email);
  const [exists] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) throw conflict("Ya hay una cuenta con ese correo");
  // Una sola invitación viva por correo: la nueva sustituye a las pendientes.
  await ctx.db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(and(eq(invitations.email, email), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
  const [r] = await ctx.db
    .insert(invitations)
    .values({
      email,
      name: input.name?.trim() || null,
      message: input.message?.trim() || null,
      invitedBy: ctx.userId,
      expiresAt: new Date(Date.now() + INVITE_DAYS * DAY),
    })
    .returning();
  let sent = false;
  let sendError: string | null = null;
  if (input.send) {
    try {
      await sendInvitation(ctx, d, r!);
      sent = true;
    } catch (e) {
      sendError = e instanceof Error ? e.message : String(e);
    }
  }
  const out = invitationOut(d, await invitationRow(ctx.db, r!.id), await userNames(ctx.db));
  return { ...out, sent, sendError };
}

/** Vuelve a mandar el correo (y renueva la caducidad); vale también para una caducada. */
export async function resendInvitation(ctx: Ctx, d: AdminDeps, id: string) {
  const r = await invitationRow(ctx.db, id);
  const st = statusOf(r);
  if (st === "accepted" || st === "revoked") throw badRequest(st === "accepted" ? "Esa invitación ya se usó" : "Esa invitación está anulada");
  const [exists] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.email, r.email));
  if (exists) throw conflict("Ya hay una cuenta con ese correo");
  if (!d.mail?.available) throw new HttpError(503, "El envío de correos no está configurado en el servidor: copia el enlace y pásaselo tú");
  const [renewed] = await ctx.db.update(invitations).set({ expiresAt: new Date(Date.now() + INVITE_DAYS * DAY) }).where(eq(invitations.id, id)).returning();
  await sendInvitation(ctx, d, renewed!);
  return invitationOut(d, await invitationRow(ctx.db, id), await userNames(ctx.db));
}

export async function revokeInvitation(ctx: Ctx, d: AdminDeps, id: string) {
  const r = await invitationRow(ctx.db, id);
  if (r.acceptedAt) throw badRequest("Esa invitación ya se usó");
  if (!r.revokedAt) await ctx.db.update(invitations).set({ revokedAt: new Date() }).where(eq(invitations.id, id));
  return invitationOut(d, await invitationRow(ctx.db, id), await userNames(ctx.db));
}

const GONE = "Esta invitación ya no vale: ha caducado, la han anulado o ya se usó. Pide otra a quien te invitó.";

/** Lo que enseña la página pública de la invitación. */
export async function invitationInfo(db: Db, secret: string, token: string) {
  const id = parseLinkToken(secret, "invite", token);
  if (!id) throw new HttpError(404, "Enlace de invitación no válido");
  const [r] = await db.select().from(invitations).where(eq(invitations.id, id));
  if (!r || statusOf(r) !== "pending") throw new HttpError(410, GONE);
  const [by] = r.invitedBy ? await db.select({ name: users.name }).from(users).where(eq(users.id, r.invitedBy)) : [];
  return { email: r.email, name: r.name, invitedBy: by?.name ?? null, expiresAt: r.expiresAt };
}

/**
 * Crea la cuenta con una invitación: la marca como usada de forma atómica (un solo uso)
 * y crea el usuario con el correo de la invitación.
 */
export async function acceptInvitation(db: Db, secret: string, token: string, input: { name: string; password: string }) {
  const id = parseLinkToken(secret, "invite", token);
  if (!id) throw new HttpError(404, "Enlace de invitación no válido");
  const now = new Date();
  const [claimed] = await db
    .update(invitations)
    .set({ acceptedAt: now })
    .where(and(eq(invitations.id, id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, now)))
    .returning();
  if (!claimed) throw new HttpError(410, GONE);
  try {
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, claimed.email));
    if (exists) throw conflict("Ya hay una cuenta con ese correo: inicia sesión");
    const passwordHash = await bcrypt.hash(input.password, 12);
    const [u] = await db.insert(users).values({ email: claimed.email, passwordHash, name: input.name.trim() }).returning();
    await db.update(invitations).set({ acceptedUserId: u!.id }).where(eq(invitations.id, id));
    return publicUser(u!);
  } catch (e) {
    await db.update(invitations).set({ acceptedAt: null }).where(eq(invitations.id, id));
    throw e;
  }
}

// --- Usuarios --------------------------------------------------------------

export async function listUsers(ctx: Ctx) {
  const rows = await ctx.db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      createdAt: users.createdAt,
      lastSeenAt: users.lastSeenAt,
      avatar: userAvatars.dataUrl,
      activities: sql<number>`(select count(*) from ${activities} where ${activities.userId} = ${users.id})`.mapWith(Number),
      garmin: sql<boolean>`exists (select 1 from ${garminConnections} where ${garminConnections.userId} = ${users.id})`,
      strava: sql<boolean>`exists (select 1 from ${stravaConnections} where ${stravaConnections.userId} = ${users.id})`,
      trainerplan: sql<boolean>`exists (select 1 from ${trainerplanConnections} where ${trainerplanConnections.userId} = ${users.id})`,
    })
    .from(users)
    .leftJoin(userAvatars, eq(userAvatars.userId, users.id))
    .orderBy(users.createdAt);
  return rows.map(({ garmin, strava, trainerplan, ...r }) => ({
    ...r,
    isYou: r.id === ctx.userId,
    connections: [garmin && "garmin", trainerplan && "trainerplan", strava && "strava"].filter((x): x is string => !!x),
  }));
}

async function otherUser(ctx: Ctx, id: string, what: string) {
  if (id === ctx.userId) throw badRequest(`No puedes ${what} tu propia cuenta desde aquí`);
  const [u] = await ctx.db.select().from(users).where(eq(users.id, id));
  if (!u) throw notFound("Usuario");
  return u;
}

export async function setRole(ctx: Ctx, id: string, role: "athlete" | "admin") {
  await otherUser(ctx, id, "cambiar el rol de");
  await ctx.db.update(users).set({ role }).where(eq(users.id, id));
  return (await listUsers(ctx)).find((u) => u.id === id)!;
}

export async function deleteUser(ctx: Ctx, id: string, confirmEmail: string) {
  const u = await otherUser(ctx, id, "borrar");
  if (normEmail(confirmEmail) !== u.email) throw badRequest("El correo no coincide: escribe el de la cuenta para confirmar");
  // Todo lo del usuario cuelga de users con borrado en cascada.
  await ctx.db.delete(users).where(eq(users.id, id));
}

// --- Cambio de contraseña --------------------------------------------------

export async function createPasswordReset(ctx: Ctx, d: AdminDeps, userId: string, send: boolean) {
  const [u] = await ctx.db.select().from(users).where(eq(users.id, userId));
  if (!u) throw notFound("Usuario");
  // Solo vale el último enlace.
  await ctx.db.update(passwordResets).set({ usedAt: new Date() }).where(and(eq(passwordResets.userId, userId), isNull(passwordResets.usedAt)));
  const [r] = await ctx.db
    .insert(passwordResets)
    .values({ userId, createdBy: ctx.userId, expiresAt: new Date(Date.now() + RESET_DAYS * DAY) })
    .returning();
  const url = resetUrl(d, r!.id);
  let sent = false;
  if (send) {
    if (!d.mail?.available) throw new HttpError(503, "El envío de correos no está configurado en el servidor: copia el enlace y pásaselo tú");
    await d.mail.send(buildPasswordResetEmail({ to: u.email, name: u.name, url, expiresAt: r!.expiresAt }));
    sent = true;
  }
  return { url, expiresAt: r!.expiresAt, sent, email: u.email };
}

const RESET_GONE = "Este enlace ya no vale: ha caducado o ya se usó. Pide otro al administrador.";

async function liveReset(db: Db, secret: string, token: string) {
  const id = parseLinkToken(secret, "reset", token);
  if (!id) throw new HttpError(404, "Enlace no válido");
  const [r] = await db
    .select({ id: passwordResets.id, userId: passwordResets.userId, email: users.email, name: users.name })
    .from(passwordResets)
    .innerJoin(users, eq(users.id, passwordResets.userId))
    .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date())));
  if (!r) throw new HttpError(410, RESET_GONE);
  return r;
}

export async function passwordResetInfo(db: Db, secret: string, token: string) {
  const r = await liveReset(db, secret, token);
  return { email: r.email, name: r.name };
}

export async function usePasswordReset(db: Db, secret: string, token: string, password: string) {
  const r = await liveReset(db, secret, token);
  const [claimed] = await db
    .update(passwordResets)
    .set({ usedAt: new Date() })
    .where(and(eq(passwordResets.id, r.id), isNull(passwordResets.usedAt)))
    .returning({ id: passwordResets.id });
  if (!claimed) throw new HttpError(410, RESET_GONE);
  const [u] = await db.update(users).set({ passwordHash: await bcrypt.hash(password, 12) }).where(eq(users.id, r.userId)).returning();
  return publicUser(u!);
}

// --- Sistema ---------------------------------------------------------------

export async function summary(ctx: Ctx, d: AdminDeps & { allowSignup: boolean }) {
  const now = new Date();
  const [c] = await ctx.db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(users);
  const [p] = await ctx.db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(invitations)
    .where(and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, now)));
  const [e] = await ctx.db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(invitations)
    .where(and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt), lte(invitations.expiresAt, now)));
  return {
    signup: d.allowSignup ? ("open" as const) : ("invite" as const),
    mail: d.mail?.available ?? false,
    users: c?.n ?? 0,
    pendingInvitations: p?.n ?? 0,
    expiredInvitations: e?.n ?? 0,
  };
}

