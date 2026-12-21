import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, gt, gte, ilike, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import {
  activities,
  adminEvents,
  apiTokens,
  backupRuns,
  garminConnections,
  invitations,
  oauthClients,
  passwordResets,
  pushDevices,
  stravaConnections,
  syncRuns,
  trainerplanConnections,
  userAvatars,
  users,
} from "../db/schema.js";
import { HttpError, badRequest, conflict, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { buildInvitationEmail, buildPasswordResetEmail, buildReconnectEmail, type EmailService, type MailMessage } from "./email.js";
import type { GarminService } from "./garmin.js";
import { listJobs } from "./jobs.js";
import type { PushService } from "./push.js";
import type { TrainerPlanService } from "./trainerplan.js";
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
  garmin?: GarminService;
  trainerplan?: TrainerPlanService;
  push?: PushService;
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

// --- Registro de acciones de admin ------------------------------------------

export type AdminAction =
  | "invitation.create"
  | "invitation.resend"
  | "invitation.revoke"
  | "user.role"
  | "user.password_reset"
  | "user.delete"
  | "sync.retry"
  | "sync.notify"
  | "test.email"
  | "test.push";

/** Apunta una acción del admin (no rompe la acción si falla). */
export async function logEvent(ctx: Ctx, action: AdminAction, target: string | null, detail: string | null = null): Promise<void> {
  try {
    const [me] = await ctx.db.select({ name: users.name }).from(users).where(eq(users.id, ctx.userId));
    await ctx.db.insert(adminEvents).values({ actorId: ctx.userId, actorName: me?.name ?? "?", action, target, detail });
  } catch {
    // Solo informativo.
  }
}

export async function listEvents(ctx: Ctx, limit = 200) {
  return ctx.db
    .select({ id: adminEvents.id, at: adminEvents.at, actorName: adminEvents.actorName, action: adminEvents.action, target: adminEvents.target, detail: adminEvents.detail })
    .from(adminEvents)
    .orderBy(desc(adminEvents.at))
    .limit(limit);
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
  await logEvent(ctx, "invitation.create", email, input.send ? "por correo" : "solo enlace");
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
  await logEvent(ctx, "invitation.resend", r.email);
  return invitationOut(d, await invitationRow(ctx.db, id), await userNames(ctx.db));
}

export async function revokeInvitation(ctx: Ctx, d: AdminDeps, id: string) {
  const r = await invitationRow(ctx.db, id);
  if (r.acceptedAt) throw badRequest("Esa invitación ya se usó");
  if (!r.revokedAt) {
    await ctx.db.update(invitations).set({ revokedAt: new Date() }).where(eq(invitations.id, id));
    await logEvent(ctx, "invitation.revoke", r.email);
  }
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
  const u = await otherUser(ctx, id, "cambiar el rol de");
  await ctx.db.update(users).set({ role }).where(eq(users.id, id));
  if (u.role !== role) await logEvent(ctx, "user.role", u.name, role === "admin" ? "ahora es admin" : "ya no es admin");
  return (await listUsers(ctx)).find((u) => u.id === id)!;
}

export async function deleteUser(ctx: Ctx, id: string, confirmEmail: string) {
  const u = await otherUser(ctx, id, "borrar");
  if (normEmail(confirmEmail) !== u.email) throw badRequest("El correo no coincide: escribe el de la cuenta para confirmar");
  // Todo lo del usuario cuelga de users con borrado en cascada.
  await ctx.db.delete(users).where(eq(users.id, id));
  await logEvent(ctx, "user.delete", `${u.name} (${u.email})`);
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
  await logEvent(ctx, "user.password_reset", u.name, sent ? "enviado por correo" : "solo enlace");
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
    connectionProblems: (await connections(ctx)).filter((c) => c.problem).length,
  };
}


// --- Conexiones ------------------------------------------------------------

/** Más de esto sin sincronizar (estando conectado) cuenta como atrasada. */
export const STALE_MS = 24 * 3_600_000;

export type ConnectionService = "garmin" | "trainerplan" | "strava" | "mapride";
export type ConnectionState = "ok" | "stale" | "reauth" | "error";

export interface ConnectionRow {
  userId: string;
  userName: string;
  service: ConnectionService;
  state: ConnectionState;
  /** Hay que mirarla (error, sesión caducada o atrasada). */
  problem: boolean;
  account: string | null;
  connectedAt: Date | null;
  lastSyncAt: Date | null;
  lastError: string | null;
  /** «412 importadas», «envía entrenos al reloj»… */
  detail: string | null;
  /** Se puede reintentar desde Admin (Garmin y TrainerPlan). */
  retry: boolean;
}

const stateOf = (o: { lastSyncAt: Date | null; lastError: string | null; reauth?: boolean }, now: number): ConnectionState =>
  o.reauth ? "reauth" : o.lastError ? "error" : !o.lastSyncAt || now - o.lastSyncAt.getTime() > STALE_MS ? "stale" : "ok";

/** Estado de Garmin, TrainerPlan, Strava y MapRide de todos los usuarios; los problemas primero. */
export async function connections(ctx: Ctx): Promise<ConnectionRow[]> {
  const now = Date.now();
  const names = await userNames(ctx.db);
  const name = (id: string) => names.get(id) ?? "?";
  const rows: ConnectionRow[] = [];
  for (const g of await ctx.db.select().from(garminConnections)) {
    const state = stateOf({ lastSyncAt: g.lastSyncAt, lastError: g.lastError, reauth: g.status === "reauth" }, now);
    const extra = [`${g.importedCount} importadas`, g.pushWorkouts ? "envía entrenos al reloj" : null, g.pushActivities ? "sube la fuerza hecha" : null, g.activitiesError ? `subida de fuerza: ${g.activitiesError}` : null, g.workoutsError ? `entrenos al reloj: ${g.workoutsError}` : null].filter(Boolean).join(" · ");
    rows.push({ userId: g.userId, userName: name(g.userId), service: "garmin", state, problem: state !== "ok", account: g.displayName, connectedAt: g.connectedAt, lastSyncAt: g.lastSyncAt, lastError: g.lastError, detail: extra, retry: true });
  }
  for (const t of await ctx.db.select().from(trainerplanConnections)) {
    const state = stateOf({ lastSyncAt: t.lastSyncAt, lastError: t.lastError }, now);
    const reauth = state === "error" && /\b401\b|unauthori|no autorizad|clave/i.test(t.lastError ?? "");
    rows.push({ userId: t.userId, userName: name(t.userId), service: "trainerplan", state: reauth ? "reauth" : state, problem: state !== "ok", account: t.athleteName, connectedAt: t.connectedAt, lastSyncAt: t.lastSyncAt, lastError: t.lastError, detail: null, retry: true });
  }
  // Strava solo avisa de actividades nuevas: no hay «sincronización» que se atrase.
  for (const s of await ctx.db.select().from(stravaConnections)) {
    rows.push({ userId: s.userId, userName: name(s.userId), service: "strava", state: "ok", problem: false, account: s.athleteName, connectedAt: s.connectedAt, lastSyncAt: s.lastEventAt, lastError: null, detail: s.lastEventAt ? "último aviso de actividad" : "aún sin avisos", retry: false });
  }
  // MapRide: un token de OAuth de su cliente (por nombre).
  const mr = await ctx.db
    .select({ userId: apiTokens.userId, createdAt: apiTokens.createdAt, lastUsedAt: apiTokens.lastUsedAt })
    .from(apiTokens)
    .innerJoin(oauthClients, eq(oauthClients.id, apiTokens.clientId))
    .where(and(ilike(oauthClients.name, "%mapride%"), isNotNull(apiTokens.clientId)))
    .orderBy(desc(apiTokens.lastUsedAt));
  const seen = new Set<string>();
  for (const m of mr) {
    if (seen.has(m.userId)) continue;
    seen.add(m.userId);
    rows.push({ userId: m.userId, userName: name(m.userId), service: "mapride", state: "ok", problem: false, account: null, connectedAt: m.createdAt, lastSyncAt: m.lastUsedAt, lastError: null, detail: m.lastUsedAt ? "último uso" : "aún sin usar", retry: false });
  }
  const rank: Record<ConnectionState, number> = { reauth: 0, error: 1, stale: 2, ok: 3 };
  return rows.sort((a, b) => Number(b.problem) - Number(a.problem) || rank[a.state] - rank[b.state] || a.userName.localeCompare(b.userName, "es"));
}

/** Últimas sincronizaciones de una conexión. */
export async function syncHistory(ctx: Ctx, userId: string, service: "garmin" | "trainerplan") {
  return ctx.db
    .select({ id: syncRuns.id, at: syncRuns.at, ok: syncRuns.ok, summary: syncRuns.summary, error: syncRuns.error, durationMs: syncRuns.durationMs })
    .from(syncRuns)
    .where(and(eq(syncRuns.userId, userId), eq(syncRuns.service, service)))
    .orderBy(desc(syncRuns.at))
    .limit(20);
}

/** «Reintentar»: lanza la sincronización de ese usuario, como si la pidiera él. */
export async function retrySync(ctx: Ctx, d: AdminDeps, userId: string, service: "garmin" | "trainerplan") {
  const [u] = await ctx.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
  if (!u) throw notFound("Usuario");
  const target = { db: ctx.db, userId };
  let out: { ok: boolean; summary: string };
  try {
    if (service === "garmin") {
      if (!d.garmin) throw new HttpError(503, "Garmin no está configurado en el servidor");
      const r = await d.garmin.sync(target);
      out = { ok: !r.failed, summary: `${r.imported} importadas${r.failed ? `, ${r.failed} con error: ${r.errors.slice(0, 2).join("; ")}` : ""}` };
    } else {
      if (!d.trainerplan) throw new HttpError(503, "TrainerPlan no está configurado en el servidor");
      const r = await d.trainerplan.sync(target);
      out = { ok: true, summary: `${r.created} nuevos, ${r.updated} cambiados, ${r.deleted} quitados` };
    }
  } catch (e) {
    if (e instanceof HttpError && e.statusCode === 503) throw e;
    out = { ok: false, summary: e instanceof Error ? e.message : String(e) };
  }
  await logEvent(ctx, "sync.retry", u.name, `${service === "garmin" ? "Garmin" : "TrainerPlan"}: ${out.summary}`);
  return out;
}

const SERVICE_LABELS = { garmin: "Garmin", trainerplan: "TrainerPlan" } as const;

/** Avisa al usuario por correo de que tiene que volver a conectar el servicio. */
export async function notifyReconnect(ctx: Ctx, d: AdminDeps, userId: string, service: "garmin" | "trainerplan") {
  const [u] = await ctx.db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
  if (!u) throw notFound("Usuario");
  if (!d.mail?.available) throw new HttpError(503, "El envío de correos no está configurado en el servidor");
  await d.mail.send(buildReconnectEmail({ to: u.email, name: u.name, service: SERVICE_LABELS[service], url: `${d.baseUrl}/ajustes` }));
  await logEvent(ctx, "sync.notify", u.name, `volver a conectar ${SERVICE_LABELS[service]}`);
  return { sent: true, to: u.email };
}

// --- Sistema: tareas, copias, actividad y pruebas ----------------------------

/** Más de esto sin una copia buena: aviso (la copia es diaria, a las 03:17). */
export const BACKUP_MAX_AGE_MS = 26 * 3_600_000;

export async function system(ctx: Ctx, d: AdminDeps) {
  const now = Date.now();
  const backups = await ctx.db.select().from(backupRuns).orderBy(desc(backupRuns.at)).limit(14);
  const lastOk = backups.find((b) => b.ok) ?? null;
  const since = (days: number) => new Date(now - days * 86_400_000);
  const active = async (days: number) =>
    (await ctx.db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(users).where(gte(users.lastSeenAt, since(days))))[0]?.n ?? 0;
  const weeks = await ctx.db
    .select({
      week: sql<string>`to_char(date_trunc('week', ${activities.startTime}), 'YYYY-MM-DD')`,
      n: sql<number>`count(*)`.mapWith(Number),
    })
    .from(activities)
    .where(gte(activities.startTime, since(7 * 8)))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  const [devices] = await ctx.db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(pushDevices).where(eq(pushDevices.userId, ctx.userId));
  const [me] = await ctx.db.select({ email: users.email }).from(users).where(eq(users.id, ctx.userId));
  return {
    jobs: listJobs(),
    backups: {
      last: backups[0] ?? null,
      lastOk,
      late: !lastOk || now - lastOk.at.getTime() > BACKUP_MAX_AGE_MS,
      recent: backups,
    },
    activity: { active7: await active(7), active30: await active(30), weeks },
    tests: { mail: d.mail?.available ?? false, push: !!d.push, pushDevices: devices?.n ?? 0, email: me?.email ?? null },
  };
}

export async function testEmail(ctx: Ctx, d: AdminDeps, to?: string | null) {
  if (!d.mail?.available) throw new HttpError(503, "El envío de correos no está configurado en el servidor");
  const [me] = await ctx.db.select({ email: users.email }).from(users).where(eq(users.id, ctx.userId));
  const dest = to?.trim() || me!.email;
  const at = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Madrid" }).format(new Date());
  const msg: MailMessage = {
    to: dest,
    subject: "Correo de prueba de Trainiq",
    text: `Si lees esto, el envío de correos de Trainiq funciona (${at}).`,
    html: `<p style="font-family:-apple-system,Segoe UI,Roboto,sans-serif">Si lees esto, el envío de correos de Trainiq funciona (${at}).</p>`,
  };
  try {
    await d.mail.send(msg);
  } catch (e) {
    await logEvent(ctx, "test.email", dest, `falló: ${e instanceof Error ? e.message : String(e)}`);
    throw new HttpError(502, `No se pudo enviar: ${e instanceof Error ? e.message : String(e)}`);
  }
  await logEvent(ctx, "test.email", dest, "enviado");
  return { sent: true, to: dest };
}

export async function testPush(ctx: Ctx, d: AdminDeps) {
  if (!d.push) throw new HttpError(503, "Los avisos push están desactivados en el servidor");
  const sent = await d.push.sendToUser(ctx.db, ctx.userId, { title: "Prueba de Trainiq", body: "Si ves esto, los avisos push funcionan." });
  await logEvent(ctx, "test.push", null, sent ? `${sent} dispositivo${sent === 1 ? "" : "s"}` : "ningún dispositivo");
  return { sent };
}
