import { registerJob, reportJob } from "./jobs.js";
import { recordSync } from "./syncLog.js";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { and, eq, gte, lte } from "drizzle-orm";
import { DEFAULT_TP_RULES, addDays, selectTpWorkouts, today as todayIn, tpKey, tpPlanSummary, tpToWorkout, type TpWorkout, type TrainerPlanRules } from "@trainiq/core";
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
 *
 * Habla con el endpoint MCP de TrainerPlan del atleta (`{apiUrl}/mcp/{clave}`, el mismo que
 * usa Claude) y solo llama a sus herramientas de lectura `get_me` y `list_workouts`.
 */

/** Clave de TrainerPlan (`tp_live_…`), sola o dentro de la URL del conector MCP. */
export function parseTpKey(input: string): string | null {
  const m = input.trim().match(/\btp_(?:live|test)_[A-Za-z0-9]{16,}\b/);
  return m ? m[0] : null;
}

/** Días que se miran: una semana atrás (para el cumplimiento) y cuatro por delante. */
const BACK_DAYS = 7;
const AHEAD_DAYS = 28;

export interface TrainerPlanOptions {
  cipher: Cipher;
  /** URL base de la API de TrainerPlan (https://api.trainerplan.co/api/v1). */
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

  /** Llama a una herramienta de lectura del MCP de TrainerPlan y devuelve su JSON. */
  private async call<T>(key: string, tool: "get_me" | "list_workouts", args: Record<string, unknown> = {}): Promise<T> {
    const url = new URL(`${this.opts.apiUrl.replace(/\/$/, "")}/mcp/${key}`);
    const client = new Client({ name: "trainiq", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(url, { fetch: this.fetcher });
    try {
      await client.connect(transport);
      const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 30_000 });
      const text = (r.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
      if (r.isError) throw new HttpError(502, `TrainerPlan: ${text.slice(0, 200) || "error"}`);
      return JSON.parse(text) as T;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      if (/\b(401|403|404)\b|unauthori[sz]ed|forbidden|invalid.*key/i.test(msg)) {
        throw new HttpError(400, "TrainerPlan rechaza la clave (revocada o no válida)");
      }
      if (/\b429\b/.test(msg)) throw new HttpError(429, "TrainerPlan pide esperar un poco");
      throw new HttpError(502, "No se puede contactar con TrainerPlan");
    } finally {
      await client.close().catch(() => {});
    }
  }

  async status(ctx: Ctx) {
    const [c] = await ctx.db.select().from(trainerplanConnections).where(eq(trainerplanConnections.userId, ctx.userId));
    if (!c) return null;
    const { keyEnc: _, userId: __, ...rest } = c;
    return rest;
  }

  /** Comprueba la clave, guarda la conexión e importa ya. */
  async connect(ctx: Ctx, key: string, rules?: TrainerPlanRules) {
    const k = parseTpKey(key);
    if (!k) throw badRequest("Pega la clave de TrainerPlan (tp_live_…) o la URL de su conector");
    const me = await this.call<{ athlete: { id: number; first_name?: string; last_name?: string } | null }>(k, "get_me");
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
    const startedAt = Date.now();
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
      const list = await this.call<{ data: TpWorkout[] }>(key, "list_workouts", { athlete_id: Number(conn.athleteId), from, to, include: "steps" });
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
      const parts = [result.created && `${result.created} nuevo${result.created === 1 ? "" : "s"}`, result.updated && `${result.updated} cambiado${result.updated === 1 ? "" : "s"}`, result.deleted && `${result.deleted} quitado${result.deleted === 1 ? "" : "s"}`].filter(Boolean);
      await recordSync(db, userId, "trainerplan", { ok: true, summary: parts.length ? parts.join(", ") : "sin cambios", startedAt });
      return result;
    } catch (e) {
      await db
        .update(trainerplanConnections)
        .set({ lastError: e instanceof Error ? e.message : String(e) })
        .where(eq(trainerplanConnections.userId, userId));
      await recordSync(db, userId, "trainerplan", { ok: false, error: e instanceof Error ? e.message : String(e), startedAt });
      throw e;
    }
  }

  /** Importa a todos los usuarios conectados (lo llama el planificador). */
  /**
   * Plan de la entrenadora entre dos fechas, todas las disciplinas (para el planificador).
   * null si no hay TrainerPlan conectado; [] si aún no ha publicado nada en esas fechas.
   */
  async planFor(ctx: Ctx, from: string, to: string) {
    const [conn] = await ctx.db.select().from(trainerplanConnections).where(eq(trainerplanConnections.userId, ctx.userId));
    if (!conn) return null;
    const key = this.opts.cipher.decrypt(conn.keyEnc, this.ctxKey(ctx.userId));
    const list = await this.call<{ data: TpWorkout[] }>(key, "list_workouts", { athlete_id: Number(conn.athleteId), from, to });
    return tpPlanSummary(list.data ?? [], conn.rules);
  }

  async syncAll(db: Db, log: (msg: string) => void): Promise<void> {
    const conns = await db.select({ userId: trainerplanConnections.userId }).from(trainerplanConnections);
    let errors = 0;
    let lastError: string | null = null;
    for (const c of conns) {
      try {
        const r = await this.sync({ db, userId: c.userId });
        if (r.created || r.updated || r.deleted) log(`TrainerPlan ${c.userId}: ${r.created} nuevos, ${r.updated} cambiados, ${r.deleted} quitados`);
      } catch (e) {
        errors++;
        lastError = e instanceof Error ? e.message : String(e);
        log(`TrainerPlan ${c.userId}: ${lastError}`);
      }
    }
    reportJob("trainerplan", { ok: errors === 0, result: `${conns.length} usuario${conns.length === 1 ? "" : "s"}${errors ? `, ${errors} con error` : ""}`, error: lastError });
  }
}

/** Importación periódica. Devuelve la función para pararla. */
export function startTrainerPlanScheduler(
  svc: TrainerPlanService,
  db: Db,
  minutes: number,
  log: (msg: string) => void,
  /** Después de cada importación (p. ej. lanzar las propuestas que esperaban a TrainerPlan). */
  after?: () => Promise<unknown>,
): () => void {
  registerJob("trainerplan", `cada ${minutes} min`);
  let busy = false;
  const t = setInterval(() => {
    if (busy) return;
    busy = true;
    void svc
      .syncAll(db, log)
      .then(() => after?.())
      .catch((e: unknown) => log(`TrainerPlan: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => {
        busy = false;
      });
  }, minutes * 60_000);
  t.unref?.();
  return () => clearInterval(t);
}
