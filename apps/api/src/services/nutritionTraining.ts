import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { addDays, eachDay, medianOf, SPORT_LABELS, type NutritionDay } from "@trainiq/core";
import { activities, dailyMetrics } from "../db/schema.js";
import type { Ctx } from "./context.js";
import { activityKcal, HISTORY_DAYS, plannedKcal, restDayOf } from "./garminHome.js";
import type { User } from "./profile.js";
import { listWorkouts } from "./workouts.js";

/** Lo que se gasta: entrenando cada día y en un día sin entrenar. */

/**
 * kcal de entrenar de cada día: las activas de sus actividades y, para lo que aún no tiene
 * actividad, lo que suele gastar en ese deporte. Un día pasado solo cuenta lo hecho.
 */
export async function trainingByDay(ctx: Ctx, u: User, from: string, to: string, today: string) {
  const since = addDays(today, -HISTORY_DAYS);
  const metrics = await ctx.db
    .select({ date: dailyMetrics.date, details: dailyMetrics.details })
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, since), lte(dailyMetrics.date, today)))
    .orderBy(dailyMetrics.date);
  // Sin Garmin, el reposo se aproxima a 1 kcal por kg y hora.
  const restDay = restDayOf(metrics, today) ?? (u.weightKg ?? 70) * 24;
  const { acts, bySport } = await activityKcal(ctx, from < since ? from : since, to > today ? to : today, restDay);
  const out = new Map<string, NutritionDay["training"]["items"]>(eachDay(from, to).map((d) => [d, []]));
  for (const a of acts) out.get(a.date)?.push({ title: a.title ?? SPORT_LABELS[a.sport], sport: a.sport, kcal: Math.round(a.kcal), done: true });
  // Sin kcal del reloj (a mano o de otra app), lo que suele gastar en ese deporte.
  const noKcal = await ctx.db
    .select({ date: activities.date, sport: activities.sport, title: activities.title, durationS: activities.durationS })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), gte(activities.date, from), lte(activities.date, to), isNull(activities.calories)));
  for (const a of noKcal) out.get(a.date)?.push({ title: a.title ?? SPORT_LABELS[a.sport], sport: a.sport, kcal: Math.round(plannedKcal(a.sport, a.durationS, bySport, u.weightKg)), done: true });
  for (const w of await listWorkouts(ctx, from, to)) {
    // Una sesión de fuerza hecha en Trainiq puede no tener actividad.
    const done = !!w.strengthResult;
    if (w.activityId || !w.plannedDurationS || (!done && w.date < today)) continue;
    out.get(w.date)?.push({ title: w.title, sport: w.sport, kcal: Math.round(plannedKcal(w.sport, w.plannedDurationS, bySport, u.weightKg)), done });
  }
  return out;
}

export const kcalOfTraining = (items: { kcal: number }[]) => items.reduce((s, i) => s + i.kcal, 0);

/**
 * Lo que gasta un día sin entrenar: el reposo y el movimiento habitual según Garmin (mediana de
 * las últimas semanas) o, sin datos, 30 kcal por kg.
 */
export async function maintenanceKcal(ctx: Ctx, weightKg: number, today: string): Promise<number> {
  const from = addDays(today, -HISTORY_DAYS);
  const rows = await ctx.db
    .select({ date: dailyMetrics.date, details: dailyMetrics.details })
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, from), lte(dailyMetrics.date, today)))
    .orderBy(dailyMetrics.date);
  const rest = restDayOf(rows, today);
  if (!rest) return Math.round(weightKg * 30);
  const { acts } = await activityKcal(ctx, from, today, rest);
  const moving = medianOf(
    rows.flatMap((r) => {
      const d = r.details?.day;
      if (r.date >= today || d?.totalKcal == null || d.activeKcal == null) return [];
      return [Math.max(0, d.activeKcal - acts.filter((a) => a.date === r.date).reduce((s, a) => s + a.kcal, 0))];
    }),
  );
  return Math.round(rest + (moving ?? 0));
}
