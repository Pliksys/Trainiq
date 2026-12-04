import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.js";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  db: Db;
  close(): Promise<void>;
}

/** Carpeta de migraciones SQL (generadas con `pnpm db:generate`). */
export function migrationsFolder(): string {
  if (process.env.TRAINIQ_MIGRATIONS_DIR) return process.env.TRAINIQ_MIGRATIONS_DIR;
  const here = path.dirname(fileURLToPath(import.meta.url));
  // src/db -> ../../drizzle ; dist (bundle) -> ./drizzle
  for (const candidate of [path.resolve(here, "../../drizzle"), path.resolve(here, "drizzle")]) {
    if (existsSync(path.join(candidate, "meta"))) return candidate;
  }
  throw new Error("No se encuentra la carpeta de migraciones");
}

/**
 * Abre la base de datos:
 * - `postgres://...`: PostgreSQL real (producción).
 * - `pglite:<carpeta>` o `pglite:memory`: PostgreSQL embebido (desarrollo y tests).
 */
export async function openDb(url: string): Promise<DbHandle> {
  if (url.startsWith("pglite:")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const target = url.slice("pglite:".length);
    if (target !== "memory") mkdirSync(target, { recursive: true });
    const client = new PGlite(target === "memory" ? undefined : target);
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: migrationsFolder() });
    return { db: db as unknown as Db, close: () => client.close() };
  }
  const { default: postgres } = await import("postgres");
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const client = postgres(url, { max: 10, onnotice: () => {} });
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: migrationsFolder() });
  return { db: db as unknown as Db, close: () => client.end() };
}
