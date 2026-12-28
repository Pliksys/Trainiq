import { and, eq, gte, isNotNull, lte } from "drizzle-orm";
import {
  addDays,
  dataMinute,
  eachDay,
  forecastKcal,
  intensityMinutes,
  medianOf,
  netActivityKcal,
  sportKcalPerHour,
  startOfWeek,
  watchIsBehind,
  type GarminHome,
  type Sport,
} from "@trainiq/core";
import { activities, dailyMetrics, garminConnections } from "../db/schema.js";
import type { Ctx } from "./context.js";
import { getUser } from "./profile.js";
import { listWorkouts } from "./workouts.js";

/** Días de los que salen el reposo, el movimiento habitual y las kcal por hora de cada deporte. */
export const HISTORY_DAYS = 28;

const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Minuto del día de un instante en una zona horaria. */
function minuteIn(d: Date, timeZone: string): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(d).split(":");
  return Number(h) * 60 + Number(m);
}

/** Datos de Garmin de Inicio: el día (kcal y su previsión, pasos…), la recuperación y la condición. */
export async function garminHome(ctx: Ctx, today: string): Promise<GarminHome | null> {
  const from = addDays(today, -HISTORY_DAYS);
  const rows = await ctx.db
    .select({ date: dailyMetrics.date, details: dailyMetrics.details, updatedAt: dailyMetrics.updatedAt })
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, from), lte(dailyMetrics.date, today)))
    .orderBy(dailyMetrics.date);
  const [conn] = await ctx.db.select({ fitness: garminConnections.fitness }).from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
  // La evolución del VO₂máx solo va en Rendimiento.
  const { vo2History: _, ...fitness } = conn?.fitness ?? {};
  const condition = Object.keys(fitness).length ? fitness : null;
  if (!rows.length && !condition) return null;

  const byDate = new Map(rows.map((r) => [r.date, r]));
  const last = rows.at(-1);
  const rd = last?.details?.readiness;
  const recovery = last
    ? {
        date: last.date,
        score: rd?.score ?? null,
        level: rd?.level ?? null,
        recoveryTimeMin: rd?.recoveryTimeMin ?? null,
        bodyBatteryNow: last.date === today ? (last.details?.day?.bodyBatteryLatest ?? null) : null,
      }
    : null;

  const row = byDate.get(today);
  const d = row?.details?.day;
  if (!row || !d) {
    const y = byDate.get(addDays(today, -1));
    const yd = y?.details?.day;
    return { day: null, yesterday: y && yd ? { date: y.date, totalKcal: yd.totalKcal ?? null, steps: yd.steps ?? null } : null, recovery, condition };
  }

  const steps = (date: string) => byDate.get(date)?.details?.day?.steps ?? null;
  const prev7 = eachDay(addDays(today, -7), addDays(today, -1)).map(steps).filter((v) => v != null);
  const kcal = d.totalKcal != null && d.activeKcal != null ? await kcalOf(ctx, today, from, rows, d.totalKcal, d.activeKcal) : null;
  return {
    day: {
      date: today,
      updatedAt: row.updatedAt.toISOString(),
      dataUntil: kcal?.dataUntil ?? null,
      behind: kcal?.behind ?? false,
      kcal: kcal?.kcal ?? null,
      steps:
        d.steps != null
          ? {
              today: d.steps,
              goal: d.stepGoal ?? null,
              avg7: prev7.length ? Math.round(prev7.reduce((a, b) => a + b, 0) / prev7.length) : null,
              days: eachDay(addDays(today, -6), today).map((date) => ({ date, steps: steps(date) })),
            }
          : null,
      intensity: {
        week: eachDay(startOfWeek(today), today).reduce((s, date) => s + intensityMinutes(byDate.get(date)?.details?.day), 0),
        today: intensityMinutes(d),
        goal: d.intensityGoalMin ?? null,
      },
      floors: d.floorsUp != null ? Math.round(d.floorsUp) : null,
      stressAvg: d.stressAvg ?? null,
    },
    yesterday: null,
    recovery,
    condition,
  };
}

type KcalHistory = Map<Sport, { kcal: number; durationS: number }[]>;

/** kcal activas (sin el reposo de ese rato) de las actividades de unos días, y su historial por deporte. */
export async function activityKcal(ctx: Ctx, from: string, to: string, restDay: number) {
  const rows = await ctx.db
    .select({ date: activities.date, sport: activities.sport, title: activities.title, calories: activities.calories, durationS: activities.durationS })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), gte(activities.date, from), lte(activities.date, to), isNotNull(activities.calories)))
    .orderBy(activities.startTime);
  const bySport: KcalHistory = new Map();
  const acts = rows.map((a) => {
    const kcal = netActivityKcal({ calories: a.calories!, durationS: a.durationS }, restDay);
    bySport.set(a.sport, [...(bySport.get(a.sport) ?? []), { kcal, durationS: a.durationS }]);
    return { date: a.date, sport: a.sport, title: a.title, kcal };
  });
  return { acts, bySport };
}

/** kcal activas que se esperan de un entreno, por lo que gasta el atleta en ese deporte. */
export const plannedKcal = (sport: Sport, durationS: number, history: KcalHistory, weightKg: number | null) =>
  (sportKcalPerHour(sport, history.get(sport) ?? [], weightKg) * durationS) / 3600;

/** Reposo de un día entero: la mediana de los últimos siete cerrados (null sin datos de Garmin). */
export const restDayOf = (rows: MetricRow[], today: string) => medianOf(closedDays(rows, today).slice(-7).map((x) => x.rest));

/** Días ya cerrados: su reposo es el de un día entero. */
function closedDays(rows: MetricRow[], today: string) {
  return rows.flatMap((r) => {
    const x = r.details?.day;
    return r.date < today && x?.totalKcal != null && x.activeKcal != null ? [{ date: r.date, active: x.activeKcal, rest: x.totalKcal - x.activeKcal }] : [];
  });
}

type MetricRow = Pick<typeof dailyMetrics.$inferSelect, "date" | "details">;

/** kcal de hoy con su previsión. Sin días anteriores completos no hay previsión, solo lo quemado. */
async function kcalOf(ctx: Ctx, today: string, from: string, rows: MetricRow[], total: number, active: number) {
  const kcal = { total, active, resting: Math.max(0, total - active) };
  const closed = closedDays(rows, today);
  const restDay = restDayOf(rows, today);
  if (!restDay) return { kcal, dataUntil: null, behind: false };

  const { acts, bySport } = await activityKcal(ctx, from, today, restDay);
  const byDay = new Map<string, number>();
  for (const a of acts) byDay.set(a.date, (byDay.get(a.date) ?? 0) + a.kcal);
  const user = await getUser(ctx);
  const pending = (await listWorkouts(ctx, today, today))
    .filter((w) => !w.activityId && w.plannedDurationS)
    .map((w) => ({ durationS: w.plannedDurationS!, kcal: plannedKcal(w.sport, w.plannedDurationS!, bySport, user.weightKg) }));
  const usualMovingKcal = medianOf(closed.map((x) => Math.max(0, x.active - (byDay.get(x.date) ?? 0)))) ?? 0;
  const f = forecastKcal({ totalKcal: total, activeKcal: active, restDayKcal: restDay, usualMovingKcal, pending });
  const minute = dataMinute(kcal.resting, restDay);
  return { kcal: { ...kcal, ...f }, dataUntil: clock(Math.min(1439, minute)), behind: watchIsBehind(minute, minuteIn(new Date(), user.timeZone)) };
}
