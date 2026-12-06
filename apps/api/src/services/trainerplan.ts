import { createHash } from "node:crypto";
import { and, eq, gte, lte } from "drizzle-orm";
import { DEFAULT_TP_RULES, addDays, selectTpWorkouts, today as todayIn, tpKey, tpToWorkout, type TpWorkout, type TrainerPlanRules } from "@trainiq/core";
import type { Cipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import { trainerplanConnections, trainerplanWorkouts, workouts } from "../db/schema.js";
import { HttpError, badRequest } from "../errors.js";
import type { Ctx } from "./context.js";
import { getUser } from "./profile.js";
import * as workoutsSvc from "./workouts.js";

/**
 * Importación automática de TrainerPlan (la app donde la entrenadora crea los entrenos):
 * con la clave de la API del atleta, trae a Trainiq los entrenos que digan sus reglas
 * (p. ej. toda la carrera, la natación del viernes y la bici del sábado), los actualiza si
 * la entrenadora los cambia y los quita si los borra. Solo lee TrainerPlan.
 */

/** Días que se miran: una semana atrás (para el cumplimiento) y cuatro por delante. */
const BACK_DAYS = 7;
const AHEAD_DAYS = 28;

export interface TrainerPlanOptions {
  cipher: Cipher;
  /** URL base de la API REST de TrainerPlan. */
  apiUrl: string;
  fetch?: typeof fetch;
  /** Tras importar cambios (p. ej. para enviarlos al reloj). */
  onChanged?: (ctx: Ctx) => void;
}

export interface TrainerPlanSyncResult {
  created: number;
  updated: number;
  deleted: number;
  from: string;
  to: string;
}

export class TrainerPlanService {
  private readonly fetcher: typeof fetch;
  private readonly running = new Map<string, Promise<TrainerPlanSyncResult>>();

  constructor(private readonly opts: TrainerPlanOptions) {
    this.fetcher = opts.fetch ?? fetch;
  }

  private ctxKey = (userId: string) => `trainerplan:${userId}`;

  private async api<T>(key: string, path: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetcher(`${this.opts.apiUrl.replace(/\/$/, "")}${path}`, {
        headers: { authorization: `Bearer ${key}`, accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new HttpError(502, "No se puede contactar con TrainerPlan");
    }
    if (res.status === 401 || res.status === 403) throw new HttpError(400, "TrainerPlan rechaza la clave (caducada o sin permiso de lectura)");
    if (res.status === 429) throw new HttpError(429, "TrainerPlan pide esperar un poco");
    if (!res.ok) throw new HttpError(502, `TrainerPlan respondió ${res.status}`);
    return (await res.json()) as T;
  }

  async status(ctx: Ctx) {
    const [c] = await ctx.db.select().from(trainerplanConnections).where(eq(trainerplanConnections.userId, ctx.userId));
    if (!c) return null;
    const { keyEnc: _, userId: __, ...rest } = c;
    return rest;
  }

  /** Comprueba la clave, guarda la conexión e importa ya. */
  async connect(ctx: Ctx, key: string, rules?: TrainerPlanRules) {
    const k = key.trim();
    if (k.length < 10) throw badRequest("Clave de TrainerPlan no válida");
    const me = await this.api<{ athlete: { id: number; first_name?: string; last_name?: string } | null }>(k, "/me");
    if (!me.athlete) throw badRequest("La clave no es de un atleta de TrainerPlan");
    const row = {
      athleteId: String(me.athlete.id),
      athleteName: [me.athlete.first_name, me.athlete.last_name].filter(Boolean).join(" ") || null,
      keyEnc: this.opts.cipher.encrypt(k, this.ctxKey(ctx.userId)),
      rules: rules ?? DEFAULT_TP_RULES,
      connectedAt: new Date(),
      lastError: null,
    };
    await ctx.db.insert(trainerplanConnections).values({ userId: ctx.userId, ...row }).onConflictDoUpdate({ target: trainerplanConnections.userId, set: row });
    await this.sync(ctx).catch(() => {});
    return this.status(ctx);
  }

  async setRules(ctx: Ctx, rules: TrainerPlanRules) {
    const r = await ctx.db.update(trainerplanConnections).set({ rules }).where(eq(trainerplanConnections.userId, ctx.userId)).returning();
    if (!r.length) throw new HttpError(409, "Conecta TrainerPlan en Ajustes");
    await this.sync(ctx).catch(() => {});
    return this.status(ctx);
  }

  /** Desconecta. Los entrenos ya importados se quedan en Trainiq. */
  async disconnect(ctx: Ctx) {
    await ctx.db.delete(trainerplanWorkouts).where(eq(trainerplanWorkouts.userId, ctx.userId));
    await ctx.db.delete(trainerplanConnections).where(eq(trainerplanConnections.userId, ctx.userId));
  }

  /** Una importación a la vez por usuario. */
  sync(ctx: Ctx): Promise<TrainerPlanSyncResult> {
    const current = this.running.get(ctx.userId);
    if (current) return current;
    const job = this.doSync(ctx).finally(() => this.running.delete(ctx.userId));
    this.running.set(ctx.userId, job);
    return job;
  }

  private async doSync(ctx: Ctx): Promise<TrainerPlanSyncResult> {
    const { db, userId } = ctx;
    const [conn] = await db.select().from(trainerplanConnections).where(eq(trainerplanConnections.userId, userId));
    if (!conn) throw new HttpError(409, "Conecta TrainerPlan en Ajustes");
    const user = await getUser(ctx);
    const today = todayIn(user.timeZone);
    const from = addDays(today, -BACK_DAYS);
    const to = addDays(today, AHEAD_DAYS);
    const result: TrainerPlanSyncResult = { created: 0, updated: 0, deleted: 0, from, to };
    try {
      const key = this.opts.cipher.decrypt(conn.keyEnc, this.ctxKey(userId));
      const list = await this.api<{ data: TpWorkout[] }>(key, `/athletes/${conn.athleteId}/workouts?from=${from}&to=${to}&include=steps`);
      const wanted = selectTpWorkouts(list.data ?? [], conn.rules);
      const rows = await db
        .select()
        .from(trainerplanWorkouts)
        .where(and(eq(trainerplanWorkouts.userId, userId), gte(trainerplanWorkouts.date, from), lte(trainerplanWorkouts.date, to)));
      const byKey = new Map(rows.map((r) => [r.key, r]));
      const seen = new Set<string>();

      for (const tp of wanted) {
        const key = tpKey(tp);
        seen.add(key);
        const data = tpToWorkout(tp);
        const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0, 32);
        const row = byKey.get(key);
        if (row && !row.workoutId) continue; // el atleta lo borró en Trainiq: no se vuelve a crear
        if (row?.hash === hash) continue;
        const input = {
          date: data.date,
          sport: data.sport,
          title: data.title,
          description: data.description,
          structure: data.structure,
          plannedDurationS: data.plannedDurationS,
          plannedDistanceM: data.plannedDistanceM,
        };
        if (row?.workoutId) {
          await workoutsSvc.updateWorkout(ctx, row.workoutId, { ...input, description: input.description ?? "" });
          await db.update(trainerplanWorkouts).set({ hash, tpId: `${tp.type}:${tp.id}`, date: tp.date }).where(eq(trainerplanWorkouts.id, row.id));
          result.updated++;
        } else {
          const w = await workoutsSvc.createWorkout(ctx, input);
          await db.insert(trainerplanWorkouts).values({ userId, key, tpId: `${tp.type}:${tp.id}`, date: tp.date, workoutId: w.id, hash });
          result.created++;
        }
      }

      // Lo que la entrenadora quitó (o ya no cumple las reglas): fuera, si no está hecho.
      for (const row of rows) {
        if (seen.has(row.key)) continue;
        if (row.workoutId) {
          const [w] = await db.select({ activityId: workouts.activityId }).from(workouts).where(eq(workouts.id, row.workoutId));
          if (w?.activityId) continue; // ya hecho: se queda con su actividad
          if (w) await workoutsSvc.deleteWorkout(ctx, row.workoutId);
          result.deleted++;
        }
        await db.delete(trainerplanWorkouts).where(eq(trainerplanWorkouts.id, row.id));
      }

      await db.update(trainerplanConnections).set({ lastSyncAt: new Date(), lastError: null }).where(eq(trainerplanConnections.userId, userId));
      if (result.created || result.updated || result.deleted) this.opts.onChanged?.(ctx);
      return result;
    } catch (e) {
      await db
        .update(trainerplanConnections)
        .set({ lastError: e instanceof Error ? e.message : String(e) })
        .where(eq(trainerplanConnections.userId, userId));
      throw e;
    }
  }

  /** Importa a todos los usuarios conectados (lo llama el planificador). */
  async syncAll(db: Db, log: (msg: string) => void): Promise<void> {
    const conns = await db.select({ userId: trainerplanConnections.userId }).from(trainerplanConnections);
    for (const c of conns) {
      try {
        const r = await this.sync({ db, userId: c.userId });
        if (r.created || r.updated || r.deleted) log(`TrainerPlan ${c.userId}: ${r.created} nuevos, ${r.updated} cambiados, ${r.deleted} quitados`);
      } catch (e) {
        log(`TrainerPlan ${c.userId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
}

/** Importación periódica. Devuelve la función para pararla. */
export function startTrainerPlanScheduler(svc: TrainerPlanService, db: Db, minutes: number, log: (msg: string) => void): () => void {
  let busy = false;
  const t = setInterval(() => {
    if (busy) return;
    busy = true;
    void svc.syncAll(db, log).finally(() => {
      busy = false;
    });
  }, minutes * 60_000);
  t.unref?.();
  return () => clearInterval(t);
}
