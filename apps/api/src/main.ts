import { gearAlerts } from "./services/gear.js";
import { createHmac } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { openDb } from "./db/client.js";
import { Cipher } from "./crypto.js";
import { seedExercises } from "./services/exercises.js";
import { seedFoods } from "./services/foods.js";
import { CerebroService } from "./services/cerebro.js";
import { EmailService, startEmailScheduler } from "./services/email.js";
import { PushService, importedMessages, recentImports, startPushScheduler } from "./services/push.js";
import { AiService } from "./services/ai.js";
import { launchWaitingPlans } from "./services/aiPlans.js";
import { launchWeeklyPlans, startNutritionScheduler } from "./services/nutritionPlan.js";
import { TrainerPlanService, startTrainerPlanScheduler } from "./services/trainerplan.js";
import { GarminService, startGarminScheduler } from "./services/garmin.js";
import { StravaService } from "./services/strava.js";
import { configureRelief } from "./services/relief.js";

/**
 * Variables de entorno:
 * - DATABASE_URL: postgres://... (en el clúster, Secret de CloudNativePG). Por defecto,
 *   PostgreSQL embebido en ./data (solo desarrollo).
 * - TRAINIQ_JWT_SECRET: secreto de firma de sesiones (obligatorio en producción).
 * - TRAINIQ_ALLOW_SIGNUP: "true" para permitir registros tras el primer usuario.
 * - TRAINIQ_WEB_DIR: carpeta de la web compilada (en la imagen: /app/web).
 * - TRAINIQ_CORS_ORIGINS: orígenes permitidos separados por comas (desarrollo).
 * - TRAINIQ_GARMIN_BRIDGE_URL: URL del puente de Garmin (sidecar: http://127.0.0.1:8081).
 *   Sin ella no hay sincronización con Garmin.
 * - TRAINIQ_ENCRYPTION_SECRET: secreto (32+) con el que se cifran los tokens de Garmin.
 * - TRAINIQ_GARMIN_SYNC_MINUTES: cada cuánto sincronizar a todos (10; 0 = solo a mano).
 * - TRAINIQ_PUBLIC_URL: URL pública (https://trainiq.pliksys.com) para OAuth del MCP y Strava.
 * - TRAINIQ_STRAVA_CLIENT_ID / TRAINIQ_STRAVA_CLIENT_SECRET: aplicación de Strava para usarla
 *   como aviso de actividades nuevas (webhook → sincronizar Garmin). Requiere Garmin y la
 *   URL pública. Sin ellas, no hay Strava.
 * - TRAINIQ_TRAINERPLAN_API_URL: URL base de la API de TrainerPlan
 *   (https://api.trainerplan.co/api/v1; "off" la desactiva). Con la clave de cifrado, cada
 *   usuario puede conectar su clave de TrainerPlan e importar sus entrenos;
 *   TRAINIQ_TRAINERPLAN_SYNC_MINUTES (30) marca cada cuánto.
 * - TRAINIQ_TERRAIN_URL: plantilla de las teselas de relieve del fondo de Inicio ("off" lo quita;
 *   por defecto, las abiertas de AWS; ver docs/inicio.md).
 * - TRAINIQ_PUSH: "off" desactiva los avisos push al móvil (Expo Push; ver docs/movil.md).
 * - PORT (8080), HOST (0.0.0.0).
 */
const env = process.env;
const production = env.NODE_ENV === "production";

const jwtSecret = env.TRAINIQ_JWT_SECRET ?? (production ? "" : "dev-secret-no-usar-en-produccion-0123456789");
if (jwtSecret.length < 32) {
  console.error("TRAINIQ_JWT_SECRET debe tener al menos 32 caracteres");
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const { db, close } = await openDb(env.DATABASE_URL ?? `pglite:${path.resolve(here, "../data")}`);
await seedExercises(db);
await seedFoods(db);

configureRelief({ url: env.TRAINIQ_TERRAIN_URL });

// Cifrado de tokens (Garmin, GitHub del cerebro).
const encryptionSecret = env.TRAINIQ_ENCRYPTION_SECRET ?? (production ? "" : "dev-encryption-no-usar-en-produccion-0123456789");
const cipher = encryptionSecret.length >= 32 ? new Cipher(encryptionSecret) : undefined;

let garmin: GarminService | undefined;
if (env.TRAINIQ_GARMIN_BRIDGE_URL) {
  if (!cipher) {
    console.error("TRAINIQ_ENCRYPTION_SECRET (32+ caracteres) es obligatorio con TRAINIQ_GARMIN_BRIDGE_URL");
    process.exit(1);
  }
  garmin = new GarminService({
    bridgeUrl: env.TRAINIQ_GARMIN_BRIDGE_URL,
    cipher,
    // Lo que entra solo (aviso de Strava o pasada periódica) se avisa en el móvil.
    onBackgroundImport: async (ctx, list) => {
      // Atleta IA analiza cada actividad reciente (como mucho tres) y el aviso lleva su resumen.
      const summaries = new Map<string, string>();
      const recent = recentImports(list);
      if (recent.length <= 3) {
        for (const a of recent) {
          const r = await ai.tryGenerate(ctx, "activity", a.id);
          if (r) summaries.set(a.id, r.summary);
        }
      }
      if (!push) return;
      for (const msg of importedMessages(list, new Date(), summaries)) await push.sendToUser(ctx.db, ctx.userId, msg);
      // Material que llega a los km del aviso con lo importado.
      for (const a of await gearAlerts(ctx)) await push.sendToUser(ctx.db, ctx.userId, { title: a.title, body: a.body, data: { url: "/ajustes/material" } });
    },
  });
}

const cerebro = cipher ? new CerebroService({ cipher }) : undefined;

// Atleta IA (API de Anthropic). Sin TRAINIQ_ANTHROPIC_API_KEY, la IA sale como no disponible.
const ai = new AiService({
  apiKey: env.TRAINIQ_ANTHROPIC_API_KEY,
  model: env.TRAINIQ_AI_MODEL,
  planModel: env.TRAINIQ_AI_PLAN_MODEL,
  // La clave del servidor es del dueño (primer usuario); cada atleta puede poner la suya.
  serverKeyUsers: env.TRAINIQ_AI_SERVER_KEY_USERS?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  cipher,
  dailyLimit: env.TRAINIQ_AI_DAILY_LIMIT ? Number(env.TRAINIQ_AI_DAILY_LIMIT) : undefined,
  cerebro,
  log: (m) => console.log(m),
});
let logTp: (msg: string) => void = (m) => console.log(m);
const tpUrl = env.TRAINIQ_TRAINERPLAN_API_URL ?? "https://api.trainerplan.co/api/v1";
const trainerplan =
  cipher && tpUrl !== "off"
    ? new TrainerPlanService({
        cipher,
        apiUrl: tpUrl,
        // Lo importado se envía al reloj si el usuario lo tiene activado.
        onChanged: (ctx) => garmin?.workoutsChanged(ctx, (m) => logTp(m)),
      })
    : undefined;


// Strava: solo con Garmin (es un aviso para sincronizarlo) y URL pública (webhook y OAuth).
const publicUrl = env.TRAINIQ_PUBLIC_URL?.replace(/\/$/, "");
const derive = (label: string) => createHmac("sha256", jwtSecret).update(label).digest("hex");
let logLater: (msg: string) => void = (m) => console.log(m);
const strava =
  garmin && publicUrl && env.TRAINIQ_STRAVA_CLIENT_ID && env.TRAINIQ_STRAVA_CLIENT_SECRET
    ? new StravaService({
        clientId: env.TRAINIQ_STRAVA_CLIENT_ID,
        clientSecret: env.TRAINIQ_STRAVA_CLIENT_SECRET,
        verifyToken: derive("strava-webhook").slice(0, 32),
        stateSecret: derive("strava-state"),
        onActivity: (userId) => garmin!.syncAfterEvent({ db, userId }, (m) => logLater(m)),
      })
    : undefined;

// Avisos push (Expo Push → APNs). TRAINIQ_PUSH=off los desactiva.
const push = env.TRAINIQ_PUSH === "off" ? undefined : new PushService({ log: (m) => console.log(m) });

// Correo diario (SMTP; en Pliksys, Resend con el dominio). Sin TRAINIQ_SMTP_HOST, desactivado.
const mail = env.TRAINIQ_SMTP_HOST
  ? new EmailService({
      smtp: { host: env.TRAINIQ_SMTP_HOST, port: Number(env.TRAINIQ_SMTP_PORT ?? 465), user: env.TRAINIQ_SMTP_USER, password: env.TRAINIQ_SMTP_PASSWORD },
      from: env.TRAINIQ_MAIL_FROM ?? "Trainiq <entrenos@pliksys.com>",
      publicUrl: publicUrl,
      log: (m) => console.log(m),
      tip: async (ctx, date) => (await ai.tryGenerate(ctx, "daily", date, 90_000))?.body ?? null,
    })
  : undefined;

const app = await buildApp({
  push,
  mail,
  ai,
  garmin,
  cerebro,
  trainerplan,
  strava,
  db,
  jwtSecret,
  allowSignup: env.TRAINIQ_ALLOW_SIGNUP === "true",
  webDir: env.TRAINIQ_WEB_DIR,
  corsOrigins: env.TRAINIQ_CORS_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean),
  logger: true,
  publicUrl: env.TRAINIQ_PUBLIC_URL,
});

const minutes = Number(env.TRAINIQ_GARMIN_SYNC_MINUTES ?? 10);
const tpMinutes = Number(env.TRAINIQ_TRAINERPLAN_SYNC_MINUTES ?? 30);
// Tras cada importación, las propuestas de Planificar que esperaban a que la entrenadora publicara.
const launchWaiting = () =>
  launchWaitingPlans(db, ai, {
    trainerplan,
    cerebro,
    log: (m) => app.log.warn(m),
    notify: push ? (ctx, msg) => push.sendToUser(ctx.db, ctx.userId, msg) : undefined,
  }).then((n) => n && app.log.info(`Planificar: ${n} propuesta(s) lanzadas al llegar TrainerPlan`));
const stopTp = trainerplan && tpMinutes > 0 ? startTrainerPlanScheduler(trainerplan, db, tpMinutes, (m) => app.log.info(m), launchWaiting) : () => {};
const stopPush = push ? startPushScheduler(push, db, (m) => app.log.info(m)) : () => {};
const stopMail = mail ? startEmailScheduler(mail, db, (m) => app.log.info(m)) : () => {};
const stopScheduler = garmin && minutes > 0 ? startGarminScheduler(garmin, db, minutes, (m) => app.log.info(m)) : () => {};

const stopNutrition = startNutritionScheduler(
  () => launchWeeklyPlans(db, ai, { log: (m) => app.log.warn(m), notify: push ? (ctx, msg) => push.sendToUser(ctx.db, ctx.userId, msg) : undefined }),
  (m) => app.log.warn(m),
);

const shutdown = async () => {
  stopNutrition();
  stopScheduler();
  stopTp();
  stopPush();
  stopMail();
  await app.close();
  await close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

logLater = (m) => app.log.info(m);
logTp = (m) => app.log.info(m);
await app.listen({ port: Number(env.PORT ?? 8080), host: env.HOST ?? "0.0.0.0" });

// La suscripción del webhook se crea (si falta) con el servidor ya escuchando: Strava la
// valida llamando a la URL pública. Durante un despliegue puede contestar aún el pod
// anterior, así que se reintenta unos minutos.
if (strava && publicUrl) {
  const callback = `${publicUrl}/api/strava/webhook`;
  void (async () => {
    for (let i = 0; i < 10; i++) {
      try {
        app.log.info(`Strava: suscripción ${await strava.ensureSubscription(callback)} (${callback})`);
        return;
      } catch (e) {
        app.log.warn(`Strava: ${e instanceof Error ? e.message : String(e)}; reintento en 30 s`);
        await new Promise((r) => setTimeout(r, 30_000).unref());
      }
    }
  })();
}
