import { registerJob, reportJob } from "./jobs.js";
import { recordSync } from "./syncLog.js";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { addDays, garminDoneSets, garminSupports, garminSupportsStrength, thresholdFamily, toGarminStrengthWorkout, toGarminWorkout, today as todayIn, type GarminExerciseInfo, type Sport, type StrengthResult, type StrengthWorkout } from "@trainiq/core";
import type { Cipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import { activities, activityStreams, activityZoneTimes, dailyMetrics, deletedActivities, exercises, garminConnections, garminUploads, garminWorkouts, workouts } from "../db/schema.js";
import { HttpError, badRequest } from "../errors.js";
import type { DailyMetricsDetails, DailyMetricsSeries, GarminFitness, GarminHrThresholds } from "@trainiq/core";
import { localDate, refreshFromFit, saveParsedActivity, type Activity } from "./activities.js";
import { applyAutoThresholds } from "./performance.js";
import type { Ctx } from "./context.js";
import { FIT_VERSION, mapFitSport, parseFit } from "./fit.js";
import { encodeStrengthFit } from "./fitStrength.js";
import { getUser, thresholdsOf } from "./profile.js";

/**
 * Sincronización con Garmin Connect (vía no oficial, como MapRide).
 *
 * Trainiq no habla con Garmin directamente: lo hace el puente `apps/garmin-bridge`
 * (sidecar Python con la librería `garminconnect`). Aquí se guardan los tokens
 * cifrados, se decide qué importar y se reutiliza la importación de .fit.
 */

export interface GarminOptions {
  bridgeUrl: string;
  cipher: Cipher;
  /** Días hacia atrás en la primera sincronización. */
  initialDays?: number;
  fetch?: typeof fetch;
  /**
   * Actividades nuevas importadas sin que el usuario lo pidiera (aviso de Strava o pasada
   * periódica): para avisarle en el móvil de que ya están.
   */
  onBackgroundImport?: (ctx: Ctx, activities: Activity[]) => void | Promise<void>;
}

const MFA_TTL_MS = 10 * 60_000;
/** Al sincronizar se vuelve a mirar desde 2 días antes de la última vez (subidas tardías). */
const OVERLAP_DAYS = 2;

interface BridgeActivity {
  activityId: number;
  name: string | null;
  type: string | null;
  startTimeGMT: string | null;
  /** Duración en segundos. */
  duration?: number | null;
  avgHr?: number | null;
  manual: boolean;
}

/** Las métricas de hoy y ayer (sueño, Body Battery, VFC…) se piden enteras cada 2 horas. */
const WELLNESS_EVERY_MS = 2 * 3600_000;
/** Las de hoy se van completando durante el día: se vuelven a pedir cada 30 min. */
const WELLNESS_TODAY_EVERY_MS = 30 * 60_000;
/**
 * Por la mañana, mientras Garmin no tenga la noche (el reloj la sube al despertarse), se
 * vuelven a pedir en cada sincronización (cada 10 min) con este margen mínimo.
 */
const WELLNESS_MORNING_EVERY_MS = 8 * 60_000;
/** Hasta qué hora local se insiste en que llegue la noche. */
const WELLNESS_MORNING_UNTIL_HOUR = 14;
/** Días (desde hoy) cuyos entrenos se envían al calendario de Garmin. */
export const PUSH_DAYS = 14;
/** Tras editar un entreno, se espera esto antes de enviar (agrupa varios cambios). */
const PUSH_DEBOUNCE_MS = 4000;

/**
 * Lo que se espera desde que se completa una sesión de fuerza en Trainiq hasta subirla a
 * Garmin: si se grabó también con el reloj, da tiempo a que llegue esa (con pulso).
 */
export const UPLOAD_WAIT_MS = 60 * 60_000;
/** Intentos de subida de una sesión antes de dejarla. */
const UPLOAD_MAX_ATTEMPTS = 5;

type UploadRow = typeof garminUploads.$inferSelect;
const startOf = (a: BridgeActivity) => (a.startTimeGMT ? new Date(`${a.startTimeGMT.replace(" ", "T")}Z`) : null);

/** ¿Es esta actividad de Garmin una que subió Trainiq? Por id o, si Garmin no lo dio, por el inicio exacto y sin pulso. */
function isOwnUpload(a: BridgeActivity, u: UploadRow): boolean {
  if (u.garminActivityId) return u.garminActivityId === String(a.activityId);
  return a.avgHr == null && sportFromGarminType(a.type) === "strength" && startOf(a)?.getTime() === u.startTime.getTime();
}

/** ¿Se grabó con el reloj, aunque no empezara a la vez o fuera como otro deporte? Más de media sesión en común. */
function recordedIn(list: BridgeActivity[], activity: Pick<Activity, "startTime" | "durationS">): boolean {
  const begin = activity.startTime.getTime();
  const end = begin + activity.durationS * 1000;
  return list.some((a) => {
    const s = startOf(a)?.getTime();
    if (s == null) return false;
    return Math.min(end, s + (a.duration ?? 0) * 1000) - Math.max(begin, s) > (end - begin) / 2;
  });
}

/**
 * Una sesión de fuerza y Garmin. pending: se puede enviar; uploaded: la subió Trainiq; watch:
 * está la del reloj; unavailable: no se puede (sin Garmin o no se hizo en Trainiq).
 */
export interface GarminSessionStatus {
  state: "pending" | "uploaded" | "watch" | "unavailable";
  uploadedAt: string | null;
}

export interface WorkoutsPushResult {
  pushed: number;
  deleted: number;
  failed: number;
  errors: string[];
}
/** Al abrir Inicio, los datos de hoy se vuelven a pedir si tienen más de esto. */
const WELLNESS_OPEN_EVERY_MS = 5 * 60_000;
/** Días de métricas que trae la importación de histórico (5 llamadas a Garmin por día). */
const WELLNESS_BACKFILL_DAYS = 60;
/** Actividades antiguas que se releen en cada sincronización normal (temperatura, bajada…). */
const REFRESH_PER_SYNC = 10;

interface BridgeWellnessDay {
  date: string;
  sleepSeconds: number | null;
  deepSleepSeconds: number | null;
  lightSleepSeconds: number | null;
  remSleepSeconds: number | null;
  awakeSleepSeconds: number | null;
  sleepScore: number | null;
  sleepStartLocal: number | null;
  sleepEndLocal: number | null;
  bodyBatteryHigh: number | null;
  bodyBatteryLow: number | null;
  restingHr: number | null;
  hrvLastNight: number | null;
  hrvWeeklyAvg: number | null;
  hrvStatus: string | null;
  details?: DailyMetricsDetails | null;
  series?: DailyMetricsSeries | null;
}

/**
 * Cuántos días de métricas pedir a Garmin en una sincronización normal: 2 (hoy y ayer)
 * cada 2 horas; solo hoy cada 30 min; y por la mañana, mientras falte la noche de hoy,
 * en cada sincronización. `todayAt` es cuándo se guardó hoy por última vez. `todayEveryMs`
 * cambia los 30 min (al abrir la web o la app se piden antes).
 */
export function wellnessDaysDue(p: { now: number; lastFullAt: number | null; todayAt: number | null; todayHasSleep: boolean; localHour: number; todayEveryMs?: number }): number {
  if (p.now - (p.lastFullAt ?? 0) > WELLNESS_EVERY_MS) return 2;
  const age = p.now - (p.todayAt ?? p.lastFullAt ?? 0);
  const morning = !p.todayHasSleep && p.localHour < WELLNESS_MORNING_UNTIL_HOUR;
  return age > Math.min(morning ? WELLNESS_MORNING_EVERY_MS : WELLNESS_TODAY_EVERY_MS, p.todayEveryMs ?? Infinity) ? 1 : 0;
}

/** Hora local (0-23) de un instante en una zona horaria. */
function hourIn(d: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(d));
}

/** «HH:MM» de un instante de Garmin en hora local (ms desde 1970 «como si fuera UTC»). */
const localClock = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString().slice(11, 16));
const int = (v: number | null) => (v == null ? null : Math.round(v));

interface SyncOpts {
  days?: number;
  /** Días de métricas diarias a pedir (por defecto, hoy y ayer si toca). */
  wellnessDays?: number;
  /** Cada cuánto volver a pedir los datos de hoy (por defecto, 30 min). */
  todayEveryMs?: number;
  /**
   * Volver a leer las ya importadas: las de un lector anterior y las carreras sin potencia
   * (por si la traen en Connect IQ). Sin esto, solo unas pocas antiguas por sincronización.
   */
  refreshPower?: boolean;
  onProgress?: (p: { total: number; done: number; imported: number; refreshed: number; failed: number }) => void;
}

/** Resultado de la sincronización al abrir la app o la web (`ran: false` si no tocaba). */
export interface AutoSyncResult {
  ran: boolean;
  imported: number;
  failed: number;
  /** Las actividades nuevas (para el aviso). */
  activities?: Activity[];
}

/** Al abrir la app o la web solo se vuelve a mirar Garmin si la última vez fue hace más de esto. */
export const AUTO_SYNC_MIN_AGE_MS = 2 * 60_000;

/** Importación de histórico en segundo plano (más que el tiempo máximo de una petición). */
export interface Backfill {
  running: boolean;
  days: number;
  startedAt: string;
  finishedAt: string | null;
  /** Actividades en Garmin en el rango y cuántas se han revisado. */
  total: number | null;
  done: number;
  imported: number;
  /** Carreras ya importadas a las que se les ha recuperado la potencia. */
  refreshed: number;
  failed: number;
  error: string | null;
}

export interface SyncResult {
  imported: number;
  skipped: number;
  failed: number;
  /** Carreras ya importadas a las que se les ha recuperado la potencia (Stryd por Connect IQ). */
  refreshed?: number;
  /** Sesiones registradas en la app completadas con los datos del reloj (pulso, calorías). */
  merged?: number;
  /** Días con métricas diarias guardadas (sueño, Body Battery, VFC). */
  wellnessDays?: number;
  /** Entrenos enviados al calendario de Garmin. */
  workouts?: WorkoutsPushResult;
  /** Sesiones de fuerza y movilidad hechas en Trainiq y subidas a Garmin. */
  uploaded?: number;
  /** Actividades nuevas importadas en esta pasada. */
  newActivities?: Activity[];
  from: string;
  to: string;
  errors: string[];
}

/** Deportes en que la sesión registrada en la app se completa con la del reloj. */
const MERGE_SPORTS = new Set<Sport>(["strength", "mobility"]);

/** Tipos de Garmin (typeKey) a deportes de Trainiq, para filtrar duplicados. */
function sportFromGarminType(type: string | null): Sport {
  const t = type ?? "";
  if (t.includes("running") || t === "treadmill_running") return "run";
  if (t.includes("cycling") || t.includes("biking")) return t.includes("mountain") ? "mtb" : "bike";
  if (t.includes("swimming")) return "swim";
  if (t.includes("strength")) return "strength";
  if (t.includes("walking")) return "walk";
  if (t.includes("hiking")) return "hike";
  if (t.includes("rowing")) return "row";
  if (t.includes("ski")) return "ski";
  if (t.includes("yoga") || t.includes("pilates") || t.includes("mobility")) return "mobility";
  return mapFitSport(t, null);
}

export class GarminService {
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly backfills = new Map<string, Backfill>();
  private readonly pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly fetcher: typeof fetch;

  constructor(private readonly opts: GarminOptions) {
    this.fetcher = opts.fetch ?? fetch;
  }

  private async bridge<T>(path: string, body: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetcher(this.opts.bridgeUrl.replace(/\/$/, "") + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new HttpError(502, "El puente de Garmin no responde");
    }
    const data = (await res.json().catch(() => ({}))) as T & { code?: string; message?: string };
    if (!res.ok) {
      const err = new HttpError(res.status === 401 ? 401 : res.status === 429 ? 429 : 502, data.message ?? "Error de Garmin");
      (err as HttpError & { code?: string }).code = data.code;
      throw err;
    }
    return data;
  }

  /** Una sincronización a la vez por usuario. */
  private exclusive<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(userId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.locks.set(userId, next);
    next
      .finally(() => {
        if (this.locks.get(userId) === next) this.locks.delete(userId);
      })
      .catch(() => {}); // el error lo recibe quien llamó; aquí solo se limpia

    return next;
  }

  private ctxKey = (userId: string) => `garmin:${userId}`;

  async status(ctx: Ctx) {
    const [c] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    if (!c) return { connected: false as const };
    const { tokensEnc: _, userId: __, ...rest } = c;
    const today = todayIn((await getUser(ctx)).timeZone);
    const pushed = await ctx.db
      .select({ id: garminWorkouts.id })
      .from(garminWorkouts)
      .where(and(eq(garminWorkouts.userId, ctx.userId), gte(garminWorkouts.date, today)));
    const uploaded = await ctx.db
      .select({ id: garminUploads.id })
      .from(garminUploads)
      .where(and(eq(garminUploads.userId, ctx.userId), isNotNull(garminUploads.uploadedAt)));
    return { connected: true as const, ...rest, pushedWorkouts: pushed.length, uploadedActivities: uploaded.length, backfill: this.backfills.get(ctx.userId) ?? null };
  }

  private async saveTokens(db: Db, userId: string, tokens: string, displayName?: string | null) {
    const tokensEnc = this.opts.cipher.encrypt(tokens, this.ctxKey(userId));
    await db
      .insert(garminConnections)
      .values({ userId, tokensEnc, displayName: displayName ?? null })
      .onConflictDoUpdate({
        target: garminConnections.userId,
        set: { tokensEnc, status: "connected", lastError: null, ...(displayName !== undefined ? { displayName } : {}) },
      });
  }

  /** Inicia sesión. Si Garmin pide código, devuelve `mfaSession` (estado cifrado, sin guardar nada). */
  async connect(ctx: Ctx, email: string, password: string) {
    const r = await this.bridge<{ status: "connected"; tokens: string; displayName: string | null } | { status: "mfa_required"; state: unknown }>(
      "/login",
      { email, password },
    );
    if (r.status === "mfa_required") {
      const payload = JSON.stringify({ email, state: r.state, exp: Date.now() + MFA_TTL_MS });
      return { status: "mfa_required" as const, mfaSession: this.opts.cipher.encrypt(payload, `garmin-mfa:${ctx.userId}`) };
    }
    await this.saveTokens(ctx.db, ctx.userId, r.tokens, r.displayName);
    return { status: "connected" as const, displayName: r.displayName };
  }

  async finishMfa(ctx: Ctx, mfaSession: string, code: string) {
    let pending: { email: string; state: unknown; exp: number };
    try {
      pending = JSON.parse(this.opts.cipher.decrypt(mfaSession, `garmin-mfa:${ctx.userId}`));
    } catch {
      throw badRequest("Sesión de verificación no válida: vuelve a empezar");
    }
    if (pending.exp < Date.now()) throw badRequest("El código ha caducado: vuelve a empezar");
    const r = await this.bridge<{ tokens: string; displayName: string | null }>("/login/mfa", {
      email: pending.email,
      state: pending.state,
      code,
    });
    await this.saveTokens(ctx.db, ctx.userId, r.tokens, r.displayName);
    return { status: "connected" as const, displayName: r.displayName };
  }

  async disconnect(ctx: Ctx) {
    await ctx.db.delete(garminConnections).where(eq(garminConnections.userId, ctx.userId));
  }

  /** ¿Ya hay una actividad de ese momento (p. ej. el mismo .fit subido a mano)? */
  /**
   * true si ya está (o se borró a mano); `{ mergeInto }` si es la misma sesión que el atleta
   * registró en la app de Trainiq (manual, mismo deporte, empieza a ±2 min): entonces no se
   * duplica, se completa esa con los datos del reloj (pulso, calorías).
   */
  private async alreadyHave(ctx: Ctx, garminId: string, start: Date | null, sport: Sport): Promise<boolean | { mergeInto: string }> {
    const [same] = await ctx.db
      .select({ id: activities.id })
      .from(activities)
      .where(and(eq(activities.userId, ctx.userId), inArray(activities.source, ["garmin", "manual"]), eq(activities.externalId, garminId)));
    if (same) return true;
    // Borrada a mano en Trainiq: no se vuelve a importar.
    const [gone] = await ctx.db
      .select({ id: deletedActivities.externalId })
      .from(deletedActivities)
      .where(and(eq(deletedActivities.userId, ctx.userId), eq(deletedActivities.source, "garmin"), eq(deletedActivities.externalId, garminId)));
    if (gone) return true;
    if (!start) return false;
    const near = await ctx.db
      .select({ id: activities.id, sport: activities.sport, source: activities.source, externalId: activities.externalId })
      .from(activities)
      .where(
        and(
          eq(activities.userId, ctx.userId),
          gte(activities.startTime, new Date(start.getTime() - 120_000)),
          lte(activities.startTime, new Date(start.getTime() + 120_000)),
        ),
      );
    const fam = thresholdFamily(sport);
    const match = near.filter((a) => a.sport === sport || (fam !== "none" && thresholdFamily(a.sport) === fam));
    // Solo fuerza y movilidad: en resistencia lo del reloj (vueltas, ritmo, potencia) es mucho más.
    const manual = MERGE_SPORTS.has(sport) ? match.find((a) => a.source === "manual" && !a.externalId && MERGE_SPORTS.has(a.sport)) : undefined;
    if (manual) return { mergeInto: manual.id };
    return match.length > 0;
  }

  /**
   * Completa una sesión registrada en la app con la del reloj: pulso medio y máximo,
   * calorías y series (para la gráfica). Se quedan el título, la duración, el RPE, el TSS,
   * las notas, lo hecho de cada ejercicio y el entreno vinculado. Guarda el id de Garmin
   * para no volver a importarla.
   */
  private async mergeIntoManual(ctx: Ctx, activityId: string, garminId: string, tokens: string, keep: (fresh: string | null) => Promise<void>): Promise<void> {
    const file = await this.bridge<{ fit: string; tokens: string | null }>(`/activities/${garminId}/fit`, { tokens });
    await keep(file.tokens);
    const parsed = parseFit(new Uint8Array(Buffer.from(file.fit, "base64")));
    await ctx.db
      .update(activities)
      .set({ externalId: garminId, avgHr: parsed.avgHr, maxHr: parsed.maxHr, calories: parsed.calories })
      .where(and(eq(activities.id, activityId), eq(activities.userId, ctx.userId)));
    await ctx.db
      .insert(activityStreams)
      .values({ activityId, data: parsed.streams })
      .onConflictDoUpdate({ target: activityStreams.activityId, set: { data: parsed.streams } });
    // Series nuevas: el tiempo en zonas guardado ya no vale.
    await ctx.db.delete(activityZoneTimes).where(eq(activityZoneTimes.activityId, activityId));
  }

  /**
   * La sesión se había subido a Garmin sin pulso y ahora ha llegado la del reloj: se quita de
   * Garmin la que subió Trainiq (y solo esa) para que no quede dos veces.
   */
  private async removeUpload(ctx: Ctx, activityId: string, watchId: string, tokens: string, keep: (fresh: string | null) => Promise<void>, result: SyncResult): Promise<void> {
    const [u] = await ctx.db
      .select()
      .from(garminUploads)
      .where(and(eq(garminUploads.userId, ctx.userId), eq(garminUploads.activityId, activityId)));
    if (!u?.garminActivityId || u.garminActivityId === watchId) return;
    try {
      const r = await this.bridge<{ tokens: string | null }>(`/activities/${u.garminActivityId}/delete`, { tokens });
      await keep(r.tokens);
    } catch (e) {
      if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
      result.errors.push(`Quitar de Garmin la sesión repetida: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Sube a Garmin, como actividad de Fuerza, las sesiones de fuerza y movilidad completadas en
   * el modo entreno de Trainiq que no se grabaron con el reloj. `list` son las actividades de
   * Garmin recién pedidas (desde `from`): si alguna coincide en el tiempo, no se sube.
   */
  private async uploadSessions(
    ctx: Ctx,
    p: { since: Date; from: string; list: BridgeActivity[] },
    tokens: string,
    keep: (fresh: string | null) => Promise<void>,
    result: SyncResult,
  ): Promise<void> {
    const { db, userId } = ctx;
    const rows = await db
      .select({ activity: activities, strength: workouts.strength, result: workouts.strengthResult, upload: garminUploads })
      .from(activities)
      .innerJoin(workouts, eq(workouts.activityId, activities.id))
      .leftJoin(garminUploads, eq(garminUploads.activityId, activities.id))
      .where(
        and(
          eq(activities.userId, userId),
          eq(activities.source, "manual"),
          isNull(activities.externalId),
          inArray(activities.sport, [...MERGE_SPORTS]),
          gte(activities.startTime, p.since),
          gte(activities.date, p.from),
          lte(activities.createdAt, new Date(Date.now() - UPLOAD_WAIT_MS)),
          isNotNull(workouts.strengthResult),
          isNull(garminUploads.uploadedAt),
        ),
      );
    const errors: string[] = [];
    let current = tokens;
    for (const { activity, strength, result: done, upload } of rows) {
      if (!strength || !done || (upload?.attempts ?? 0) >= UPLOAD_MAX_ATTEMPTS) continue;
      if (recordedIn(p.list, activity)) continue;
      try {
        current = await this.uploadOne(ctx, { activity, strength, result: done, attempts: upload?.attempts ?? 0 }, current, keep);
        result.uploaded = (result.uploaded ?? 0) + 1;
      } catch (e) {
        if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
        errors.push(`${activity.title ?? "Fuerza"} (${activity.date}): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    result.errors.push(...errors.map((e) => `Subir a Garmin: ${e}`));
    if (errors.length || result.uploaded) {
      await db
        .update(garminConnections)
        .set({ activitiesError: errors.length ? errors.slice(0, 3).join("; ") : null })
        .where(eq(garminConnections.userId, userId));
    }
  }

  /**
   * Pone el título de Trainiq a una sesión subida cuyo id no dio Garmin al subirla (lo normal: la
   * procesa después y la deja como «Entreno de fuerza»). Si falla, se queda con ese nombre.
   */
  private async nameUpload(ctx: Ctx, upload: UploadRow, garminId: string, tokens: string, keep: (fresh: string | null) => Promise<void>): Promise<void> {
    if (!upload.activityId) return;
    const [a] = await ctx.db
      .select({ title: activities.title })
      .from(activities)
      .where(and(eq(activities.id, upload.activityId), eq(activities.userId, ctx.userId)));
    if (!a?.title) return;
    try {
      const r = await this.bridge<{ tokens: string | null }>(`/activities/${garminId}/name`, { tokens, name: a.title });
      await keep(r.tokens);
    } catch (e) {
      if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
    }
  }

  /** Sube una sesión y la apunta en `garmin_uploads`. Devuelve los tokens que hay que usar después. */
  private async uploadOne(
    ctx: Ctx,
    s: { activity: Activity; strength: StrengthWorkout; result: StrengthResult; attempts: number },
    tokens: string,
    keep: (fresh: string | null) => Promise<void>,
  ): Promise<string> {
    const { activity } = s;
    const startTime = new Date(Math.floor(activity.startTime.getTime() / 1000) * 1000);
    const ids = [...new Set((s.result.workout ?? s.strength).blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)))];
    const sets = garminDoneSets(s.strength, s.result, activity.durationS, await this.exerciseInfo(ctx, ids));
    const fit = encodeStrengthFit({ startTime, durationS: activity.durationS, sets });
    // Se apunta antes de subir: si se corta a medias, la siguiente pasada la reconoce por el inicio.
    const attempts = s.attempts + 1;
    await ctx.db
      .insert(garminUploads)
      .values({ userId: ctx.userId, activityId: activity.id, startTime, attempts })
      .onConflictDoUpdate({ target: garminUploads.activityId, set: { startTime, attempts } });
    const r = await this.bridge<{ activityId: number | null; tokens: string | null }>("/activities/upload", {
      tokens,
      fit: Buffer.from(fit).toString("base64"),
      name: activity.title ?? "Fuerza",
    });
    await keep(r.tokens);
    await ctx.db
      .update(garminUploads)
      .set({ uploadedAt: new Date(), garminActivityId: r.activityId != null ? String(r.activityId) : null })
      .where(eq(garminUploads.activityId, activity.id));
    return r.tokens ?? tokens;
  }

  /** La sesión hecha de un entreno, con lo que se haya subido de ella a Garmin. */
  private async sessionOf(ctx: Ctx, workoutId: string) {
    const [row] = await ctx.db
      .select({ activity: activities, strength: workouts.strength, result: workouts.strengthResult, upload: garminUploads })
      .from(workouts)
      .innerJoin(activities, eq(workouts.activityId, activities.id))
      .leftJoin(garminUploads, eq(garminUploads.activityId, activities.id))
      .where(and(eq(workouts.id, workoutId), eq(workouts.userId, ctx.userId), eq(activities.userId, ctx.userId)));
    return row;
  }

  /** ¿Está en Garmin la sesión de fuerza de un entreno? Para el botón «Enviar a Garmin». */
  async sessionStatus(ctx: Ctx, workoutId: string): Promise<GarminSessionStatus> {
    const [conn] = await ctx.db.select({ status: garminConnections.status }).from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    const row = await this.sessionOf(ctx, workoutId);
    const none = { state: "unavailable" as const, uploadedAt: null };
    if (!row?.strength || !row.result || row.activity.source !== "manual" || !MERGE_SPORTS.has(row.activity.sport)) return none;
    if (row.activity.externalId) return { state: "watch", uploadedAt: null };
    if (row.upload?.uploadedAt) return { state: "uploaded", uploadedAt: row.upload.uploadedAt.toISOString() };
    return conn?.status === "connected" ? { state: "pending", uploadedAt: null } : none;
  }

  /**
   * Sube ya a Garmin la sesión completada de un entreno, sea de cuando sea y sin esperar a la
   * del reloj (botón «Enviar a Garmin»). No depende de que la subida automática esté activada.
   */
  uploadSession(ctx: Ctx, workoutId: string): Promise<GarminSessionStatus> {
    return this.exclusive(ctx.userId, async () => {
      const status = await this.sessionStatus(ctx, workoutId);
      if (status.state === "uploaded" || status.state === "watch") return status;
      const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
      if (!conn) throw new HttpError(409, "Conecta tu cuenta de Garmin en Ajustes");
      if (conn.status === "reauth") throw new HttpError(409, "La sesión de Garmin caducó: vuelve a conectarla en Ajustes");
      const row = await this.sessionOf(ctx, workoutId);
      if (status.state !== "pending" || !row?.strength || !row.result) throw badRequest("Solo se envían las sesiones de fuerza o movilidad completadas en Trainiq");
      let tokens = this.opts.cipher.decrypt(conn.tokensEnc, this.ctxKey(ctx.userId));
      const keep = async (fresh: string | null) => {
        if (fresh && fresh !== tokens) {
          tokens = fresh;
          await this.saveTokens(ctx.db, ctx.userId, tokens);
        }
      };
      try {
        const { activity, upload } = row;
        const list = await this.bridge<{ activities: BridgeActivity[]; tokens: string | null }>("/activities", {
          tokens,
          start: addDays(activity.date, -1),
          end: addDays(activity.date, 1),
        });
        await keep(list.tokens);
        // Un envío anterior que se cortó pero sí llegó.
        const own = upload && list.activities.find((a) => isOwnUpload(a, upload));
        if (own) {
          await ctx.db.update(garminUploads).set({ uploadedAt: new Date(), garminActivityId: String(own.activityId) }).where(eq(garminUploads.id, upload.id));
          await this.nameUpload(ctx, upload, String(own.activityId), tokens, keep);
        } else {
          if (recordedIn(list.activities, activity)) throw new HttpError(409, "Ya hay en Garmin una actividad de esa hora, grabada con el reloj");
          await this.uploadOne(ctx, { activity, strength: row.strength, result: row.result, attempts: upload?.attempts ?? 0 }, tokens, keep);
        }
        return await this.sessionStatus(ctx, workoutId);
      } catch (e) {
        if (e instanceof HttpError && e.statusCode === 401) {
          await ctx.db.update(garminConnections).set({ status: "reauth" as const, lastError: e.message }).where(eq(garminConnections.userId, ctx.userId));
          throw new HttpError(409, "La sesión de Garmin caducó: vuelve a conectarla en Ajustes");
        }
        throw e;
      }
    });
  }

  /** Ejercicio de Garmin y categoría de cada ejercicio (del catálogo o propio del usuario). */
  private async exerciseInfo(ctx: Ctx, ids: string[]): Promise<Record<string, GarminExerciseInfo>> {
    if (!ids.length) return {};
    const rows = await ctx.db
      .select({ id: exercises.id, ownerId: exercises.ownerId, category: exercises.category, garmin: exercises.garmin })
      .from(exercises)
      .where(inArray(exercises.id, ids));
    return Object.fromEntries(rows.filter((e) => e.ownerId == null || e.ownerId === ctx.userId).map((e) => [e.id, { category: e.category, garmin: e.garmin }]));
  }

  /**
   * Pide a Garmin las métricas de los últimos `n` días (hasta `today`) y las guarda. Con
   * más de un día cuenta como pasada completa (`lastWellnessAt`).
   */
  private async fetchWellness(ctx: Ctx, tokens: string, keep: (fresh: string | null) => Promise<void>, today: string, n: number): Promise<number> {
    const dates = Array.from({ length: n }, (_, i) => addDays(today, -i));
    let saved = 0;
    for (let i = 0; i < dates.length; i += 31) {
      const r = await this.bridge<{ days: BridgeWellnessDay[]; tokens: string | null }>("/wellness", { tokens, dates: dates.slice(i, i + 31) });
      await keep(r.tokens);
      for (const d of r.days) {
        const row = {
          sleepSeconds: int(d.sleepSeconds),
          deepSleepSeconds: int(d.deepSleepSeconds),
          lightSleepSeconds: int(d.lightSleepSeconds),
          remSleepSeconds: int(d.remSleepSeconds),
          awakeSleepSeconds: int(d.awakeSleepSeconds),
          sleepScore: int(d.sleepScore),
          sleepStart: localClock(d.sleepStartLocal),
          sleepEnd: localClock(d.sleepEndLocal),
          bodyBatteryHigh: int(d.bodyBatteryHigh),
          bodyBatteryLow: int(d.bodyBatteryLow),
          restingHr: int(d.restingHr),
          hrvLastNight: d.hrvLastNight,
          hrvWeeklyAvg: d.hrvWeeklyAvg,
          hrvStatus: d.hrvStatus,
          details: d.details && Object.keys(d.details).length ? d.details : null,
          series: d.series && Object.keys(d.series).length ? d.series : null,
        };
        // Un día sin nada (reloj sin llevar) no se guarda.
        if (Object.values(row).every((v) => v == null)) continue;
        await ctx.db
          .insert(dailyMetrics)
          .values({ userId: ctx.userId, date: d.date, ...row })
          .onConflictDoUpdate({ target: [dailyMetrics.userId, dailyMetrics.date], set: { ...row, updatedAt: new Date() } });
        saved++;
      }
    }
    if (n > 1) await ctx.db.update(garminConnections).set({ lastWellnessAt: new Date() }).where(eq(garminConnections.userId, ctx.userId));
    return saved;
  }

  /**
   * Vuelve a bajar el .fit de una actividad ya importada de Garmin y la relee si se importó
   * con un lector anterior (temperatura, bajada…) o, en el histórico, si es una carrera sin
   * potencia (por si la trae Stryd en un campo de Connect IQ). Devuelve si la ha releído.
   */
  private async refreshOf(ctx: Ctx, garminId: string, tokens: string, keep: (fresh: string | null) => Promise<void>, powerToo: boolean): Promise<boolean> {
    const [a] = await ctx.db
      .select({ id: activities.id, sport: activities.sport, avgPower: activities.avgPower, fitVersion: activities.fitVersion })
      .from(activities)
      .where(and(eq(activities.userId, ctx.userId), eq(activities.source, "garmin"), eq(activities.externalId, garminId)));
    if (!a) return false;
    const outdated = a.fitVersion < FIT_VERSION;
    const noPower = powerToo && a.sport === "run" && a.avgPower == null;
    if (!outdated && !noPower) return false;
    const file = await this.bridge<{ fit: string; tokens: string | null }>(`/activities/${garminId}/fit`, { tokens });
    await keep(file.tokens);
    const parsed = parseFit(new Uint8Array(Buffer.from(file.fit, "base64")));
    if (!outdated && !parsed.streams.power?.some((v) => v != null)) return false;
    return refreshFromFit(ctx, a.id, parsed);
  }

  /** Relee unas pocas actividades importadas con un lector anterior, de la más reciente hacia atrás. */
  private async refreshOutdated(ctx: Ctx, tokens: string, keep: (fresh: string | null) => Promise<void>, limit: number): Promise<number> {
    const old = await ctx.db
      .select({ externalId: activities.externalId })
      .from(activities)
      .where(and(eq(activities.userId, ctx.userId), eq(activities.source, "garmin"), lt(activities.fitVersion, FIT_VERSION)))
      .orderBy(desc(activities.startTime))
      .limit(limit);
    let n = 0;
    for (const a of old) {
      if (!a.externalId) continue;
      try {
        if (await this.refreshOf(ctx, a.externalId, tokens, keep, false)) n++;
      } catch (e) {
        if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
        // Un .fit que ya no se puede bajar: se marca para no reintentarlo siempre.
        await ctx.db.update(activities).set({ fitVersion: FIT_VERSION }).where(and(eq(activities.userId, ctx.userId), eq(activities.externalId, a.externalId)));
      }
    }
    return n;
  }

  /** Importa las actividades nuevas de Garmin. `days` fuerza el rango hacia atrás desde hoy. */
  sync(ctx: Ctx, opts: SyncOpts = {}): Promise<SyncResult> {
    return this.exclusive(ctx.userId, () => this.doSync(ctx, opts));
  }

  /**
   * Importa `days` días en segundo plano y devuelve enseguida: un año de .fit tarda más
   * que el tiempo máximo de una petición a través de Cloudflare (524). El progreso se ve
   * en `status().backfill` (en memoria: un reinicio lo pierde, pero lo importado queda).
   */
  startBackfill(ctx: Ctx, days: number, log: (msg: string) => void = () => {}): Backfill {
    const cur = this.backfills.get(ctx.userId);
    if (cur?.running) return cur;
    const b: Backfill = { running: true, days, startedAt: new Date().toISOString(), finishedAt: null, total: null, done: 0, imported: 0, refreshed: 0, failed: 0, error: null };
    this.backfills.set(ctx.userId, b);
    this.sync(ctx, { days, refreshPower: true, wellnessDays: Math.min(days, WELLNESS_BACKFILL_DAYS), onProgress: (p) => Object.assign(b, p) })
      .then((r) => {
        Object.assign(b, { imported: r.imported, failed: r.failed });
        log(`Garmin ${ctx.userId}: histórico de ${days} días, ${r.imported} importadas, ${r.failed} con error`);
      })
      .catch((e: unknown) => {
        b.error = e instanceof Error ? e.message : String(e);
        log(`Garmin ${ctx.userId}: histórico de ${days} días: ${b.error}`);
      })
      .finally(() => {
        b.running = false;
        b.finishedAt = new Date().toISOString();
      });
    return b;
  }

  /**
   * Sincronización al abrir la app o la web: solo con Garmin conectado, sin otra en marcha
   * y si la última fue hace más de `minAgeMs` o los datos de hoy (kcal, pasos…) tienen más
   * de 5 min. Nunca falla por falta de conexión.
   */
  async syncIfStale(ctx: Ctx, minAgeMs = AUTO_SYNC_MIN_AGE_MS): Promise<AutoSyncResult> {
    const skip = { ran: false, imported: 0, failed: 0 };
    if (this.locks.has(ctx.userId)) return skip;
    const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    if (!conn || conn.status !== "connected") return skip;
    if (conn.lastSyncAt && Date.now() - conn.lastSyncAt.getTime() < minAgeMs) {
      const [t] = await ctx.db
        .select({ updatedAt: dailyMetrics.updatedAt })
        .from(dailyMetrics)
        .where(and(eq(dailyMetrics.userId, ctx.userId), eq(dailyMetrics.date, todayIn((await getUser(ctx)).timeZone))));
      if (!t || Date.now() - t.updatedAt.getTime() < WELLNESS_OPEN_EVERY_MS) return skip;
    }
    const r = await this.sync(ctx, { todayEveryMs: WELLNESS_OPEN_EVERY_MS });
    return { ran: true, imported: r.imported, failed: r.failed, activities: r.newActivities };
  }

  /**
   * Aviso de actividad nueva (Strava): sincroniza al poco (Garmin ya la tiene, pero se da
   * margen a que el .fit esté listo) y, si no entró nada, vuelve a probar más tarde.
   */
  syncAfterEvent(ctx: Ctx, log: (msg: string) => void, delays = { first: 20_000, retry: 180_000 }): void {
    const attempt = async (last: boolean) => {
      try {
        const r = await this.syncIfStale(ctx, 0);
        if (r.ran && r.imported) {
          log(`Garmin ${ctx.userId}: ${r.imported} importadas por aviso de Strava`);
          await this.notifyImported(ctx, r.activities, log);
        }
        if (!last && (!r.ran || !r.imported)) later(true, delays.retry);
      } catch (e) {
        log(`Garmin ${ctx.userId} (aviso de Strava): ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    const later = (last: boolean, ms: number) => setTimeout(() => void attempt(last), ms).unref();
    later(false, delays.first);
  }

  private async doSync(ctx: Ctx, opts: SyncOpts): Promise<SyncResult> {
    const startedAt = Date.now();
    const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    if (!conn) throw new HttpError(409, "Conecta tu cuenta de Garmin en Ajustes");
    if (conn.status === "reauth") throw new HttpError(409, "La sesión de Garmin caducó: vuelve a conectarla en Ajustes");
    const user = await getUser(ctx);
    const today = todayIn(user.timeZone);
    const from = opts.days
      ? addDays(today, -opts.days)
      : conn.lastSyncAt
        ? addDays(localDate(conn.lastSyncAt, user.timeZone), -OVERLAP_DAYS)
        : addDays(today, -(this.opts.initialDays ?? 30));
    const to = addDays(today, 1);

    let tokens = this.opts.cipher.decrypt(conn.tokensEnc, this.ctxKey(ctx.userId));
    const result: SyncResult = { imported: 0, skipped: 0, failed: 0, from, to, errors: [], newActivities: [] };
    const keep = async (fresh: string | null) => {
      if (fresh && fresh !== tokens) {
        tokens = fresh;
        await this.saveTokens(ctx.db, ctx.userId, tokens);
      }
    };

    try {
      const list = await this.bridge<{ activities: BridgeActivity[]; tokens: string | null }>("/activities", { tokens, start: from, end: to });
      await keep(list.tokens);
      // De la más antigua a la más reciente, para que la vinculación con lo planificado sea ordenada.
      const items = [...list.activities].sort((a, b) => (a.startTimeGMT ?? "").localeCompare(b.startTimeGMT ?? ""));
      const uploads = await ctx.db.select().from(garminUploads).where(eq(garminUploads.userId, ctx.userId));
      let done = 0;
      result.refreshed = 0;
      const progress = () => opts.onProgress?.({ total: items.length, done, imported: result.imported, refreshed: result.refreshed ?? 0, failed: result.failed });
      progress();
      for (const a of items) {
        done++;
        const garminId = String(a.activityId);
        const start = startOf(a);
        const own = uploads.find((u) => isOwnUpload(a, u));
        if (own) {
          // La subió Trainiq: ya está aquí. Si Garmin no dio su id al subirla, se apunta ahora.
          if (!own.garminActivityId) {
            own.garminActivityId = garminId;
            own.uploadedAt ??= new Date();
            await ctx.db.update(garminUploads).set({ garminActivityId: garminId, uploadedAt: own.uploadedAt }).where(eq(garminUploads.id, own.id));
            await this.nameUpload(ctx, own, garminId, tokens, keep);
          }
          result.skipped++;
          progress();
          continue;
        }
        const have = await this.alreadyHave(ctx, garminId, start, sportFromGarminType(a.type));
        if (typeof have === "object") {
          try {
            await this.mergeIntoManual(ctx, have.mergeInto, garminId, tokens, keep);
            result.merged = (result.merged ?? 0) + 1;
            await this.removeUpload(ctx, have.mergeInto, garminId, tokens, keep, result);
          } catch (e) {
            if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
            result.failed++;
            result.errors.push(`${a.name ?? garminId}: ${e instanceof Error ? e.message : String(e)}`);
          }
          progress();
          continue;
        }
        if (have) {
          result.skipped++;
          if (opts.refreshPower) {
            try {
              if (await this.refreshOf(ctx, garminId, tokens, keep, true)) result.refreshed = (result.refreshed ?? 0) + 1;
            } catch (e) {
              if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
            }
          }
          progress();
          continue;
        }
        try {
          const file = await this.bridge<{ fit: string; tokens: string | null }>(`/activities/${a.activityId}/fit`, { tokens });
          await keep(file.tokens);
          const parsed = parseFit(new Uint8Array(Buffer.from(file.fit, "base64")));
          const r = await saveParsedActivity(ctx, parsed, "garmin", garminId, a.name ?? undefined);
          if (r.duplicate) result.skipped++;
          else {
            result.imported++;
            result.newActivities!.push(r.activity);
          }
        } catch (e) {
          // 401/429 cortan la sincronización; un fichero malo solo salta esa actividad.
          if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
          result.failed++;
          result.errors.push(`${a.name ?? garminId}: ${e instanceof Error ? e.message : String(e)}`);
        }
        progress();
      }
      if (conn.pushActivities && conn.pushActivitiesSince) {
        await this.uploadSessions(ctx, { since: conn.pushActivitiesSince, from, list: items }, tokens, keep, result);
      }
      // Actividades importadas con un lector anterior: unas pocas cada vez (las recientes antes).
      if (!opts.refreshPower) {
        try {
          result.refreshed = (result.refreshed ?? 0) + (await this.refreshOutdated(ctx, tokens, keep, REFRESH_PER_SYNC));
        } catch (e) {
          if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
        }
      }
      // Métricas diarias: si no hay histórico pedido, según toque (ver wellnessDaysDue).
      let wellnessDays = opts.wellnessDays;
      if (wellnessDays == null) {
        const [t] = await ctx.db
          .select({ updatedAt: dailyMetrics.updatedAt, sleepSeconds: dailyMetrics.sleepSeconds })
          .from(dailyMetrics)
          .where(and(eq(dailyMetrics.userId, ctx.userId), eq(dailyMetrics.date, today)));
        wellnessDays = wellnessDaysDue({
          now: Date.now(),
          lastFullAt: conn.lastWellnessAt?.getTime() ?? null,
          todayAt: t?.updatedAt.getTime() ?? null,
          todayHasSleep: t?.sleepSeconds != null,
          localHour: hourIn(new Date(), user.timeZone),
          todayEveryMs: opts.todayEveryMs,
        });
        // Con una actividad nueva, las kcal y los pasos de hoy ya son otros.
        if (result.imported && !wellnessDays) wellnessDays = 1;
      }
      if (wellnessDays > 0) {
        try {
          result.wellnessDays = await this.fetchWellness(ctx, tokens, keep, today, wellnessDays);
        } catch (e) {
          if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
          result.errors.push(`Métricas diarias: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      // VO₂máx, estado y carga de entrenamiento: cambian poco, casi siempre tras un entreno.
      if (result.imported || Date.now() - (conn.fitnessFetchedAt?.getTime() ?? 0) > WELLNESS_EVERY_MS) {
        try {
          const f = await this.bridge<{ fitness: GarminFitness; tokens: string | null }>("/fitness", { tokens, date: today });
          await keep(f.tokens);
          // Si Garmin no devuelve nada, se conserva lo último.
          const fresh = Object.keys(f.fitness).length ? { fitness: f.fitness } : {};
          await ctx.db.update(garminConnections).set({ ...fresh, fitnessFetchedAt: new Date() }).where(eq(garminConnections.userId, ctx.userId));
        } catch (e) {
          if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
          result.errors.push(`Condición de Garmin: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      // FC máxima, en reposo y umbral de lactato de Garmin, si se actualizan desde ahí.
      if (user.autoThresholds?.hrFromGarmin && Date.now() - (conn.hrFetchedAt?.getTime() ?? 0) > WELLNESS_EVERY_MS) {
        try {
          const hr = await this.bridge<GarminHrThresholds & { tokens: string | null }>("/hr-thresholds", { tokens });
          await keep(hr.tokens);
          const { tokens: _, ...thresholds } = hr;
          await ctx.db.update(garminConnections).set({ hrThresholds: thresholds, hrFetchedAt: new Date() }).where(eq(garminConnections.userId, ctx.userId));
          await applyAutoThresholds(ctx);
        } catch (e) {
          if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
          result.errors.push(`Umbrales de FC: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      // Entrenos de los próximos días al calendario de Garmin (y limpiar si se desactivó).
      try {
        const w = await this.pushWorkoutsWith(ctx, conn.pushWorkouts, tokens, keep);
        result.workouts = w;
      } catch (e) {
        if (e instanceof HttpError && (e.statusCode === 401 || e.statusCode === 429)) throw e;
        result.errors.push(`Entrenos a Garmin: ${e instanceof Error ? e.message : String(e)}`);
      }
      await ctx.db
        .update(garminConnections)
        .set({ lastSyncAt: new Date(), lastError: result.failed ? result.errors.slice(0, 3).join("; ") : null, importedCount: conn.importedCount + result.imported })
        .where(eq(garminConnections.userId, ctx.userId));
      const summary = [`${result.imported} importada${result.imported === 1 ? "" : "s"}`, result.failed ? `${result.failed} con error` : ""].filter(Boolean).join(", ");
      await recordSync(ctx.db, ctx.userId, "garmin", { ok: !result.failed, summary, error: result.errors.length ? result.errors.slice(0, 3).join("; ") : null, startedAt });
      return result;
    } catch (e) {
      const reauth = e instanceof HttpError && e.statusCode === 401;
      await ctx.db
        .update(garminConnections)
        .set({ lastError: e instanceof Error ? e.message : String(e), ...(reauth ? { status: "reauth" as const } : {}) })
        .where(eq(garminConnections.userId, ctx.userId));
      await recordSync(ctx.db, ctx.userId, "garmin", { ok: false, error: reauth ? "Sesión caducada (401)" : e instanceof Error ? e.message : String(e), startedAt });
      if (reauth) throw new HttpError(409, "La sesión de Garmin caducó: vuelve a conectarla en Ajustes");
      throw e;
    }
  }

  /** Activa o desactiva el envío de entrenos al calendario de Garmin y sincroniza ya. */
  async setPushWorkouts(ctx: Ctx, on: boolean): Promise<WorkoutsPushResult> {
    const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    if (!conn) throw new HttpError(409, "Conecta tu cuenta de Garmin en Ajustes");
    await ctx.db
      .update(garminConnections)
      .set({ pushWorkouts: on, workoutsError: null })
      .where(eq(garminConnections.userId, ctx.userId));
    return this.pushWorkouts(ctx);
  }

  /**
   * Activa o desactiva la subida a Garmin de la fuerza y movilidad completadas en Trainiq. Solo
   * cuenta lo que se haga desde que se activa.
   */
  async setPushActivities(ctx: Ctx, on: boolean): Promise<void> {
    const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    if (!conn) throw new HttpError(409, "Conecta tu cuenta de Garmin en Ajustes");
    if (conn.pushActivities === on) return;
    await ctx.db
      .update(garminConnections)
      .set({ pushActivities: on, pushActivitiesSince: on ? new Date() : null, activitiesError: null })
      .where(eq(garminConnections.userId, ctx.userId));
  }

  /** Vuelve a pedir a Garmin las métricas de un día (botón «Actualizar» del detalle). */
  refreshMetrics(ctx: Ctx, date: string): Promise<{ saved: boolean }> {
    return this.exclusive(ctx.userId, async () => {
      const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
      if (!conn) throw new HttpError(409, "Conecta tu cuenta de Garmin en Ajustes");
      if (conn.status === "reauth") throw new HttpError(409, "La sesión de Garmin caducó: vuelve a conectarla en Ajustes");
      let tokens = this.opts.cipher.decrypt(conn.tokensEnc, this.ctxKey(ctx.userId));
      const keep = async (fresh: string | null) => {
        if (fresh && fresh !== tokens) {
          tokens = fresh;
          await this.saveTokens(ctx.db, ctx.userId, tokens);
        }
      };
      try {
        return { saved: (await this.fetchWellness(ctx, tokens, keep, date, 1)) > 0 };
      } catch (e) {
        if (e instanceof HttpError && e.statusCode === 401) {
          await ctx.db.update(garminConnections).set({ status: "reauth" as const, lastError: e.message }).where(eq(garminConnections.userId, ctx.userId));
        }
        throw e;
      }
    });
  }

  /** Envía ya los entrenos pendientes (o borra los que sobran). */
  pushWorkouts(ctx: Ctx): Promise<WorkoutsPushResult> {
    return this.exclusive(ctx.userId, async () => {
      const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
      if (!conn) throw new HttpError(409, "Conecta tu cuenta de Garmin en Ajustes");
      if (conn.status === "reauth") throw new HttpError(409, "La sesión de Garmin caducó: vuelve a conectarla en Ajustes");
      let tokens = this.opts.cipher.decrypt(conn.tokensEnc, this.ctxKey(ctx.userId));
      const keep = async (fresh: string | null) => {
        if (fresh && fresh !== tokens) {
          tokens = fresh;
          await this.saveTokens(ctx.db, ctx.userId, tokens);
        }
      };
      try {
        return await this.pushWorkoutsWith(ctx, conn.pushWorkouts, tokens, keep);
      } catch (e) {
        const reauth = e instanceof HttpError && e.statusCode === 401;
        await ctx.db
          .update(garminConnections)
          .set({ workoutsError: e instanceof Error ? e.message : String(e), ...(reauth ? { status: "reauth" as const } : {}) })
          .where(eq(garminConnections.userId, ctx.userId));
        throw e;
      }
    });
  }

  /**
   * Tras crear, cambiar o borrar entrenos (o cambiar umbrales): envía a Garmin unos
   * segundos después, si el usuario lo tiene activado o quedan entrenos que limpiar.
   */
  workoutsChanged(ctx: Ctx, log?: (msg: string) => void): void {
    clearTimeout(this.pushTimers.get(ctx.userId));
    const t = setTimeout(() => {
      this.pushTimers.delete(ctx.userId);
      void (async () => {
        const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
        if (!conn || conn.status !== "connected") return;
        const rows = conn.pushWorkouts ? [] : await ctx.db.select({ id: garminWorkouts.id }).from(garminWorkouts).where(eq(garminWorkouts.userId, ctx.userId)).limit(1);
        if (!conn.pushWorkouts && !rows.length) return;
        const r = await this.pushWorkouts(ctx);
        if (r.pushed || r.deleted || r.failed) log?.(`Garmin ${ctx.userId}: ${r.pushed} entrenos enviados, ${r.deleted} borrados, ${r.failed} con error`);
      })().catch((e) => log?.(`Garmin ${ctx.userId}: entrenos: ${e instanceof Error ? e.message : String(e)}`));
    }, PUSH_DEBOUNCE_MS);
    t.unref?.();
    this.pushTimers.set(ctx.userId, t);
  }

  /**
   * Deja en Garmin exactamente los entrenos estructurados de los próximos PUSH_DAYS días
   * (carrera, bici y natación, y fuerza y movilidad como entreno de Fuerza): sube los nuevos o cambiados y borra los que sobran. Solo
   * toca entrenos que haya creado Trainiq (tabla garmin_workouts).
   */
  private async pushWorkoutsWith(
    ctx: Ctx,
    enabled: boolean,
    tokens: string,
    keep: (fresh: string | null) => Promise<void>,
  ): Promise<WorkoutsPushResult> {
    const { db, userId } = ctx;
    const user = await getUser(ctx);
    const today = todayIn(user.timeZone);
    const rows = await db.select().from(garminWorkouts).where(eq(garminWorkouts.userId, userId));
    const result: WorkoutsPushResult = { pushed: 0, deleted: 0, failed: 0, errors: [] };

    const desired = new Map<string, { date: string; title: string; json: Record<string, unknown>; hash: string }>();
    if (enabled) {
      const athlete = thresholdsOf(user);
      const upcoming = await db
        .select()
        .from(workouts)
        .where(and(eq(workouts.userId, userId), gte(workouts.date, today), lte(workouts.date, addDays(today, PUSH_DAYS - 1))));
      // Todo lo del calendario, venga de donde venga (también lo importado de TrainerPlan):
      // Trainiq es el calendario maestro. El envío a Garmin de TrainerPlan se desactiva allí.
      const exerciseIds = [...new Set(upcoming.flatMap((w) => w.strength?.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)) ?? []))];
      const exerciseInfo = await this.exerciseInfo(ctx, exerciseIds);
      for (const w of upcoming) {
        let json: Record<string, unknown>;
        if (garminSupports(w.sport) && w.structure?.items.length) {
          json = toGarminWorkout({ title: w.title, sport: w.sport, description: w.description, structure: w.structure, plannedDurationS: w.plannedDurationS }, athlete);
        } else if (garminSupportsStrength(w.sport) && w.strength?.blocks.length) {
          json = toGarminStrengthWorkout({ title: w.title, description: w.description, strength: w.strength }, exerciseInfo);
        } else continue;
        const hash = createHash("sha256").update(JSON.stringify(json)).update(w.date).digest("hex").slice(0, 32);
        desired.set(w.id, { date: w.date, title: w.title, json, hash });
      }
    }

    // Filas de entrenos borrados ya pasados: solo se olvidan (se quedan en Garmin como historial).
    const forgotten = rows.filter((r) => !r.workoutId && r.date < today).map((r) => r.id);
    if (forgotten.length) await db.delete(garminWorkouts).where(inArray(garminWorkouts.id, forgotten));

    const byWorkout = new Map(rows.filter((r) => r.workoutId).map((r) => [r.workoutId!, r]));
    const toDelete = rows.filter((r) => r.date >= today && (!r.workoutId || !desired.has(r.workoutId)));
    const toUpsert = [...desired].filter(([id, d]) => byWorkout.get(id)?.hash !== d.hash).slice(0, 60);
    if (!toDelete.length && !toUpsert.length) {
      if (enabled) await db.update(garminConnections).set({ workoutsPushedAt: new Date(), workoutsError: null }).where(eq(garminConnections.userId, userId));
      return result;
    }

    const r = await this.bridge<{
      results: { key: string; workoutId?: string; scheduleId?: string | null; error?: string | null }[];
      deleted: string[];
      tokens: string | null;
    }>("/workouts", {
      tokens,
      delete: toDelete.map((x) => x.garminWorkoutId),
      upsert: toUpsert.map(([id, d]) => ({ key: id, date: d.date, workout: d.json, garminWorkoutId: byWorkout.get(id)?.garminWorkoutId ?? null })),
    });
    await keep(r.tokens);

    if (r.deleted.length) {
      await db.delete(garminWorkouts).where(and(eq(garminWorkouts.userId, userId), inArray(garminWorkouts.garminWorkoutId, r.deleted)));
      result.deleted = r.deleted.length;
    }
    for (const x of r.results) {
      const d = desired.get(x.key)!;
      const prev = byWorkout.get(x.key);
      if (!x.workoutId) {
        // El anterior ya se borró en Garmin al intentar sustituirlo.
        if (prev) await db.delete(garminWorkouts).where(eq(garminWorkouts.id, prev.id));
        result.failed++;
        result.errors.push(`${d.title} (${d.date}): ${x.error ?? "error"}`);
        continue;
      }
      const row = { garminWorkoutId: x.workoutId, garminScheduleId: x.scheduleId ?? null, date: d.date, hash: d.hash, pushedAt: new Date() };
      if (prev) await db.update(garminWorkouts).set(row).where(eq(garminWorkouts.id, prev.id));
      else await db.insert(garminWorkouts).values({ userId, workoutId: x.key, ...row });
      result.pushed++;
      if (x.error) result.errors.push(`${d.title} (${d.date}): subido, pero sin programar: ${x.error}`);
    }
    await db
      .update(garminConnections)
      .set({ workoutsPushedAt: new Date(), workoutsError: result.errors.length ? result.errors.slice(0, 3).join("; ") : null })
      .where(eq(garminConnections.userId, userId));
    return result;
  }

  /**
   * Una vez al día (el primer paso del programador de cada día del atleta): envía a Garmin
   * aunque nada haya cambiado, para que lleguen los entrenos que entran en la ventana de
   * PUSH_DAYS días.
   */
  async dailyPush(ctx: Ctx, log: (msg: string) => void): Promise<void> {
    const [conn] = await ctx.db.select().from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    if (!conn?.pushWorkouts || conn.status !== "connected") return;
    const today = todayIn((await getUser(ctx)).timeZone);
    if (conn.workoutsPushedAt && localDate(conn.workoutsPushedAt, (await getUser(ctx)).timeZone) >= today) return;
    try {
      const r = await this.pushWorkouts(ctx);
      if (r.pushed || r.deleted || r.failed) log(`Garmin ${ctx.userId}: envío diario: ${r.pushed} enviados, ${r.deleted} borrados, ${r.failed} con error`);
    } catch (e) {
      log(`Garmin ${ctx.userId}: envío diario: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Sincroniza a todos los usuarios conectados (lo llama el planificador). */
  /** Avisa de lo importado en segundo plano; un fallo del aviso no rompe la sincronización. */
  private async notifyImported(ctx: Ctx, activities: Activity[] | undefined, log: (msg: string) => void) {
    if (!activities?.length || !this.opts.onBackgroundImport) return;
    try {
      await this.opts.onBackgroundImport(ctx, activities);
    } catch (e) {
      log(`Aviso de actividad ${ctx.userId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async syncAll(db: Db, log: (msg: string) => void): Promise<void> {
    const conns = await db.select({ userId: garminConnections.userId }).from(garminConnections).where(eq(garminConnections.status, "connected"));
    let errors = 0;
    let imported = 0;
    let lastError: string | null = null;
    for (const c of conns) {
      try {
        const r = await this.sync({ db, userId: c.userId });
        if (r.imported || r.failed) log(`Garmin ${c.userId}: ${r.imported} importadas, ${r.failed} con error`);
        imported += r.imported;
        if (r.failed) {
          errors++;
          lastError = r.errors[0] ?? lastError;
        }
        if (r.imported) await this.notifyImported({ db, userId: c.userId }, r.newActivities, log);
        await this.dailyPush({ db, userId: c.userId }, log);
      } catch (e) {
        errors++;
        lastError = e instanceof Error ? e.message : String(e);
        log(`Garmin ${c.userId}: ${lastError}`);
      }
    }
    reportJob("garmin", {
      ok: errors === 0,
      result: `${conns.length} usuario${conns.length === 1 ? "" : "s"}${imported ? `, ${imported} importadas` : ""}${errors ? `, ${errors} con error` : ""}`,
      error: lastError,
      count: imported,
    });
  }
}

/** Lanza la sincronización periódica. Devuelve la función para pararla. */
export function startGarminScheduler(svc: GarminService, db: Db, minutes: number, log: (msg: string) => void): () => void {
  registerJob("garmin", `cada ${minutes} min`);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await svc.syncAll(db, log);
    } finally {
      running = false;
    }
  };
  // Primera pasada al minuto de arrancar; después cada `minutes`.
  const first = setTimeout(() => void tick(), 60_000);
  const every = setInterval(() => void tick(), minutes * 60_000);
  first.unref();
  every.unref();
  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
}
