import type { Db } from "../db/client.js";

/** Contexto de cada operación: base de datos y usuario autenticado. */
export interface Ctx {
  db: Db;
  userId: string;
}
