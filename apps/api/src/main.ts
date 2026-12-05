import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { openDb } from "./db/client.js";
import { Cipher } from "./crypto.js";
import { seedExercises } from "./services/exercises.js";
import { GarminService, startGarminScheduler } from "./services/garmin.js";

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
 * - TRAINIQ_PUBLIC_URL: URL pública (https://trainiq.pliksys.com) para OAuth del MCP.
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

let garmin: GarminService | undefined;
if (env.TRAINIQ_GARMIN_BRIDGE_URL) {
  const secret = env.TRAINIQ_ENCRYPTION_SECRET ?? (production ? "" : "dev-encryption-no-usar-en-produccion-0123456789");
  if (secret.length < 32) {
    console.error("TRAINIQ_ENCRYPTION_SECRET (32+ caracteres) es obligatorio con TRAINIQ_GARMIN_BRIDGE_URL");
    process.exit(1);
  }
  garmin = new GarminService({ bridgeUrl: env.TRAINIQ_GARMIN_BRIDGE_URL, cipher: new Cipher(secret) });
}

const app = await buildApp({
  garmin,
  db,
  jwtSecret,
  allowSignup: env.TRAINIQ_ALLOW_SIGNUP === "true",
  webDir: env.TRAINIQ_WEB_DIR,
  corsOrigins: env.TRAINIQ_CORS_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean),
  logger: true,
  publicUrl: env.TRAINIQ_PUBLIC_URL,
});

const minutes = Number(env.TRAINIQ_GARMIN_SYNC_MINUTES ?? 10);
const stopScheduler = garmin && minutes > 0 ? startGarminScheduler(garmin, db, minutes, (m) => app.log.info(m)) : () => {};

const shutdown = async () => {
  stopScheduler();
  await app.close();
  await close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port: Number(env.PORT ?? 8080), host: env.HOST ?? "0.0.0.0" });
