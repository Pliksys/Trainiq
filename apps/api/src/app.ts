import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import {
  AutoThresholds,
  aiLineOf,
  CerebroCreateInput,
  CerebroFileInput,
  PlanApply,
  PlanRequest,
  PlanRevise,
  EventInput,
  EventPatch,
  ManualActivityInput,
  NoteInput,
  NotePatch,
  ProfilePatch,
  Sport,
  TrainerPlanRules,
  WeighInInput,
  WeighInPatch,
  WorkoutInput,
  WorkoutPatch,
  TemplateInput,
  TemplatePatch,
  TemplateFromWorkout,
  TemplateSchedule,
  TemplateFolderInput,
  TemplateFolderRename,
  TemplateFolderDelete,
  ActivityPatch,
  ActivityGearInput,
  GearBackfill,
  GearInput,
  GearPatch,
  AvatarInput,
  EmailDailyInput,
  addDays,
  GarminExercise,
  searchGarminExercises,
  AlertSettingsPatch,
  FuelingSettings,
  FuelProducts,
  CopyMeals,
  EntryPatch,
  Meal,
  AdjustDayInput,
  LogMenuInput,
  MenuInput,
  MenuItemPatch,
  NutritionGoal,
  NutritionTargets,
  type EntriesInput,
  type FoodInput,
  type FoodPatch,
  type RecipeInput,
  type RecipePatch,
} from "@trainiq/core";
import type { Db } from "./db/client.js";
import { HttpError, badRequest } from "./errors.js";
import { createMcpServer } from "./mcp/server.js";
import * as activitiesSvc from "./services/activities.js";
import * as admin from "./services/admin.js";
import * as auth from "./services/auth.js";
import type { Ctx } from "./services/context.js";
import * as dash from "./services/dashboard.js";
import { homeDetail } from "./services/home.js";
import * as reliefSvc from "./services/relief.js";
import * as eventsSvc from "./services/events.js";
import { CalendarFeed, buildIcs, feedEvents } from "./services/calendarFeed.js";
import * as exercisesSvc from "./services/exercises.js";
import * as gearSvc from "./services/gear.js";
import * as alertsSvc from "./services/alerts.js";
import * as fuelingSvc from "./services/fueling.js";
import * as weatherSvc from "./services/weather.js";
import * as notesSvc from "./services/notes.js";
import * as oauth from "./services/oauth.js";
import * as performanceSvc from "./services/performance.js";
import { search } from "./services/search.js";
import * as strengthSvc from "./services/strength.js";
import type { StravaEvent, StravaService } from "./services/strava.js";
import type { CerebroService } from "./services/cerebro.js";
import type { PushService } from "./services/push.js";
import { EmailService } from "./services/email.js";
import { AI_KINDS, AiService, type AiKind } from "./services/ai.js";
import { formReport, weekReport } from "./services/insights.js";
import { metricsDay } from "./services/metrics.js";
import * as weightSvc from "./services/weight.js";
import * as foodsSvc from "./services/foods.js";
import { LabelInput, readLabel } from "./services/foodLabel.js";
import * as nutritionSvc from "./services/nutrition.js";
import * as nutritionMenuSvc from "./services/nutritionMenu.js";
import * as nutritionPlanSvc from "./services/nutritionPlan.js";
import * as aiPlansSvc from "./services/aiPlans.js";
import { creationState, startCreate } from "./services/cerebroCreate.js";
import { zip } from "./zip.js";
import type { TrainerPlanService } from "./services/trainerplan.js";
import type { GarminService } from "./services/garmin.js";
import { avatarIcon } from "./services/avatarIcon.js";
import { getAvatar, getUser, me as meSvc, publicUser, setAvatar, updateProfile } from "./services/profile.js";
import * as workoutsSvc from "./services/workouts.js";
import * as templatesSvc from "./services/templates.js";
import { zoneTimeReport } from "./services/zoneTime.js";
import * as mapRideSvc from "./services/mapride.js";

export interface AppOptions {
  db: Db;
  jwtSecret: string;
  /** Permitir registrarse a cualquiera (si no, solo el primer usuario). */
  allowSignup?: boolean;
  /** Carpeta con la web compilada (se sirve en /). */
  webDir?: string;
  corsOrigins?: string[];
  logger?: boolean;
  /** Sincronización con Garmin (si hay puente configurado). */
  garmin?: GarminService;
  /** Avisos push al móvil (aviso diario con lo que toca). */
  push?: PushService;
  /** Correo diario con el entreno del día (sin él, el ajuste sale como no disponible). */
  mail?: EmailService;
  /** Análisis con IA (Atleta IA): sin él, sale como no disponible. */
  ai?: AiService;
  /** Importación de los entrenos de TrainerPlan (app de la entrenadora). */
  trainerplan?: TrainerPlanService;
  /** Lectura del «cerebro» (repo de GitHub) de cada usuario. */
  cerebro?: CerebroService;
  /** Strava como aviso de actividades nuevas (si hay aplicación de Strava configurada). */
  strava?: StravaService;
  /** Productos por código de barras (Open Food Facts); los tests ponen el suyo. */
  foods?: foodsSvc.FoodLookup;
  /**
   * URL pública (https://trainiq.pliksys.com): emisor de OAuth y URL del recurso MCP.
   * Si falta, se deduce de la petición (cabeceras X-Forwarded-* del proxy).
   */
  publicUrl?: string;
}

declare module "fastify" {
  interface FastifyRequest {
    ctx: Ctx;
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Range = z.object({ from: isoDate, to: isoDate }).refine((r) => r.from <= r.to && r.to <= addDays(r.from, 400), {
  message: "Rango inválido (máximo 400 días)",
});
const IdParam = z.object({ id: z.string().uuid() });
const Credentials = z.object({ email: z.string().email(), password: z.string().min(8).max(200) });

export async function buildApp(opts: AppOptions) {
  // Detrás de Traefik: la IP y el esquema reales vienen en X-Forwarded-*.
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 5 * 1024 * 1024, trustProxy: true });
  const { db } = opts;
  const baseUrl = (req: FastifyRequest) => (opts.publicUrl ?? `${req.protocol}://${req.host}`).replace(/\/$/, "");
  // Firma de los enlaces de invitación y de cambio de contraseña (ver services/admin.ts).
  const linkSecret = createHmac("sha256", opts.jwtSecret).update("trainiq-links").digest("hex");
  const adminDeps = (req: FastifyRequest): admin.AdminDeps => ({
    linkSecret,
    baseUrl: baseUrl(req),
    mail: opts.mail,
    garmin: opts.garmin,
    trainerplan: opts.trainerplan,
    push: opts.push,
  });
  const resourceMetadataUrl = (req: FastifyRequest) => `${baseUrl(req)}/.well-known/oauth-protected-resource`;

  await app.register(cors, { origin: opts.corsOrigins?.length ? opts.corsOrigins : false });
  await app.register(jwt, { secret: opts.jwtSecret, sign: { expiresIn: "30d" } });
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 20 } });
  // Límite de peticiones solo en las rutas sensibles (login, OAuth). Desde internet la IP
  // real llega en CF-Connecting-IP (Cloudflare); en la LAN, la del proxy.
  await app.register(rateLimit, {
    global: false,
    keyGenerator: (req) => String(req.headers["cf-connecting-ip"] ?? req.ip),
    errorResponseBuilder: (_req, ctx) => ({ statusCode: 429, error: `Demasiados intentos; prueba en ${Math.ceil(ctx.ttl / 1000)} s` }),
  });
  // /oauth/token llega como formulario (RFC 6749).
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof oauth.OAuthError) {
      return reply.status(err.status).header("cache-control", "no-store").send({ error: err.code, error_description: err.message });
    }
    if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.message });
    if (err instanceof z.ZodError) {
      return reply.status(400).send({ error: "Datos no válidos", issues: err.issues });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
    req.log.error(err);
    return reply.status(500).send({ error: "Error interno" });
  });

  /** Autentica con JWT (web/móvil) o token personal `tiq_...` (MCP, scripts). */
  async function authenticate(req: FastifyRequest, reply: FastifyReply) {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    // En el MCP, el 401 dice dónde está la metadata de OAuth (RFC 9728): así un conector
    // de claude.ai descubre cómo pedir acceso.
    const challenge = () => {
      if (req.url.startsWith("/mcp")) reply.header("WWW-Authenticate", `Bearer resource_metadata="${resourceMetadataUrl(req)}"`);
    };
    if (token.startsWith("tiq_")) {
      const userId = await auth.verifyApiToken(db, token);
      if (!userId) {
        challenge();
        throw new HttpError(401, "Token no válido o caducado");
      }
      req.ctx = { db, userId };
      await admin.touchLastSeen(db, userId);
      return;
    }
    try {
      const payload = await req.jwtVerify<{ sub: string }>();
      req.ctx = { db, userId: payload.sub };
    } catch {
      challenge();
      throw new HttpError(401, "No autenticado");
    }
    await admin.touchLastSeen(db, req.ctx.userId);
  }

  app.get("/healthz", async () => ({ ok: true }));

  const strict = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  // --- Autenticación -----------------------------------------------------
  app.get("/api/auth/status", async () => ({
    signupOpen: opts.allowSignup || (await auth.userCount(db)) === 0,
  }));

  app.post("/api/auth/register", strict, async (req) => {
    // Con invitación: el correo es el de la invitación (el del formulario no cuenta).
    const invite = z.object({ invite: z.string().min(1).max(200) }).safeParse(req.body);
    if (invite.success) {
      const body = z.object({ name: z.string().trim().min(1).max(200), password: Credentials.shape.password }).parse(req.body);
      const user = await admin.acceptInvitation(db, linkSecret, invite.data.invite, body);
      await admin.touchLastSeen(db, user.id);
      await admin.touchLastSeen(db, user.id);
    return { user, token: app.jwt.sign({ sub: user.id }) };
    }
    const body = Credentials.extend({ name: z.string().min(1).max(200) }).parse(req.body);
    // El primer usuario de una instalación nueva es el admin.
    const first = (await auth.userCount(db)) === 0;
    if (!opts.allowSignup && !first) throw new HttpError(403, "Registro cerrado: solo se entra con invitación");
    const user = await auth.register(db, body, first ? "admin" : "athlete");
    await admin.touchLastSeen(db, user.id);
    return { user, token: app.jwt.sign({ sub: user.id }) };
  });

  // Páginas públicas de los enlaces: invitación y cambio de contraseña.
  const LinkParam = z.object({ token: z.string().min(1).max(200) });
  app.get("/api/auth/invitations/:token", strict, async (req) => admin.invitationInfo(db, linkSecret, LinkParam.parse(req.params).token));
  app.get("/api/auth/password-resets/:token", strict, async (req) => admin.passwordResetInfo(db, linkSecret, LinkParam.parse(req.params).token));
  app.post("/api/auth/password-resets/:token", strict, async (req) => {
    const { password } = z.object({ password: Credentials.shape.password }).parse(req.body);
    const user = await admin.usePasswordReset(db, linkSecret, LinkParam.parse(req.params).token, password);
    await admin.touchLastSeen(db, user.id);
    return { user, token: app.jwt.sign({ sub: user.id }) };
  });

  app.post("/api/auth/login", strict, async (req) => {
    const { email, password } = Credentials.parse(req.body);
    const user = await auth.login(db, email, password);
    await admin.touchLastSeen(db, user.id);
    return { user, token: app.jwt.sign({ sub: user.id }) };
  });

  // --- OAuth 2.1 (conectores de claude.ai y otros clientes MCP) ----------
  const protectedResource = async (req: FastifyRequest) => ({
    resource: `${baseUrl(req)}/mcp`,
    authorization_servers: [baseUrl(req)],
    bearer_methods_supported: ["header"],
    scopes_supported: ["trainiq"],
    resource_name: "Trainiq",
  });
  app.get("/.well-known/oauth-protected-resource", protectedResource);
  app.get("/.well-known/oauth-protected-resource/mcp", protectedResource);
  app.get("/.well-known/oauth-authorization-server", async (req) => {
    const base = baseUrl(req);
    return {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["trainiq"],
    };
  });
  app.post("/oauth/register", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) =>
    reply.status(201).header("cache-control", "no-store").send(await oauth.registerClient(db, req.body)),
  );
  app.post("/oauth/token", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) =>
    reply.header("cache-control", "no-store").send(await oauth.token(db, (req.body ?? {}) as Record<string, string>)),
  );
  // /oauth/authorize lo pinta la web (pantalla de consentimiento); esto da sus datos.
  app.get("/api/oauth/client", async (req) => {
    const q = z.object({ client_id: z.string(), redirect_uri: z.string() }).parse(req.query);
    return oauth.clientInfo(db, q.client_id, q.redirect_uri);
  });

  // Calendario suscribible (.ics): público, protegido por el token del enlace.
  const calendarFeed = new CalendarFeed(opts.jwtSecret);
  app.get("/api/calendar/:userId/:file", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { userId, file } = z.object({ userId: z.string().uuid(), file: z.string().regex(/^[\w-]{32}\.ics$/) }).parse(req.params);
    const uid = await calendarFeed.verify(db, userId, file.slice(0, -4));
    if (!uid) throw new HttpError(404, "Calendario no encontrado");
    const ics = buildIcs(await feedEvents({ db, userId: uid }, baseUrl(req)));
    return reply.header("content-type", "text/calendar; charset=utf-8").header("cache-control", "private, max-age=300").send(ics);
  });

  // --- API autenticada --------------------------------------------------
  // Strava (públicas): validación de la suscripción, eventos del webhook y vuelta del OAuth.
  if (opts.strava) {
    const strava = opts.strava;
    app.get("/api/strava/webhook", async (req, reply) => {
      const ok = strava.verifyChallenge(req.query as Record<string, unknown>);
      return ok ? ok : reply.status(403).send({ error: "verify_token no válido" });
    });
    // Strava espera la respuesta en menos de 2 s: se contesta ya y se procesa después.
    app.post("/api/strava/webhook", async (req) => {
      const e = req.body as StravaEvent;
      if (e && typeof e.owner_id === "number") {
        strava.handleEvent(db, e).catch((err: unknown) => req.log.error({ err }, "Evento de Strava"));
      }
      return { ok: true };
    });
    app.get("/api/strava/callback", async (req, reply) => {
      const q = z.object({ code: z.string().optional(), state: z.string().default(""), scope: z.string().default(""), error: z.string().optional() }).parse(req.query);
      const st = strava.verifyState(q.state);
      const back = (result: string, msg?: string) => {
        const params = new URLSearchParams({ strava: result, ...(msg ? { msg } : {}) });
        return reply.redirect(st?.app ? `trainiq://ajustes?${params}` : `${baseUrl(req)}/ajustes?s=garmin&${params}`);
      };
      if (!st) return back("error", "El enlace ha caducado: vuelve a pulsar «Conectar Strava».");
      if (q.error || !q.code) return back("error", "No se ha dado permiso en Strava.");
      try {
        await strava.connect(db, st.userId, q.code, q.scope);
        return back("ok");
      } catch (err) {
        return back("error", err instanceof Error ? err.message : "No se pudo conectar Strava");
      }
    });
  }

  await app.register(async (api) => {
    api.addHook("onRequest", authenticate);

    const noMail = new EmailService({ from: "" });
    const emailSvc = () => opts.mail ?? noMail;
    api.get("/api/me", async (req) => meSvc(req.ctx));
    api.patch("/api/me", async (req) => {
      await updateProfile(req.ctx, ProfilePatch.parse(req.body));
      return meSvc(req.ctx);
    });
    // Icono redondo para la pestaña del perfil en la app de iOS.
    api.get("/api/me/avatar/icon", async (req) => {
      const a = await getAvatar(req.ctx);
      return { icon: a ? avatarIcon(a) : null };
    });
    api.put("/api/me/avatar", async (req) => ({ avatar: await setAvatar(req.ctx, AvatarInput.parse(req.body).dataUrl) }));
    api.delete("/api/me/avatar", async (req, reply) => {
      await setAvatar(req.ctx, null);
      return reply.status(204).send();
    });
    // Correo diario con el entreno del día.
    api.get("/api/email-daily", async (req) => emailSvc().status(req.ctx));
    api.put("/api/email-daily", async (req) => emailSvc().update(req.ctx, EmailDailyInput.parse(req.body)));
    api.post("/api/email-daily/test", async (req) => emailSvc().sendTest(req.ctx));
    // Enlace del calendario suscribible (.ics).
    api.get("/api/calendar-feed", async (req) => calendarFeed.status(req.ctx, baseUrl(req)));
    api.post("/api/calendar-feed", async (req) => calendarFeed.rotate(req.ctx, baseUrl(req)));
    api.delete("/api/calendar-feed", async (req) => calendarFeed.disable(req.ctx));
    api.post("/api/me/recompute-tss", async (req) => ({ updated: await activitiesSvc.recomputeAllTss(req.ctx) }));

    // --- Admin (solo rol admin) ---------------------------------------------
    const onlyAdmin = { preHandler: async (req: FastifyRequest) => admin.requireAdmin(req.ctx) };
    const InvitationInput = z.object({
      email: z.string().trim().email().max(200),
      name: z.string().trim().max(100).nullish(),
      message: z.string().trim().max(1000).nullish(),
      send: z.boolean().default(true),
    });
    api.get("/api/admin/summary", onlyAdmin, async (req) => admin.summary(req.ctx, { ...adminDeps(req), allowSignup: !!opts.allowSignup }));
    api.get("/api/admin/invitations", onlyAdmin, async (req) => admin.listInvitations(req.ctx, adminDeps(req)));
    api.post("/api/admin/invitations", onlyAdmin, async (req) => admin.createInvitation(req.ctx, adminDeps(req), InvitationInput.parse(req.body)));
    api.post("/api/admin/invitations/:id/resend", onlyAdmin, async (req) => admin.resendInvitation(req.ctx, adminDeps(req), IdParam.parse(req.params).id));
    api.post("/api/admin/invitations/:id/revoke", onlyAdmin, async (req) => admin.revokeInvitation(req.ctx, adminDeps(req), IdParam.parse(req.params).id));
    api.get("/api/admin/users", onlyAdmin, async (req) => admin.listUsers(req.ctx));
    api.patch("/api/admin/users/:id", onlyAdmin, async (req) =>
      admin.setRole(req.ctx, IdParam.parse(req.params).id, z.object({ role: z.enum(["athlete", "admin"]) }).parse(req.body).role),
    );
    api.post("/api/admin/users/:id/password-reset", onlyAdmin, async (req) =>
      admin.createPasswordReset(req.ctx, adminDeps(req), IdParam.parse(req.params).id, z.object({ send: z.boolean().default(false) }).parse(req.body ?? {}).send),
    );
    const SyncService = z.object({ service: z.enum(["garmin", "trainerplan"]) });
    api.get("/api/admin/connections", onlyAdmin, async (req) => admin.connections(req.ctx));
    api.get("/api/admin/users/:id/sync-runs", onlyAdmin, async (req) =>
      admin.syncHistory(req.ctx, IdParam.parse(req.params).id, SyncService.parse(req.query).service),
    );
    api.post("/api/admin/users/:id/sync", onlyAdmin, async (req) =>
      admin.retrySync(req.ctx, adminDeps(req), IdParam.parse(req.params).id, SyncService.parse(req.body).service),
    );
    api.post("/api/admin/users/:id/notify-reconnect", onlyAdmin, async (req) =>
      admin.notifyReconnect(req.ctx, adminDeps(req), IdParam.parse(req.params).id, SyncService.parse(req.body).service),
    );
    api.get("/api/admin/movekit-preview", onlyAdmin, async (req) => ({ enabled: await exercisesSvc.movekitPreviewOn(req.ctx) }));
    api.put("/api/admin/movekit-preview", onlyAdmin, async (req) =>
      exercisesSvc.setMovekitPreview(req.ctx, z.object({ enabled: z.boolean() }).parse(req.body).enabled),
    );
    api.get("/api/admin/system", onlyAdmin, async (req) => admin.system(req.ctx, adminDeps(req)));
    api.post("/api/admin/test-email", onlyAdmin, async (req) =>
      admin.testEmail(req.ctx, adminDeps(req), z.object({ to: z.string().trim().email().max(200).nullish() }).parse(req.body ?? {}).to),
    );
    api.post("/api/admin/test-push", onlyAdmin, async (req) => admin.testPush(req.ctx, adminDeps(req)));
    api.get("/api/admin/events", onlyAdmin, async (req) => admin.listEvents(req.ctx));
    api.post("/api/admin/users/:id/delete", onlyAdmin, async (req, reply) => {
      await admin.deleteUser(req.ctx, IdParam.parse(req.params).id, z.object({ confirmEmail: z.string().max(200) }).parse(req.body).confirmEmail);
      return reply.status(204).send();
    });

    api.get("/api/tokens", async (req) => auth.listApiTokens(req.ctx));
    api.post("/api/oauth/authorize", async (req) => oauth.authorize(req.ctx, req.body));
    api.get("/api/oauth/connections", async (req) => oauth.listConnections(req.ctx));
    api.delete("/api/oauth/connections/:clientId", async (req, reply) => {
      await oauth.revokeConnection(req.ctx, z.object({ clientId: z.string().min(1) }).parse(req.params).clientId);
      return reply.status(204).send();
    });
    api.post("/api/tokens", async (req) => {
      const { name } = z.object({ name: z.string().min(1).max(100) }).parse(req.body);
      return auth.createApiToken(req.ctx, name);
    });
    api.delete("/api/tokens/:id", async (req, reply) => {
      await auth.deleteApiToken(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

    // Portada y análisis
    api.get("/api/dashboard", async (req) => dash.dashboard(req.ctx));
    // Inicio: recorrido y perfil de lo de hoy, la noche, el Body Battery y la constancia.
    api.get("/api/home", async (req) => homeDetail(req.ctx));
    api.get("/api/form", async (req) => formReport(req.ctx));
    api.get("/api/week", async (req) => {
      const { from } = z.object({ from: isoDate.optional() }).parse(req.query);
      return weekReport(req.ctx, from);
    });

    // IA (Atleta IA): estado y consumo, interruptor, análisis guardado y generar/rehacer.
    const aiSvc = opts.ai ?? new AiService({});
    // Referencia: día (forma, consejo), lunes (semana) o id (actividad). La forma es siempre la de hoy.
    const AiQuery = z
      .object({ kind: z.enum(AI_KINDS as [AiKind, ...AiKind[]]), ref: z.string().min(1).max(64).optional() })
      .refine((q) => (q.kind === "activity" ? !!q.ref && z.uuid().safeParse(q.ref).success : q.kind === "form" ? !q.ref : !q.ref || isoDate.safeParse(q.ref).success), {
        message: "Referencia no válida",
      });
    api.get("/api/ai", async (req) => aiSvc.status(req.ctx));
    api.put("/api/ai", async (req) => {
      // Familia («opus»); las apps sin actualizar mandan un modelo, que vale como su familia.
      const model = z
        .string()
        .transform((m, c) => aiLineOf(m) ?? (c.addIssue({ code: "custom", message: "Modelo no válido" }), z.NEVER))
        .nullable()
        .optional();
      return aiSvc.setSettings(req.ctx, z.object({ enabled: z.boolean().optional(), analysisModel: model, planModel: model }).parse(req.body));
    });
    // Clave propia de la API de Anthropic (cifrada): cada atleta paga su IA.
    api.put("/api/ai/key", strict, async (req) => aiSvc.setKey(req.ctx, z.object({ key: z.string().min(10).max(300) }).parse(req.body).key));
    api.delete("/api/ai/key", async (req) => aiSvc.removeKey(req.ctx));
    api.get("/api/ai/analysis", async (req) => {
      const q = AiQuery.parse(req.query);
      return aiSvc.get(req.ctx, q.kind, q.ref ?? (await aiSvc.defaultRef(req.ctx, q.kind)));
    });
    // Coach › Planificar: propuestas de semana (se generan en segundo plano).
    const planDeps = (req: FastifyRequest) => ({ trainerplan: opts.trainerplan, cerebro: opts.cerebro, log: (m: string) => req.log.warn(m) });
    api.get("/api/ai/plans", async (req) => ({
      nextWeekStart: await aiPlansSvc.nextWeekStart(req.ctx),
      defaultWeekStart: await aiPlansSvc.defaultWeekStart(req.ctx),
      plans: await aiPlansSvc.listPlans(req.ctx),
    }));
    api.get("/api/ai/plans/prep", async (req) => {
      const { weekStart } = z.object({ weekStart: isoDate.optional() }).parse(req.query);
      return aiPlansSvc.planPrep(req.ctx, weekStart, planDeps(req));
    });
    api.post("/api/ai/plans", async (req, reply) => reply.status(202).send(await aiPlansSvc.startPlan(req.ctx, aiSvc, PlanRequest.parse(req.body ?? {}), planDeps(req))));
    api.get("/api/ai/plans/:id", async (req) => aiPlansSvc.getPlan(req.ctx, IdParam.parse(req.params).id));
    api.post("/api/ai/plans/:id/revise", async (req, reply) =>
      reply.status(202).send(await aiPlansSvc.revisePlan(req.ctx, aiSvc, IdParam.parse(req.params).id, PlanRevise.parse(req.body).message, planDeps(req))),
    );
    api.post("/api/ai/plans/:id/apply", async (req) => aiPlansSvc.applyPlan(req.ctx, IdParam.parse(req.params).id, PlanApply.parse(req.body), planDeps(req)));
    api.post("/api/ai/plans/:id/discard", async (req) => aiPlansSvc.discardPlan(req.ctx, IdParam.parse(req.params).id));
    api.post("/api/ai/analysis", async (req) => {
      const q = { ...AiQuery.parse(req.body), force: z.object({ force: z.boolean().optional() }).parse(req.body).force };
      if (q.kind === "activity" && q.ref) await activitiesSvc.getActivity(req.ctx, q.ref); // existe y es suya
      return aiSvc.generate(req.ctx, q.kind, q.ref ?? (await aiSvc.defaultRef(req.ctx, q.kind)), { force: q.force });
    });
    api.get("/api/performance", async (req) => performanceSvc.getPerformance(req.ctx));
    api.get("/api/search", async (req) => {
      const { q } = z.object({ q: z.string().trim().min(2).max(100) }).parse(req.query);
      return search(req.ctx, q);
    });
    api.patch("/api/performance/auto", async (req) => performanceSvc.setAutoThresholds(req.ctx, AutoThresholds.parse(req.body)));
    api.patch("/api/performance/manual", async (req) =>
      performanceSvc.setManualThresholds(
        req.ctx,
        z
          .object({ runCp: z.number().min(50).max(1000).optional(), bikeFtp: z.number().min(50).max(1000).optional(), runPace: z.number().min(120).max(900).optional() })
          .parse(req.body),
      ),
    );
    api.get("/api/fitness", async (req) => {
      const { from, to } = Range.parse(req.query);
      return dash.fitness(req.ctx, from, to);
    });
    api.get("/api/summary", async (req) => {
      const { from, to } = Range.parse(req.query);
      return dash.periodSummary(req.ctx, from, to);
    });
    api.get("/api/calendar", async (req) => {
      const { from, to } = Range.parse(req.query);
      return dash.calendar(req.ctx, from, to);
    });
    // Carga por semanas y carreras de la temporada (franja de arriba del calendario).
    api.get("/api/season", async (req) => dash.season(req.ctx, z.object({ date: isoDate.optional() }).parse(req.query).date));

    // Entrenos
    // MapRide (app de rodillo): entrenos de bici estructurados en su formato.
    api.get("/api/mapride/workouts", async (req) => {
      const q = z.object({ from: isoDate.optional(), to: isoDate.optional() }).parse(req.query);
      return mapRideSvc.mapRideWorkouts(req.ctx, q.from, q.to);
    });
    // MapRide: un entreno concreto (enlace «Abrir en MapRide»).
    api.get("/api/mapride/workouts/:id", async (req) => mapRideSvc.mapRideWorkout(req.ctx, IdParam.parse(req.params).id));
    // MapRide: datos del ciclista (FTP, peso, FC) para sus ajustes.
    api.get("/api/mapride/athlete", async (req) => mapRideSvc.mapRideAthlete(req.ctx));
    api.get("/api/workouts", async (req) => {
      const { from, to } = Range.parse(req.query);
      return workoutsSvc.listWorkouts(req.ctx, from, to);
    });
    api.post("/api/workouts", async (req, reply) =>
      reply.status(201).send(await workoutsSvc.createWorkout(req.ctx, WorkoutInput.parse(req.body))),
    );
    api.get("/api/workouts/:id", async (req) => workoutsSvc.withActivityIds(req.ctx, await workoutsSvc.getWorkout(req.ctx, IdParam.parse(req.params).id)));
    api.patch("/api/workouts/:id", async (req) =>
      workoutsSvc.withActivityIds(req.ctx, await workoutsSvc.updateWorkout(req.ctx, IdParam.parse(req.params).id, WorkoutPatch.parse(req.body))),
    );
    api.get("/api/workouts/:id/strength", async (req) => strengthSvc.strengthAnalysis(req.ctx, IdParam.parse(req.params).id));
    api.post("/api/workouts/:id/complete", async (req) =>
      strengthSvc.completeWorkout(req.ctx, IdParam.parse(req.params).id, strengthSvc.CompleteInput.parse(req.body)),
    );
    // Sesión de fuerza hecha: si está en Garmin y enviarla ya (botón «Enviar a Garmin»).
    api.get("/api/workouts/:id/garmin", async (req) => {
      const { id } = IdParam.parse(req.params);
      return opts.garmin ? opts.garmin.sessionStatus(req.ctx, id) : { state: "unavailable", uploadedAt: null };
    });
    api.post("/api/workouts/:id/garmin", async (req) => garmin().uploadSession(req.ctx, IdParam.parse(req.params).id));
    api.post("/api/workouts/:id/copy", async (req, reply) => {
      const { date } = z.object({ date: isoDate }).parse(req.body);
      return reply.status(201).send(await workoutsSvc.copyWorkout(req.ctx, IdParam.parse(req.params).id, date));
    });
    api.delete("/api/workouts/:id", async (req, reply) => {
      await workoutsSvc.deleteWorkout(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

    // Biblioteca de entrenos (plantillas).
    api.get("/api/template-folders", async (req) => templatesSvc.listFolders(req.ctx));
    api.post("/api/template-folders", async (req, reply) => reply.status(201).send(await templatesSvc.createFolder(req.ctx, TemplateFolderInput.parse(req.body).name)));
    api.patch("/api/template-folders", async (req) => {
      const { from, to } = TemplateFolderRename.parse(req.body);
      return templatesSvc.renameFolder(req.ctx, from, to);
    });
    api.delete("/api/template-folders", async (req) => templatesSvc.deleteFolder(req.ctx, TemplateFolderDelete.parse(req.query)));
    api.get("/api/templates", async (req) => templatesSvc.listTemplates(req.ctx));
    api.post("/api/templates", async (req, reply) => {
      const body = req.body as Record<string, unknown> | null;
      const t = body && "workoutId" in body ? await templatesSvc.templateFromWorkout(req.ctx, TemplateFromWorkout.parse(body)) : await templatesSvc.createTemplate(req.ctx, TemplateInput.parse(body));
      return reply.status(201).send(t);
    });
    api.get("/api/templates/:id", async (req) => templatesSvc.getTemplate(req.ctx, IdParam.parse(req.params).id));
    api.patch("/api/templates/:id", async (req) => templatesSvc.updateTemplate(req.ctx, IdParam.parse(req.params).id, TemplatePatch.parse(req.body)));
    api.delete("/api/templates/:id", async (req, reply) => {
      await templatesSvc.deleteTemplate(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });
    api.post("/api/templates/:id/schedule", async (req, reply) =>
      reply.status(201).send(await templatesSvc.scheduleTemplate(req.ctx, IdParam.parse(req.params).id, TemplateSchedule.parse(req.body).date)),
    );

    // Tiempo en zonas por semana (hecho y planificado, por deporte).
    api.get("/api/zone-time", async (req) => {
      const { from, to } = Range.parse(req.query);
      return zoneTimeReport(req.ctx, from, to);
    });

    // Eventos
    api.get("/api/events", async (req) => {
      const { from, to } = Range.parse(req.query);
      return eventsSvc.listEvents(req.ctx, from, to);
    });
    api.post("/api/events", async (req, reply) =>
      reply.status(201).send(await eventsSvc.createEvent(req.ctx, EventInput.parse(req.body))),
    );
    api.get("/api/events/:id", async (req) => eventsSvc.getEvent(req.ctx, IdParam.parse(req.params).id));
    api.patch("/api/events/:id", async (req) =>
      eventsSvc.updateEvent(req.ctx, IdParam.parse(req.params).id, EventPatch.parse(req.body)),
    );
    // Notas del calendario.
    api.post("/api/notes", async (req, reply) => reply.status(201).send(await notesSvc.createNote(req.ctx, NoteInput.parse(req.body))));
    api.get("/api/notes/:id", async (req) => notesSvc.getNote(req.ctx, IdParam.parse(req.params).id));
    api.patch("/api/notes/:id", async (req) => notesSvc.updateNote(req.ctx, IdParam.parse(req.params).id, NotePatch.parse(req.body)));
    api.delete("/api/notes/:id", async (req, reply) => {
      await notesSvc.deleteNote(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });
    api.delete("/api/events/:id", async (req, reply) => {
      await eventsSvc.deleteEvent(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

    // Tiempo (Open-Meteo): el día en la localidad del atleta y las carreras de los próximos 14 días.
    api.get("/api/weather", async (req) => {
      const { date } = z.object({ date: isoDate.optional() }).parse(req.query);
      const u = await getUser(req.ctx);
      return { place: u.weatherPlace, day: await weatherSvc.dayWeather(req.ctx, date), events: await weatherSvc.eventsWeather(req.ctx) };
    });
    api.get("/api/weather/places", async (req) => weatherSvc.searchPlaces(z.object({ q: z.string().max(120) }).parse(req.query).q));

    // Avituallamiento: productos del atleta, plan de cada carrera y de los entrenos largos.
    api.get("/api/fuel-products", async (req) => fuelingSvc.getFuelProducts(req.ctx));
    api.put("/api/fuel-products", async (req) => fuelingSvc.setFuelProducts(req.ctx, z.object({ products: FuelProducts.nullable() }).parse(req.body).products));
    api.get("/api/events/:id/fueling", async (req) => fuelingSvc.eventFueling(req.ctx, IdParam.parse(req.params).id));
    api.put("/api/events/:id/fueling", async (req) =>
      fuelingSvc.setEventFueling(req.ctx, IdParam.parse(req.params).id, z.object({ settings: FuelingSettings.nullable() }).parse(req.body).settings),
    );
    api.get("/api/workouts/:id/fueling", async (req) => fuelingSvc.workoutFueling(req.ctx, IdParam.parse(req.params).id));

    // Avisos inteligentes.
    api.get("/api/alerts", async (req) => alertsSvc.alerts(req.ctx));
    api.patch("/api/alerts/settings", async (req) => alertsSvc.setAlertSettings(req.ctx, AlertSettingsPatch.parse(req.body)));

    // Actividades
    api.get("/api/activities", async (req) => {
      const q = z
        .object({ from: isoDate.optional(), to: isoDate.optional(), sport: Sport.optional(), limit: z.coerce.number().int().min(1).max(1000).optional() })
        .parse(req.query);
      return (await activitiesSvc.listActivities(req.ctx, q)).map(({ laps: _, ...a }) => a);
    });
    api.post("/api/activities", async (req, reply) =>
      reply.status(201).send(await activitiesSvc.createManualActivity(req.ctx, ManualActivityInput.parse(req.body))),
    );
    api.post("/api/activities/upload", async (req) => {
      const results = [];
      for await (const part of req.files()) {
        const bytes = new Uint8Array(await part.toBuffer());
        try {
          const r = await activitiesSvc.importFit(req.ctx, bytes, part.filename);
          results.push({ file: part.filename, activityId: r.activity.id, duplicate: r.duplicate, matchedWorkoutId: r.matchedWorkoutId });
        } catch (e) {
          if (!(e instanceof HttpError)) throw e;
          results.push({ file: part.filename, error: e.message });
        }
      }
      if (results.length === 0) throw badRequest("Sube al menos un fichero .fit");
      return { results };
    });
    api.get("/api/activities/:id", async (req) => activitiesSvc.getActivityDetail(req.ctx, IdParam.parse(req.params).id));
    api.get("/api/activities/:id/streams", async (req) => {
      const { points } = z.object({ points: z.coerce.number().int().min(50).max(20000).default(1500) }).parse(req.query);
      const s = await activitiesSvc.getActivityStreams(req.ctx, IdParam.parse(req.params).id);
      return s ? activitiesSvc.downsampleStreams(s, points) : null;
    });
    // Relieve de la zona (el fondo de Inicio): alturas para la web e imagen ya pintada para la app.
    api.get("/api/activities/:id/relief", async (req, reply) => {
      const r = await reliefSvc.activityRelief(req.ctx, IdParam.parse(req.params).id);
      return reply.header("cache-control", r ? "private, max-age=604800" : "no-store").send({ relief: r });
    });
    api.get("/api/activities/:id/relief.png", async (req, reply) => {
      const { theme, light } = z.object({ theme: z.enum(["light", "dark"]), light: z.enum(["0", "1"]) }).parse(req.query);
      const png = await reliefSvc.activityReliefImage(req.ctx, IdParam.parse(req.params).id, theme === "dark", light === "0" ? 0 : 1);
      if (!png) throw new HttpError(404, "Sin relieve de esa zona");
      return reply.type("image/png").header("cache-control", "private, max-age=604800").send(png);
    });
    api.get("/api/activities/:id/peaks", async (req) => activitiesSvc.activityPeaks(req.ctx, IdParam.parse(req.params).id));
    api.patch("/api/activities/:id", async (req) => {
      const patch = ActivityPatch.parse(req.body);
      return activitiesSvc.updateActivity(req.ctx, IdParam.parse(req.params).id, patch);
    });
    // Material (zapatillas y neumáticos) y el de cada actividad.
    api.get("/api/gear", async (req) => gearSvc.listGear(req.ctx));
    api.post("/api/gear", async (req, reply) => reply.status(201).send(await gearSvc.createGear(req.ctx, GearInput.parse(req.body))));
    api.patch("/api/gear/:id", async (req) => gearSvc.updateGear(req.ctx, IdParam.parse(req.params).id, GearPatch.parse(req.body)));
    api.delete("/api/gear/:id", async (req, reply) => {
      await gearSvc.deleteGear(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });
    api.post("/api/gear/:id/backfill", async (req) => gearSvc.backfillGear(req.ctx, IdParam.parse(req.params).id, GearBackfill.parse(req.body)));
    api.get("/api/activities/:id/gear", async (req) => gearSvc.activityGearOf(req.ctx, IdParam.parse(req.params).id));
    api.put("/api/activities/:id/gear", async (req) =>
      gearSvc.setActivityGear(req.ctx, IdParam.parse(req.params).id, ActivityGearInput.parse(req.body).gearIds),
    );
    // Tras importar o cambiar el material de una actividad: aviso al llegar a los km elegidos.
    api.addHook("onResponse", async (req, reply) => {
      if (!opts.push || req.method === "GET" || reply.statusCode >= 400 || !req.ctx) return;
      const url = req.url;
      if (!(url.startsWith("/api/activities") || url.startsWith("/api/garmin/sync") || /^\/api\/gear\/[^/]+\/backfill$/.test(url) || url === "/mcp")) return;
      try {
        for (const a of await gearSvc.gearAlerts(req.ctx)) await opts.push.sendToUser(req.ctx.db, req.ctx.userId, { title: a.title, body: a.body, data: { url: "/ajustes/material" } });
      } catch (e) {
        req.log.warn(`Aviso de material: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
    api.delete("/api/activities/:id", async (req, reply) => {
      await activitiesSvc.deleteActivity(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

    // Ejercicios
    api.get("/api/exercises", async (req) => exercisesSvc.searchExercises(req.ctx, exercisesSvc.ExerciseQuery.parse(req.query)));
    api.post("/api/exercises", async (req, reply) =>
      reply.status(201).send(await exercisesSvc.createExercise(req.ctx, exercisesSvc.ExerciseInput.parse(req.body))),
    );
    api.get("/api/exercises/by-ids", async (req) => {
      const { ids } = z.object({ ids: z.string().max(5000) }).parse(req.query);
      return exercisesSvc.getExercises(req.ctx, ids.split(",").filter(Boolean).slice(0, 200));
    });
    api.get("/api/exercises/videos", async (req) => {
      const { ids } = z.object({ ids: z.string().max(5000) }).parse(req.query);
      return exercisesSvc.exerciseVideoMap(req.ctx, ids.split(",").filter(Boolean).slice(0, 200));
    });
    api.get("/api/exercises/gif-search", async (req) => {
      const { q } = z.object({ q: z.string().trim().min(2).max(100) }).parse(req.query);
      return exercisesSvc.searchExerciseGifs(q);
    });
    api.get("/api/exercises/:id/history", async (req) => strengthSvc.exerciseHistoryOf(req.ctx, z.object({ id: z.string() }).parse(req.params).id));
    api.put("/api/exercises/:id/image", async (req) => {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      const { imageUrl } = z.object({ imageUrl: z.string().url().max(1000).nullable() }).parse(req.body);
      return exercisesSvc.setExerciseImage(req.ctx, id, imageUrl);
    });
    api.put("/api/exercises/:id/video", async (req) => {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      const { videoUrl } = z.object({ videoUrl: z.string().url().max(500).nullable() }).parse(req.body);
      return exercisesSvc.setExerciseVideo(req.ctx, id, videoUrl);
    });
    api.put("/api/exercises/:id/garmin", async (req) => {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      const { garmin } = z.object({ garmin: GarminExercise.nullable() }).parse(req.body);
      return exercisesSvc.setExerciseGarmin(req.ctx, id, garmin);
    });
    api.get("/api/garmin/exercises", async (req) => {
      const { q } = z.object({ q: z.string().max(100).default("") }).parse(req.query);
      return searchGarminExercises(q, 100);
    });
    api.delete("/api/exercises/:id", async (req, reply) => {
      await exercisesSvc.deleteExercise(req.ctx, z.object({ id: z.string() }).parse(req.params).id);
      return reply.status(204).send();
    });

    // Garmin Connect
    const garmin = () => {
      if (!opts.garmin) throw new HttpError(503, "La sincronización con Garmin no está configurada en el servidor");
      return opts.garmin;
    };
    api.get("/api/garmin", async (req) =>
      opts.garmin ? { available: true, ...(await opts.garmin.status(req.ctx)) } : { available: false, connected: false },
    );
    api.post("/api/garmin/connect", async (req) => {
      const { email, password } = z.object({ email: z.string().min(3).max(200), password: z.string().min(1).max(200) }).parse(req.body);
      try {
        return await garmin().connect(req.ctx, email, password);
      } catch (e) {
        if (e instanceof HttpError && e.statusCode === 401) throw new HttpError(400, "Correo o contraseña de Garmin incorrectos");
        throw e;
      }
    });
    api.post("/api/garmin/mfa", async (req) => {
      const { mfaSession, code } = z.object({ mfaSession: z.string().min(10), code: z.string().trim().min(4).max(12) }).parse(req.body);
      try {
        return await garmin().finishMfa(req.ctx, mfaSession, code);
      } catch (e) {
        if (e instanceof HttpError && e.statusCode === 401) throw new HttpError(400, "Código de verificación incorrecto");
        throw e;
      }
    });
    api.post("/api/garmin/sync", async (req) => {
      const { days, auto } = z.object({ days: z.number().int().min(1).max(365).optional(), auto: z.boolean().optional() }).parse(req.body ?? {});
      // auto: al abrir la app o la web; solo si toca (ver GarminService.syncIfStale).
      if (auto) return opts.garmin ? opts.garmin.syncIfStale(req.ctx) : { ran: false, imported: 0, failed: 0 };
      return garmin().sync(req.ctx, { days });
    });
    api.get("/api/strava", async (req) => (opts.strava ? opts.strava.status(req.ctx) : { available: false, connected: false }));
    api.post("/api/strava/authorize", async (req) => {
      if (!opts.strava) throw new HttpError(404, "Strava no está configurado en este servidor");
      const { app: forApp } = z.object({ app: z.boolean().optional() }).parse(req.body ?? {});
      return { url: opts.strava.authorizeUrl(`${baseUrl(req)}/api/strava/callback`, opts.strava.signState(req.ctx.userId, !!forApp)) };
    });
    api.delete("/api/strava", async (req, reply) => {
      await opts.strava?.disconnect(req.ctx);
      return reply.status(204).send();
    });
    // Histórico largo: en segundo plano (el progreso va en GET /api/garmin → backfill).
    api.post("/api/garmin/backfill", async (req, reply) => {
      const { days } = z.object({ days: z.number().int().min(1).max(365) }).parse(req.body);
      await garmin().status(req.ctx).then((st) => {
        if (!st.connected) throw new HttpError(409, "Conecta tu cuenta de Garmin en Ajustes");
      });
      return reply.status(202).send(garmin().startBackfill(req.ctx, days, (m) => req.log.info(m)));
    });
    // Entrenos de los próximos días al calendario de Garmin (para el reloj).
    api.patch("/api/garmin/settings", async (req) => {
      // (pushTrainerPlan ya no se usa: se envía todo lo del calendario; se acepta y se ignora.)
      const { pushWorkouts, pushActivities } = z
        .object({ pushWorkouts: z.boolean().optional(), pushActivities: z.boolean().optional(), pushTrainerPlan: z.boolean().optional() })
        .refine((b) => b.pushWorkouts !== undefined || b.pushActivities !== undefined, { message: "Indica pushWorkouts o pushActivities" })
        .parse(req.body);
      if (pushActivities !== undefined) await garmin().setPushActivities(req.ctx, pushActivities);
      if (pushWorkouts !== undefined) return garmin().setPushWorkouts(req.ctx, pushWorkouts);
      return { pushed: 0, deleted: 0, failed: 0, errors: [] };
    });
    api.post("/api/garmin/workouts", async (req) => garmin().pushWorkouts(req.ctx));
    // Métricas diarias de Garmin: detalle de un día (con series y 28 días de tendencia).
    api.get("/api/metrics/:date", async (req) => metricsDay(req.ctx, z.object({ date: isoDate }).parse(req.params).date));
    // Volver a pedirlas a Garmin y devolver el detalle.
    api.post("/api/metrics/:date/refresh", async (req) => {
      const { date } = z.object({ date: isoDate }).parse(req.params);
      await garmin().refreshMetrics(req.ctx, date);
      return metricsDay(req.ctx, date);
    });

    // Peso y composición (báscula o a mano).
    api.get("/api/weight", async (req) => weightSvc.weightReport(req.ctx, z.object({ from: isoDate.optional() }).parse(req.query).from));
    api.post("/api/weight", async (req, reply) => reply.status(201).send(await weightSvc.addWeighIn(req.ctx, WeighInInput.parse(req.body))));
    api.patch("/api/weight/:id", async (req) => weightSvc.updateWeighIn(req.ctx, IdParam.parse(req.params).id, WeighInPatch.parse(req.body)));
    api.delete("/api/weight/:id", async (req, reply) => {
      await weightSvc.deleteWeighIn(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

    // Nutrición: diario, objetivos, alimentos y recetas.
    const foodLookup = opts.foods ?? new foodsSvc.FoodLookup();
    const DayQuery = z.object({ date: isoDate.optional() });
    api.get("/api/nutrition/day", async (req) => nutritionSvc.nutritionDay(req.ctx, DayQuery.parse(req.query).date));
    api.get("/api/nutrition/range", async (req) => {
      const { from, to } = Range.parse(req.query);
      return nutritionSvc.nutritionRange(req.ctx, from, to);
    });
    api.put("/api/nutrition/targets", async (req) => nutritionSvc.setTargets(req.ctx, NutritionTargets.nullable().parse(req.body)));
    // Plan por semanas: objetivo, propuesta (con IA, en segundo plano) y aceptarla.
    const planWeek = z.object({ week: isoDate.optional() });
    api.get("/api/nutrition/plan", async (req) => nutritionPlanSvc.planView(req.ctx, aiSvc, planWeek.parse(req.query).week));
    api.put("/api/nutrition/goal", async (req) => {
      await nutritionPlanSvc.setNutritionGoal(req.ctx, NutritionGoal.nullable().parse(req.body));
      return nutritionPlanSvc.planView(req.ctx, aiSvc);
    });
    api.post("/api/nutrition/plan", async (req, reply) => {
      const { week, message } = planWeek.extend({ message: z.string().trim().min(1).max(1000).optional() }).parse(req.body ?? {});
      await nutritionPlanSvc.preparePlan(req.ctx, aiSvc, { week, message }, { log: (m) => req.log.warn(m) });
      return reply.status(202).send(await nutritionPlanSvc.planView(req.ctx, aiSvc, week));
    });
    api.post("/api/nutrition/plan/accept", async (req) => {
      const { week } = planWeek.parse(req.body ?? {});
      await nutritionPlanSvc.acceptPlan(req.ctx, week);
      return nutritionPlanSvc.planView(req.ctx, aiSvc, week);
    });
    api.post("/api/nutrition/plan/discard", async (req) => {
      const { week } = planWeek.parse(req.body ?? {});
      await nutritionPlanSvc.discardPlan(req.ctx, week);
      return nutritionPlanSvc.planView(req.ctx, aiSvc, week);
    });
    api.get("/api/nutrition/menu", async (req) => nutritionMenuSvc.menuView(req.ctx, aiSvc, planWeek.parse(req.query).week));
    api.post("/api/nutrition/menu", async (req, reply) => {
      const input = MenuInput.parse(req.body);
      await nutritionMenuSvc.prepareMenu(req.ctx, aiSvc, input, { log: (m) => req.log.warn(m) });
      return reply.status(202).send(await nutritionMenuSvc.menuView(req.ctx, aiSvc, input.week));
    });
    api.post("/api/nutrition/menu/log", async (req, reply) => reply.status(201).send(await nutritionMenuSvc.logMenu(req.ctx, LogMenuInput.parse(req.body))));
    api.post("/api/nutrition/menu/adjust", async (req) => nutritionMenuSvc.adjustDay(req.ctx, aiSvc, AdjustDayInput.parse(req.body)));
    api.patch("/api/nutrition/menu/:id", async (req, reply) => {
      await nutritionMenuSvc.updateMenuItem(req.ctx, IdParam.parse(req.params).id, MenuItemPatch.parse(req.body));
      return reply.status(204).send();
    });
    api.delete("/api/nutrition/menu/:id", async (req, reply) => {
      await nutritionMenuSvc.deleteMenuItem(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });
    api.get("/api/nutrition/suggestions", async (req) => {
      const { meal, date } = z.object({ meal: Meal, date: isoDate }).parse(req.query);
      return nutritionSvc.suggestions(req.ctx, meal, date);
    });
    api.post("/api/nutrition/entries", async (req, reply) => reply.status(201).send(await nutritionSvc.addEntries(req.ctx, req.body as EntriesInput)));
    api.patch("/api/nutrition/entries/:id", async (req) => nutritionSvc.updateEntry(req.ctx, IdParam.parse(req.params).id, EntryPatch.parse(req.body)));
    api.delete("/api/nutrition/entries/:id", async (req, reply) => {
      await nutritionSvc.deleteEntry(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });
    api.post("/api/nutrition/copy", async (req, reply) => reply.status(201).send(await nutritionSvc.copyMeals(req.ctx, CopyMeals.parse(req.body))));
    // Sin `q`, los alimentos propios.
    api.get("/api/foods", async (req) => {
      const { q } = z.object({ q: z.string().max(100).optional() }).parse(req.query);
      return q?.trim() ? foodsSvc.searchFoods(req.ctx, q) : foodsSvc.myFoods(req.ctx);
    });
    api.get("/api/foods/barcode/:code", async (req) => foodLookup.byBarcode(req.ctx, z.object({ code: z.string().max(30) }).parse(req.params).code));
    api.post("/api/foods/label", async (req) => readLabel(req.ctx, aiSvc, LabelInput.parse(req.body)));
    api.get("/api/foods/:id", async (req) => foodsSvc.getFood(req.ctx, IdParam.parse(req.params).id));
    api.post("/api/foods", async (req, reply) => reply.status(201).send(await foodsSvc.createFood(req.ctx, req.body as FoodInput)));
    api.patch("/api/foods/:id", async (req) => foodsSvc.updateFood(req.ctx, IdParam.parse(req.params).id, req.body as FoodPatch));
    api.delete("/api/foods/:id", async (req, reply) => {
      await foodsSvc.deleteFood(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });
    api.get("/api/recipes", async (req) => nutritionSvc.listRecipes(req.ctx));
    api.get("/api/recipes/:id", async (req) => nutritionSvc.getRecipe(req.ctx, IdParam.parse(req.params).id));
    api.post("/api/recipes", async (req, reply) => reply.status(201).send(await nutritionSvc.createRecipe(req.ctx, req.body as RecipeInput)));
    api.patch("/api/recipes/:id", async (req) => nutritionSvc.updateRecipe(req.ctx, IdParam.parse(req.params).id, req.body as RecipePatch));
    api.delete("/api/recipes/:id", async (req, reply) => {
      await nutritionSvc.deleteRecipe(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

    // Tras cambiar entrenos o umbrales (web, app o MCP), se envían a Garmin al poco.
    api.addHook("onResponse", async (req, reply) => {
      if (!opts.garmin || req.method === "GET" || reply.statusCode >= 400 || !req.ctx) return;
      const url = req.url;
      if (url.startsWith("/api/workouts") || /^\/api\/templates\/[^/]+\/schedule$/.test(url) || url.startsWith("/api/exercises") || /^\/api\/ai\/plans\/[^/]+\/apply$/.test(url) || url === "/mcp" || url.startsWith("/api/me") || url.startsWith("/api/performance")) {
        opts.garmin.workoutsChanged(req.ctx, (m) => req.log.info(m));
      }
    });
    api.delete("/api/garmin", async (req, reply) => {
      await garmin().disconnect(req.ctx);
      return reply.status(204).send();
    });

    // Avisos push al móvil: dispositivos (desde la app) y hora del aviso diario.
    const push = () => {
      if (!opts.push) throw new HttpError(503, "Los avisos no están configurados en el servidor");
      return opts.push;
    };
    api.get("/api/push", async (req) => (opts.push ? { available: true, ...(await opts.push.status(req.ctx)) } : { available: false, dailyTime: null, devices: 0 }));
    api.put("/api/push/devices", async (req) => {
      const { token, platform } = z.object({ token: z.string().min(10).max(300), platform: z.enum(["ios", "android"]).default("ios") }).parse(req.body);
      return push().register(req.ctx, token, platform);
    });
    api.post("/api/push/devices/remove", async (req) => {
      const { token } = z.object({ token: z.string().min(10).max(300) }).parse(req.body);
      return push().unregister(req.ctx, token);
    });
    api.patch("/api/push", async (req) => {
      const { dailyTime } = z.object({ dailyTime: z.string().max(5).nullable() }).parse(req.body);
      return push().setDailyTime(req.ctx, dailyTime);
    });
    api.post("/api/push/test", async (req) => push().sendTest(req.ctx));

    // TrainerPlan: importar los entrenos de la entrenadora según reglas por disciplina y día.
    const trainerplan = () => {
      if (!opts.trainerplan) throw new HttpError(503, "La conexión con TrainerPlan no está configurada en el servidor");
      return opts.trainerplan;
    };
    api.get("/api/trainerplan", async (req) =>
      opts.trainerplan ? { available: true, connection: await opts.trainerplan.status(req.ctx) } : { available: false, connection: null },
    );
    api.put("/api/trainerplan", strict, async (req) => {
      const { key, rules } = z.object({ key: z.string().min(1).max(500), rules: TrainerPlanRules.optional() }).parse(req.body);
      return trainerplan().connect(req.ctx, key, rules);
    });
    api.patch("/api/trainerplan/rules", async (req) => trainerplan().setRules(req.ctx, TrainerPlanRules.parse(req.body)));
    api.post("/api/trainerplan/sync", async (req) => trainerplan().sync(req.ctx));
    api.delete("/api/trainerplan", async (req, reply) => {
      await trainerplan().disconnect(req.ctx);
      return reply.status(204).send();
    });

    // Cerebro: repo de GitHub del usuario con su wiki y operaciones (solo lectura).
    const cerebro = () => {
      if (!opts.cerebro) throw new HttpError(503, "La conexión con el cerebro no está configurada en el servidor");
      return opts.cerebro;
    };
    api.get("/api/cerebro", async (req) =>
      opts.cerebro
        ? { available: true, connection: await opts.cerebro.status(req.ctx), creating: creationState(req.ctx.userId) }
        : { available: false, connection: null, creating: null },
    );
    // Cerebro en Trainiq: crearlo (asistente), editar archivos, historial y restaurar.
    // De GitHub a Trainiq (copia los .md y quita la conexión), descargar en .zip y buscar.
    api.post("/api/cerebro/import", strict, async (req) => cerebro().importFromGithub(req.ctx));
    api.get("/api/cerebro/export.zip", async (req, reply) => {
      const files = await cerebro().allFiles(req.ctx);
      if (!files.length) throw new HttpError(404, "No hay cerebro que descargar");
      return reply
        .header("content-type", "application/zip")
        .header("content-disposition", `attachment; filename="cerebro-${new Date().toISOString().slice(0, 10)}.zip"`)
        .send(zip(files.map((f) => ({ path: `cerebro/${f.path}`, content: f.content }))));
    });
    api.get("/api/cerebro/search", async (req) => {
      const { q } = z.object({ q: z.string().min(2).max(200) }).parse(req.query);
      return cerebro().search(req.ctx, q);
    });
    api.post("/api/cerebro/create", async (req, reply) =>
      reply.status(202).send(await startCreate(req.ctx, aiSvc, cerebro(), CerebroCreateInput.parse(req.body ?? {}), (m) => req.log.warn(m))),
    );
    api.put("/api/cerebro/files", async (req) => {
      const f = CerebroFileInput.parse(req.body);
      return cerebro().writeFile(req.ctx, f.path, f.content, { author: "atleta", message: f.message?.trim() || `Edita ${f.path}` });
    });
    api.delete("/api/cerebro/files", async (req, reply) => {
      const { path } = z.object({ path: z.string().min(1).max(200) }).parse(req.query);
      await cerebro().deleteFile(req.ctx, path, { author: "atleta", message: `Borra ${path}` });
      return reply.status(204).send();
    });
    api.get("/api/cerebro/history", async (req) => {
      const { path } = z.object({ path: z.string().max(200).optional() }).parse(req.query);
      return cerebro().history(req.ctx, path || undefined);
    });
    api.get("/api/cerebro/versions/:id", async (req) => cerebro().version(req.ctx, IdParam.parse(req.params).id));
    api.post("/api/cerebro/versions/:id/restore", async (req) => cerebro().restore(req.ctx, IdParam.parse(req.params).id));
    api.delete("/api/cerebro/local", async (req, reply) => {
      z.object({ confirm: z.literal("BORRAR") }).parse(req.body ?? {});
      await cerebro().deleteLocal(req.ctx);
      return reply.status(204).send();
    });
    api.put("/api/cerebro", strict, async (req) => {
      const body = z
        .object({ repo: z.string().min(3).max(200), branch: z.string().max(200).nullish(), token: z.string().min(1).max(500) })
        .parse(req.body);
      return cerebro().connect(req.ctx, body);
    });
    api.delete("/api/cerebro", async (req, reply) => {
      await cerebro().disconnect(req.ctx);
      return reply.status(204).send();
    });
    api.get("/api/cerebro/overview", async (req) => cerebro().overview(req.ctx));
    api.get("/api/cerebro/file", async (req) => {
      const { path } = z.object({ path: z.string().min(1).max(300) }).parse(req.query);
      return cerebro().read(req.ctx, path);
    });

    // MCP (Streamable HTTP, sin estado): un servidor por petición ligado al usuario.
    api.post("/mcp", async (req, reply) => {
      const server = createMcpServer(req.ctx, { garmin: opts.garmin, cerebro: opts.cerebro, trainerplan: opts.trainerplan, foods: foodLookup });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      reply.raw.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      reply.hijack();
      await transport.handleRequest(req.raw, reply.raw, req.body);
    });
    const methodNotAllowed = async (_req: FastifyRequest, reply: FastifyReply) =>
      reply.status(405).header("allow", "POST").send({ error: "Usa POST (MCP sin estado)" });
    api.get("/mcp", methodNotAllowed);
    api.delete("/mcp", methodNotAllowed);
  });

  // --- Web (SPA) --------------------------------------------------------
  if (opts.webDir && existsSync(path.join(opts.webDir, "index.html"))) {
    await app.register(fastifyStatic, { root: opts.webDir, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !req.url.startsWith("/api/") && req.url !== "/mcp") {
        return reply.sendFile("index.html");
      }
      return reply.status(404).send({ error: "No encontrado" });
    });
  }

  return app;
}
