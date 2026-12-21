import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { syncRuns } from "../db/schema.js";

/** Se guardan las últimas N sincronizaciones por usuario y servicio. */
export const SYNC_RUNS_KEPT = 20;

/** Apunta una sincronización de Garmin o TrainerPlan (sin romper la sincronización si falla). */
export async function recordSync(
  db: Db,
  userId: string,
  service: "garmin" | "trainerplan",
  r: { ok: boolean; summary?: string | null; error?: string | null; startedAt: number },
): Promise<void> {
  try {
    await db.insert(syncRuns).values({
      userId,
      service,
      ok: r.ok,
      summary: r.summary ?? null,
      error: r.error ? r.error.slice(0, 1000) : null,
      durationMs: Date.now() - r.startedAt,
    });
    const old = await db
      .select({ id: syncRuns.id })
      .from(syncRuns)
      .where(and(eq(syncRuns.userId, userId), eq(syncRuns.service, service)))
      .orderBy(desc(syncRuns.at))
      .offset(SYNC_RUNS_KEPT);
    if (old.length) await db.delete(syncRuns).where(inArray(syncRuns.id, old.map((o) => o.id)));
  } catch {
    // El historial es solo informativo.
  }
}

