import { existsSync } from "node:fs";
import path from "node:path";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import {
  EventInput,
  EventPatch,
  ManualActivityInput,
  ProfilePatch,
  Sport,
  WorkoutInput,
  WorkoutPatch,
  addDays,
} from "@trainiq/core";
import type { Db } from "./db/client.js";
import { HttpError, badRequest } from "./errors.js";
import { createMcpServer } from "./mcp/server.js";
import * as activitiesSvc from "./services/activities.js";
import * as auth from "./services/auth.js";
import type { Ctx } from "./services/context.js";
import * as dash from "./services/dashboard.js";
import * as eventsSvc from "./services/events.js";
import * as exercisesSvc from "./services/exercises.js";
import type { GarminService } from "./services/garmin.js";
import { getUser, publicUser, updateProfile } from "./services/profile.js";
import * as workoutsSvc from "./services/workouts.js";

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
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 5 * 1024 * 1024 });
  const { db } = opts;

  await app.register(cors, { origin: opts.corsOrigins?.length ? opts.corsOrigins : false });
  await app.register(jwt, { secret: opts.jwtSecret, sign: { expiresIn: "30d" } });
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 20 } });

  app.setErrorHandler((err, req, reply) => {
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
  async function authenticate(req: FastifyRequest, _reply: FastifyReply) {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (token.startsWith("tiq_")) {
      const userId = await auth.verifyApiToken(db, token);
      if (!userId) throw new HttpError(401, "Token no válido");
      req.ctx = { db, userId };
      return;
    }
    try {
      const payload = await req.jwtVerify<{ sub: string }>();
      req.ctx = { db, userId: payload.sub };
    } catch {
      throw new HttpError(401, "No autenticado");
    }
  }

  app.get("/healthz", async () => ({ ok: true }));

  // --- Autenticación -----------------------------------------------------
  app.get("/api/auth/status", async () => ({
    signupOpen: opts.allowSignup || (await auth.userCount(db)) === 0,
  }));

  app.post("/api/auth/register", async (req) => {
    const body = Credentials.extend({ name: z.string().min(1).max(200) }).parse(req.body);
    if (!opts.allowSignup && (await auth.userCount(db)) > 0) throw new HttpError(403, "Registro cerrado");
    const user = await auth.register(db, body);
    return { user, token: app.jwt.sign({ sub: user.id }) };
  });

  app.post("/api/auth/login", async (req) => {
    const { email, password } = Credentials.parse(req.body);
    const user = await auth.login(db, email, password);
    return { user, token: app.jwt.sign({ sub: user.id }) };
  });

  // --- API autenticada --------------------------------------------------
  await app.register(async (api) => {
    api.addHook("onRequest", authenticate);

    api.get("/api/me", async (req) => publicUser(await getUser(req.ctx)));
    api.patch("/api/me", async (req) => updateProfile(req.ctx, ProfilePatch.parse(req.body)));
    api.post("/api/me/recompute-tss", async (req) => ({ updated: await activitiesSvc.recomputeAllTss(req.ctx) }));

    api.get("/api/tokens", async (req) => auth.listApiTokens(req.ctx));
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

    // Entrenos
    api.get("/api/workouts", async (req) => {
      const { from, to } = Range.parse(req.query);
      return workoutsSvc.listWorkouts(req.ctx, from, to);
    });
    api.post("/api/workouts", async (req, reply) =>
      reply.status(201).send(await workoutsSvc.createWorkout(req.ctx, WorkoutInput.parse(req.body))),
    );
    api.get("/api/workouts/:id", async (req) => workoutsSvc.getWorkout(req.ctx, IdParam.parse(req.params).id));
    api.patch("/api/workouts/:id", async (req) =>
      workoutsSvc.updateWorkout(req.ctx, IdParam.parse(req.params).id, WorkoutPatch.parse(req.body)),
    );
    api.post("/api/workouts/:id/copy", async (req, reply) => {
      const { date } = z.object({ date: isoDate }).parse(req.body);
      return reply.status(201).send(await workoutsSvc.copyWorkout(req.ctx, IdParam.parse(req.params).id, date));
    });
    api.delete("/api/workouts/:id", async (req, reply) => {
      await workoutsSvc.deleteWorkout(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

    // Eventos
    api.get("/api/events", async (req) => {
      const { from, to } = Range.parse(req.query);
      return eventsSvc.listEvents(req.ctx, from, to);
    });
    api.post("/api/events", async (req, reply) =>
      reply.status(201).send(await eventsSvc.createEvent(req.ctx, EventInput.parse(req.body))),
    );
    api.patch("/api/events/:id", async (req) =>
      eventsSvc.updateEvent(req.ctx, IdParam.parse(req.params).id, EventPatch.parse(req.body)),
    );
    api.delete("/api/events/:id", async (req, reply) => {
      await eventsSvc.deleteEvent(req.ctx, IdParam.parse(req.params).id);
      return reply.status(204).send();
    });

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
    api.get("/api/activities/:id", async (req) => activitiesSvc.getActivity(req.ctx, IdParam.parse(req.params).id));
    api.get("/api/activities/:id/streams", async (req) => {
      const { points } = z.object({ points: z.coerce.number().int().min(50).max(20000).default(1500) }).parse(req.query);
      const s = await activitiesSvc.getActivityStreams(req.ctx, IdParam.parse(req.params).id);
      return s ? activitiesSvc.downsampleStreams(s, points) : null;
    });
    api.patch("/api/activities/:id", async (req) => {
      const patch = z
        .object({ title: z.string().max(200).nullish(), notes: z.string().max(10000).nullish(), rpe: z.number().min(1).max(10).nullish(), sport: Sport.optional() })
        .parse(req.body);
      return activitiesSvc.updateActivity(req.ctx, IdParam.parse(req.params).id, patch);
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
      const { days } = z.object({ days: z.number().int().min(1).max(365).optional() }).parse(req.body ?? {});
      return garmin().sync(req.ctx, { days });
    });
    api.delete("/api/garmin", async (req, reply) => {
      await garmin().disconnect(req.ctx);
      return reply.status(204).send();
    });

    // MCP (Streamable HTTP, sin estado): un servidor por petición ligado al usuario.
    api.post("/mcp", async (req, reply) => {
      const server = createMcpServer(req.ctx, { garmin: opts.garmin });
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
