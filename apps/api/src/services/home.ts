import { and, desc, eq, gte, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { addDays, consistencyOf, consistencyStart, homeTrack, today as todayIn, type Consistency, type DailyMetricsSeries, type HomeTrack } from "@trainiq/core";
import { activities, activityStreams, dailyMetrics, workouts } from "../db/schema.js";
import type { Ctx } from "./context.js";
import { getUser } from "./profile.js";

/**
 * Lo que pinta Inicio además de la portada (`/api/dashboard`): las sesiones de hoy con su recorrido y
 * su perfil, la última noche, el Body Battery del día y la constancia. Va aparte para que la portada
 * salga rápido y para no cargar las series en el resto de sitios que la usan.
 */

/** Días hacia atrás en los que se busca un recorrido cuyo relieve sirva de fondo. */
const TERRAIN_DAYS = 90;
const MAX_SESSIONS = 6;

export interface HomeDetail {
  today: string;
  /** Sesiones hechas hoy, por id de actividad. */
  tracks: Record<string, HomeTrack>;
  /** Actividad cuyo relieve va de fondo: la de hoy con GPS o, si no hay, la última que tenga. */
  terrain: string | null;
  /** La última noche con datos (de hoy o de ayer). */
  night: { date: string; levels: NonNullable<NonNullable<DailyMetricsSeries["night"]>["levels"]> } | null;
  /** Body Battery de ese día, desde las 0:00. */
  bodyBattery: { date: string; stepMin: number; values: (number | null)[]; wake: number | null } | null;
  consistency: Consistency;
}

export async function homeDetail(ctx: Ctx): Promise<HomeDetail> {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const mine = eq(activities.userId, ctx.userId);

  const linked = await ctx.db
    .select({ id: workouts.id, activityId: workouts.activityId })
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), eq(workouts.date, today)));
  const ids = linked.map((w) => w.activityId).filter((id) => id != null);
  const parts = linked.map((w) => w.id);
  const done = await ctx.db
    .select({ id: activities.id, sport: activities.sport, laps: activities.laps, data: activityStreams.data })
    .from(activities)
    .innerJoin(activityStreams, eq(activityStreams.activityId, activities.id))
    .where(and(mine, or(eq(activities.date, today), ids.length ? inArray(activities.id, ids) : undefined, parts.length ? inArray(activities.workoutId, parts) : undefined)))
    .orderBy(desc(activities.startTime))
    .limit(MAX_SESSIONS);
  const tracks: Record<string, HomeTrack> = {};
  for (const a of done) {
    const t = homeTrack(a.data, a.laps ?? [], a.sport);
    if (t) tracks[a.id] = t;
  }

  let terrain = Object.keys(tracks).find((id) => tracks[id]!.lat) ?? null;
  if (!terrain) {
    const [last] = await ctx.db
      .select({ id: activities.id })
      .from(activities)
      .innerJoin(activityStreams, eq(activityStreams.activityId, activities.id))
      .where(and(mine, gte(activities.date, addDays(today, -TERRAIN_DAYS)), isNotNull(activities.distanceM), sql`${activityStreams.data}->'lat' is not null`))
      .orderBy(desc(activities.startTime))
      .limit(1);
    terrain = last?.id ?? null;
  }

  const days = await ctx.db
    .select({ date: dailyMetrics.date, series: dailyMetrics.series, details: dailyMetrics.details })
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, addDays(today, -1)), lte(dailyMetrics.date, today)))
    .orderBy(desc(dailyMetrics.date));
  const night = days.find((d) => d.series?.night?.levels?.length);
  const battery = days.find((d) => d.series?.day?.bodyBattery?.some((v) => v != null));

  const acts = await ctx.db
    .select({ date: activities.date, sport: activities.sport, durationS: activities.durationS, movingTimeS: activities.movingTimeS })
    .from(activities)
    .where(and(mine, gte(activities.date, consistencyStart(today)), lte(activities.date, today)));

  return {
    today,
    tracks,
    terrain,
    night: night ? { date: night.date, levels: night.series!.night!.levels! } : null,
    bodyBattery: battery ? { date: battery.date, ...wakeOf(battery.series!.day!) } : null,
    consistency: consistencyOf(today, acts.map((a) => ({ date: a.date, sport: a.sport, seconds: a.movingTimeS ?? a.durationS }))),
  };
}

/** Body Battery al despertar: el máximo de la mañana (antes de las 12). */
function wakeOf(d: { stepMin: number; bodyBattery?: (number | null)[] }) {
  const values = d.bodyBattery ?? [];
  const morning = values.slice(0, Math.ceil(720 / d.stepMin)).filter((v) => v != null);
  return { stepMin: d.stepMin, values, wake: morning.length ? Math.max(...morning) : null };
}
