import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import {
  stepCompliance,
  type StepCompliance,
  activityTss,
  analyzeActivity,
  bestAverages,
  bestTimes,
  hrSummary,
  isVirtualRide,
  looksVirtual,
  normalizedPower,
  strengthResultFromWatch,
  swimmingTimeS,
  thresholdFamily,
  type ActivityAnalysis,
  type ActivityPatch,
  type ManualActivityInput,
  type Sport,
} from "@trainiq/core";
import { activities, activityStreams, activityZoneTimes, deletedActivities, workouts, type Lap, type Streams } from "../db/schema.js";
import { notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { assignDefaultGear, removeTyres } from "./gear.js";
import { FIT_VERSION, parseFit, type ParsedActivity } from "./fit.js";
import { getUser, thresholdsOf, type User } from "./profile.js";
import { onActivitySaved, saveActivityBests } from "./performance.js";

export type Activity = typeof activities.$inferSelect;

/** Fecha local (YYYY-MM-DD) de un instante en la zona horaria del usuario. */
export function localDate(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
}

function computeLoad(
  user: User,
  a: ParsedActivity | ManualActivityInput & { normalizedPower?: number | null },
  streams?: Streams,
  laps?: readonly Lap[] | null,
) {
  // Natación: el sTSS va con el tiempo nadando (sin descansos), como TrainingPeaks.
  const swimS = thresholdFamily(a.sport) === "swim" ? swimmingTimeS(laps) : null;
  const np =
    ("normalizedPower" in a ? a.normalizedPower : null) ??
    (streams?.power ? normalizedPower(streams.power) : null);
  // Fuerza con el pulsómetro puesto solo un rato: ese trozo no representa la sesión (manda el RPE).
  const partialHr = (a.sport === "strength" || a.sport === "mobility") && !!streams?.hr && (hrSummary(streams.hr)?.coverage ?? 0) < 0.5;
  const r = activityTss(
    {
      sport: a.sport,
      durationS: swimS ?? ("movingTimeS" in a ? a.movingTimeS : null) ?? a.durationS,
      distanceM: a.distanceM,
      avgPower: a.avgPower,
      normalizedPower: np,
      avgHr: partialHr ? null : a.avgHr,
      hrSamples: partialHr ? undefined : streams?.hr,
      rpe: "rpe" in a ? a.rpe : null,
    },
    thresholdsOf(user),
  );
  return { normalizedPower: np ? Math.round(np) : null, tss: r.tss, intensityFactor: r.intensityFactor, tssMethod: r.method };
}

/** Deportes compatibles para vincular una actividad con un entreno planificado. */
export function sameFamily(a: Sport, b: Sport): boolean {
  if (a === b) return true;
  const fa = thresholdFamily(a);
  return fa !== "none" && fa === thresholdFamily(b);
}

const isGym = (s: Sport) => s === "strength" || s === "mobility";
/** Garmin guarda el nombre del entreno recortado a 80 caracteres. */
const titleKey = (s: string | null) => (s ?? "").trim().slice(0, 80).trim().toLowerCase();

/** ¿Tiene la actividad el título del entreno? Es lo que pasa al hacerlo desde el reloj. */
export function sameTitle(a: Pick<Activity, "title" | "sport">, w: { title: string; sport: Sport }): boolean {
  // La movilidad se envía al reloj como Fuerza.
  const compatible = sameFamily(w.sport, a.sport) || (isGym(w.sport) && isGym(a.sport));
  return compatible && !!titleKey(a.title) && titleKey(a.title) === titleKey(w.title);
}

/**
 * Vincula la actividad a un entreno planificado de ese día y deporte que no tenga ya
 * actividad: el que se llame igual (movilidad y gimnasio el mismo día) o, si no, el primero.
 */
async function autoMatch(ctx: Ctx, activity: Activity): Promise<string | null> {
  const candidates = await ctx.db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), eq(workouts.date, activity.date), isNull(workouts.activityId)))
    .orderBy(asc(workouts.position), asc(workouts.createdAt));
  const match = candidates.find((w) => sameTitle(activity, w)) ?? candidates.find((w) => sameFamily(w.sport, activity.sport));
  if (!match) return null;
  await ctx.db.update(workouts).set({ activityId: activity.id, updatedAt: new Date() }).where(eq(workouts.id, match.id));
  return match.id;
}

export interface ImportResult {
  activity: Activity;
  duplicate: boolean;
  matchedWorkoutId: string | null;
}

/** Guarda una actividad ya parseada (de un .fit o de Garmin). */
export async function saveParsedActivity(
  ctx: Ctx,
  parsed: ParsedActivity,
  source: "fit" | "garmin",
  externalId: string | null,
  title?: string,
): Promise<ImportResult> {
  const user = await getUser(ctx);
  if (externalId) {
    const [existing] = await ctx.db
      .select()
      .from(activities)
      .where(and(eq(activities.userId, ctx.userId), eq(activities.source, source), eq(activities.externalId, externalId)));
    if (existing) return { activity: existing, duplicate: true, matchedWorkoutId: null };
  }

  const load = computeLoad(user, parsed, parsed.streams, parsed.laps);
  const [activity] = await ctx.db
    .insert(activities)
    .values({
      userId: ctx.userId,
      source,
      externalId,
      sport: parsed.sport,
      virtual: isVirtualRide({ sport: parsed.sport, virtual: parsed.virtual || looksVirtual(title) }),
      title: title ?? null,
      startTime: parsed.startTime,
      date: localDate(parsed.startTime, user.timeZone),
      durationS: parsed.durationS,
      movingTimeS: parsed.movingTimeS,
      distanceM: parsed.distanceM,
      elevationGainM: parsed.elevationGainM,
      elevationLossM: parsed.elevationLossM,
      fitVersion: FIT_VERSION,
      avgHr: parsed.avgHr,
      maxHr: parsed.maxHr,
      avgPower: parsed.avgPower,
      maxPower: parsed.maxPower,
      avgSpeed: parsed.avgSpeed,
      avgCadence: parsed.avgCadence,
      calories: parsed.calories,
      laps: parsed.laps,
      ...load,
    })
    .returning();
  await ctx.db.insert(activityStreams).values({ activityId: activity!.id, data: parsed.streams });
  // Curva de potencia y mejores tiempos (Rendimiento) y umbrales automáticos, después de
  // calcular el TSS: lo ya hecho se queda con el umbral que había.
  await onActivitySaved(ctx, activity!, parsed.streams);
  await assignDefaultGear(ctx, activity!);
  const matchedWorkoutId = await autoMatch(ctx, activity!);
  if (matchedWorkoutId) await fillStrengthFromWatch(ctx, activity!.id, parsed);
  return { activity: activity!, duplicate: false, matchedWorkoutId };
}

/**
 * Vuelve a cargar las series de una actividad desde su .fit (p. ej. para recuperar la
 * potencia de Stryd de un campo de Connect IQ o la temperatura, que antes no se leían). Actualiza potencia,
 * vueltas, series y su curva para Rendimiento; el TSS se queda como estaba.
 */
export async function refreshFromFit(ctx: Ctx, activityId: string, parsed: ParsedActivity): Promise<boolean> {
  const [a] = await ctx.db
    .select({ id: activities.id, date: activities.date, sport: activities.sport })
    .from(activities)
    .where(and(eq(activities.id, activityId), eq(activities.userId, ctx.userId)));
  if (!a) return false;
  const np = parsed.streams.power ? normalizedPower(parsed.streams.power) : null;
  await ctx.db
    .update(activities)
    .set({ avgPower: parsed.avgPower, maxPower: parsed.maxPower, normalizedPower: np, laps: parsed.laps, elevationLossM: parsed.elevationLossM, elevationGainM: parsed.elevationGainM, fitVersion: FIT_VERSION })
    .where(eq(activities.id, a.id));
  await ctx.db
    .insert(activityStreams)
    .values({ activityId: a.id, data: parsed.streams })
    .onConflictDoUpdate({ target: activityStreams.activityId, set: { data: parsed.streams } });
  // Series nuevas: el tiempo en zonas guardado ya no vale.
  await ctx.db.delete(activityZoneTimes).where(eq(activityZoneTimes.activityId, a.id));
  await saveActivityBests(ctx, a, parsed.streams);
  await fillStrengthFromWatch(ctx, a.id, parsed);
  return true;
}

/**
 * Si la actividad es la sesión de fuerza de un entreno planificado sin nada apuntado, apunta
 * lo que registró el reloj serie a serie (repeticiones, peso, tiempo): el entreno de Fuerza
 * enviado a Garmin tiene los mismos pasos en el mismo orden.
 */
async function fillStrengthFromWatch(ctx: Ctx, activityId: string, parsed: ParsedActivity): Promise<void> {
  if (!parsed.strengthSets.length) return;
  const [w] = await ctx.db
    .select({ id: workouts.id, strength: workouts.strength, strengthResult: workouts.strengthResult })
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), eq(workouts.activityId, activityId)));
  if (!w?.strength?.blocks.length || w.strengthResult) return;
  const result = strengthResultFromWatch(w.strength, parsed.strengthSets, parsed.startTime, parsed.movingTimeS ?? parsed.durationS);
  if (result) await ctx.db.update(workouts).set({ strengthResult: result, updatedAt: new Date() }).where(eq(workouts.id, w.id));
}

export async function importFit(ctx: Ctx, bytes: Uint8Array, filename?: string): Promise<ImportResult> {
  const parsed = parseFit(bytes);
  return saveParsedActivity(ctx, parsed, "fit", parsed.fileId, filename?.replace(/\.fit$/i, ""));
}

/**
 * `hr`: pulso por segundo de un pulsómetro (modo entreno de la app). `autoLink: false` no la
 * vincula a nada: quien llama ya sabe de qué entreno es.
 */
export async function createManualActivity(
  ctx: Ctx,
  input: ManualActivityInput,
  { hr, autoLink = true }: { hr?: (number | null)[]; autoLink?: boolean } = {},
): Promise<ImportResult> {
  const user = await getUser(ctx);
  const startTime = new Date(input.startTime);
  // Hasta el final del entreno: los segundos sin señal cuentan como hueco.
  const col = hr && Array.from({ length: input.durationS }, (_, i) => hr[i] ?? null);
  const streams: Streams | undefined = col && { t: col.map((_, i) => i), hr: col };
  const pulse = col && hrSummary(col);
  const [activity] = await ctx.db
    .insert(activities)
    .values({
      userId: ctx.userId,
      source: "manual",
      sport: input.sport,
      virtual: isVirtualRide({ sport: input.sport, virtual: input.virtual ?? looksVirtual(input.title) }),
      title: input.title ?? null,
      startTime,
      date: localDate(startTime, user.timeZone),
      durationS: input.durationS,
      distanceM: input.distanceM ?? null,
      avgHr: pulse?.avg ?? input.avgHr ?? null,
      maxHr: pulse?.max ?? null,
      avgPower: input.avgPower ?? null,
      avgSpeed: input.distanceM ? input.distanceM / input.durationS : null,
      rpe: input.rpe ?? null,
      notes: input.notes ?? null,
      ...computeLoad(user, { ...input, avgHr: pulse?.avg ?? input.avgHr }, streams),
    })
    .returning();
  if (streams) {
    await ctx.db.insert(activityStreams).values({ activityId: activity!.id, data: streams });
  }
  await assignDefaultGear(ctx, activity!);
  const matchedWorkoutId = autoLink ? await autoMatch(ctx, activity!) : null;
  return { activity: activity!, duplicate: false, matchedWorkoutId };
}

export async function listActivities(
  ctx: Ctx,
  opts: { from?: string; to?: string; sport?: Sport; limit?: number },
): Promise<Activity[]> {
  const conds = [eq(activities.userId, ctx.userId)];
  if (opts.from) conds.push(gte(activities.date, opts.from));
  if (opts.to) conds.push(lte(activities.date, opts.to));
  if (opts.sport) conds.push(eq(activities.sport, opts.sport));
  return ctx.db
    .select()
    .from(activities)
    .where(and(...conds))
    .orderBy(desc(activities.startTime))
    .limit(opts.limit ?? 200);
}

export async function getActivity(ctx: Ctx, id: string): Promise<Activity> {
  const [a] = await ctx.db
    .select()
    .from(activities)
    .where(and(eq(activities.id, id), eq(activities.userId, ctx.userId)));
  if (!a) throw notFound("Actividad");
  return a;
}

/** Actividad con su análisis (mín/media/máx, trabajo, IV, EF, desacople, VAM…) sobre las series completas. */
export async function getActivityDetail(
  ctx: Ctx,
  id: string,
): Promise<Activity & { analysis: ActivityAnalysis; stepCompliance: StepCompliance | null }> {
  const a = await getActivity(ctx, id);
  const [s] = await ctx.db.select().from(activityStreams).where(eq(activityStreams.activityId, id));
  const user = await getUser(ctx);
  // Cumplimiento por pasos frente al entreno planificado al que está vinculada.
  const [w] = await ctx.db
    .select({ structure: workouts.structure, sport: workouts.sport })
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), eq(workouts.activityId, id)));
  const steps = w?.structure ? stepCompliance(w.structure, a.sport, thresholdsOf(user), a, s?.data ?? null) : null;
  return { ...a, analysis: analyzeActivity(a, s?.data ?? null, user.weightKg), stepCompliance: steps };
}

export async function getActivityStreams(ctx: Ctx, id: string): Promise<Streams | null> {
  await getActivity(ctx, id);
  const [s] = await ctx.db.select().from(activityStreams).where(eq(activityStreams.activityId, id));
  return s?.data ?? null;
}

/** Reduce las series a como mucho `maxPoints` puntos (media por tramo) para gráficos. */
export function downsampleStreams(s: Streams, maxPoints = 1000): Streams {
  const n = s.t.length;
  if (n <= maxPoints) return s;
  const step = n / maxPoints;
  const out: Streams = { t: [] };
  const keys = (Object.keys(s) as (keyof Streams)[]).filter((k) => k !== "t");
  for (const k of keys) out[k] = [];
  for (let i = 0; i < maxPoints; i++) {
    const a = Math.floor(i * step);
    const b = Math.max(a + 1, Math.floor((i + 1) * step));
    out.t.push(s.t[a]!);
    for (const k of keys) {
      const col = s[k] as (number | null)[];
      // Coordenadas: se toma el punto, no la media.
      if (k === "lat" || k === "lng") {
        (out[k] as (number | null)[]).push(col[a] ?? null);
        continue;
      }
      let sum = 0;
      let cnt = 0;
      for (let j = a; j < b; j++) {
        const v = col[j];
        if (v != null) {
          sum += v;
          cnt++;
        }
      }
      (out[k] as (number | null)[]).push(cnt ? Math.round((sum / cnt) * 100) / 100 : null);
    }
  }
  return out;
}

/**
 * Velocidad media (m/s) tras editar la distancia o el tiempo: distancia / tiempo en
 * movimiento (en natación, nadando, si el tiempo no se ha tocado). Ausente = no cambia.
 */
function editedSpeed(current: Activity, next: Activity): { avgSpeed?: number | null } {
  const timeChanged = next.durationS !== current.durationS || next.movingTimeS !== current.movingTimeS;
  if (!timeChanged && next.distanceM === current.distanceM) return {};
  const swimS = !timeChanged && thresholdFamily(next.sport) === "swim" ? swimmingTimeS(current.laps) : null;
  const seconds = swimS ?? (next.movingTimeS || next.durationS);
  return { avgSpeed: next.distanceM && seconds > 0 ? next.distanceM / seconds : null };
}

const METRIC_KEYS = ["durationS", "movingTimeS", "distanceM", "avgHr", "avgPower", "normalizedPower"] as const;

/**
 * Edita una actividad. Además de título, notas, RPE y deporte, los datos de lo hecho
 * (tiempo, distancia, desnivel, calorías, pulso, potencia) por si el reloj no contó bien.
 * Cambiar la distancia o el tiempo recalcula el ritmo medio; las vueltas y series no se tocan.
 * `virtual` marca una bici como virtual (rodillo) o de calle, y con ello sus neumáticos.
 * El TSS: `tss` lo fija a mano (`tssMethod` manual, IF derivado del tiempo); `tss: null`
 * vuelve al calculado; si no, cambiar RPE, deporte, tiempo, pulso o potencia lo recalcula
 * (con los datos editados, sin las series), salvo que estuviera fijado a mano.
 */
export async function updateActivity(ctx: Ctx, id: string, patch: ActivityPatch, opts: { recomputeLoad?: boolean; user?: User } = {}): Promise<Activity> {
  const current = await getActivity(ctx, id);
  const user = opts.user ?? (await getUser(ctx));
  const next = { ...current, ...patch } as Activity;
  const metricsChanged = METRIC_KEYS.some((k) => patch[k] !== undefined && patch[k] !== current[k]);
  const manual = current.tssMethod === "manual" && patch.tss === undefined;
  let load: Partial<Activity> = {};
  if (patch.tss != null) {
    const hours = (next.movingTimeS ?? next.durationS) / 3600;
    load = { tss: patch.tss, intensityFactor: hours > 0 ? Math.round(Math.sqrt(patch.tss / (100 * hours)) * 1000) / 1000 : null, tssMethod: "manual" };
  } else if (!manual && (patch.tss === null || opts.recomputeLoad || metricsChanged || patch.rpe !== undefined || patch.sport !== undefined)) {
    // Con datos editados a mano las series ya no los reflejan: se calcula con el resumen.
    const streams = metricsChanged ? undefined : ((await getActivityStreams(ctx, id)) ?? undefined);
    load = computeLoad(
      user,
      {
        sport: next.sport,
        startTime: current.startTime.toISOString(),
        durationS: next.movingTimeS ?? next.durationS,
        distanceM: next.distanceM,
        avgHr: next.avgHr,
        avgPower: next.avgPower,
        normalizedPower: next.normalizedPower,
        rpe: next.rpe,
      },
      streams,
      metricsChanged ? null : current.laps,
    );
  }
  const { tss: _tss, ...fields } = patch;
  // Nada que cambiar (p. ej. recalcular una actividad con el TSS fijado a mano).
  if (Object.keys(fields).length === 0 && Object.keys(load).length === 0) return current;
  const [a] = await ctx.db
    .update(activities)
    .set({ ...fields, ...editedSpeed(current, next), ...load })
    .where(and(eq(activities.id, id), eq(activities.userId, ctx.userId)))
    .returning();
  // De calle a virtual se quitan los neumáticos; al revés, se ponen los predeterminados.
  if (isVirtualRide(a!) !== isVirtualRide(current)) {
    if (isVirtualRide(a!)) await removeTyres(ctx, id);
    else await assignDefaultGear(ctx, a!);
  }
  return a!;
}

/** Recalcula el TSS de todas las actividades (p. ej. tras cambiar el FTP). */
export async function recomputeAllTss(ctx: Ctx): Promise<number> {
  const rows = await ctx.db.select({ id: activities.id }).from(activities).where(eq(activities.userId, ctx.userId));
  const user = await getUser(ctx);
  for (const r of rows) await updateActivity(ctx, r.id, {}, { recomputeLoad: true, user });
  return rows.length;
}

/**
 * Borra una actividad. Si venía de Garmin (o de un .fit), se recuerda para que la
 * sincronización no la vuelva a importar. Si era la principal de un entreno con más
 * partes, la siguiente parte pasa a ser la principal.
 */
export async function deleteActivity(ctx: Ctx, id: string): Promise<void> {
  const [a] = await ctx.db
    .select({ id: activities.id, source: activities.source, externalId: activities.externalId })
    .from(activities)
    .where(and(eq(activities.id, id), eq(activities.userId, ctx.userId)));
  if (!a) throw notFound("Actividad");
  const [w] = await ctx.db.select({ id: workouts.id }).from(workouts).where(and(eq(workouts.userId, ctx.userId), eq(workouts.activityId, id)));
  if (w) {
    const [next] = await ctx.db
      .select({ id: activities.id })
      .from(activities)
      .where(and(eq(activities.userId, ctx.userId), eq(activities.workoutId, w.id)))
      .orderBy(asc(activities.startTime))
      .limit(1);
    await ctx.db.update(workouts).set({ activityId: next?.id ?? null, updatedAt: new Date() }).where(eq(workouts.id, w.id));
    if (next) await ctx.db.update(activities).set({ workoutId: null }).where(eq(activities.id, next.id));
  }
  if (a.externalId && a.source !== "manual") {
    await ctx.db.insert(deletedActivities).values({ userId: ctx.userId, source: a.source, externalId: a.externalId }).onConflictDoNothing();
  }
  await ctx.db.delete(activities).where(eq(activities.id, id));
}

/** TSS diario realizado entre dos fechas. */
export async function dailyTss(ctx: Ctx, from: string, to: string): Promise<Map<string, number>> {
  const rows = await ctx.db
    .select({ date: activities.date, tss: sql<number>`coalesce(sum(${activities.tss}), 0)`.mapWith(Number) })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), gte(activities.date, from), lte(activities.date, to)))
    .groupBy(activities.date);
  return new Map(rows.map((r) => [r.date, r.tss]));
}

/**
 * Mejores marcas de la actividad (pestaña «Máximos»): medias de potencia, pulso y
 * velocidad por duración y mejores tiempos por distancia, con los datos completos.
 */
export async function activityPeaks(ctx: Ctx, id: string) {
  const s = await getActivityStreams(ctx, id);
  if (!s || !s.t?.length) return null;
  const pick = (v: (number | null)[] | undefined) => (v?.some((x) => x != null) ? bestAverages(s.t, v) : []);
  return {
    power: pick(s.power),
    heartRate: pick(s.hr),
    speed: pick(s.speed),
    distance: s.distance?.some((x) => x != null) ? bestTimes(s.t, s.distance) : [],
  };
}
