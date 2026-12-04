import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { openDb } from "./db/client.js";
import { seedExercises } from "./services/exercises.js";

/**
 * Variables de entorno:
 * - DATABASE_URL: postgres://... (en el clúster, Secret de CloudNativePG). Por defecto,
 *   PostgreSQL embebido en ./data (solo desarrollo).
 * - TRAINIQ_JWT_SECRET: secreto de firma de sesiones (obligatorio en producción).
 * - TRAINIQ_ALLOW_SIGNUP: "true" para permitir registros tras el primer usuario.
 * - TRAINIQ_WEB_DIR: carpeta de la web compilada (en la imagen: /app/web).
 * - TRAINIQ_CORS_ORIGINS: orígenes permitidos separados por comas (desarrollo).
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

const app = await buildApp({
  db,
  jwtSecret,
  allowSignup: env.TRAINIQ_ALLOW_SIGNUP === "true",
  webDir: env.TRAINIQ_WEB_DIR,
  corsOrigins: env.TRAINIQ_CORS_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean),
  logger: true,
});

const shutdown = async () => {
  await app.close();
  await close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port: Number(env.PORT ?? 8080), host: env.HOST ?? "0.0.0.0" });
