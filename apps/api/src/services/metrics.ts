import { and, asc, eq, gte, lte } from "drizzle-orm";
import { addDays, type DailyMetricsDetails, type DailyMetricsSeries } from "@trainiq/core";
import { dailyMetrics } from "../db/schema.js";
import { HttpError } from "../errors.js";
import type { Ctx } from "./context.js";

/**
 * Métricas diarias de Garmin: el detalle de un día (lo que se abre desde la tarjeta
 * «Métricas» del calendario) y la lista de un rango (para el MCP).
 */

/** Días de tendencia que acompañan al detalle de un día. */
export const TREND_DAYS = 28;

export interface DailyMetricsRow {
  date: string;
  sleepSeconds: number | null;
  deepSleepSeconds: number | null;
  lightSleepSeconds: number | null;
  remSleepSeconds: number | null;
  awakeSleepSeconds: number | null;
  sleepScore: number | null;
  sleepStart: string | null;
  sleepEnd: string | null;
  bodyBatteryHigh: number | null;
  bodyBatteryLow: number | null;
  restingHr: number | null;
  hrvLastNight: number | null;
  hrvWeeklyAvg: number | null;
  hrvStatus: string | null;
  details: DailyMetricsDetails | null;
  updatedAt: string;
}

/** Un punto de la tendencia (lo justo para las gráficas de barras). */
export interface DailyMetricsTrendPoint {
  date: string;
  sleepSeconds: number | null;
  sleepScore: number | null;
  hrvLastNight: number | null;
  restingHr: number | null;
  bodyBatteryHigh: number | null;
  bodyBatteryChange: number | null;
  stressAvg: number | null;
  readiness: number | null;
}

type Row = typeof dailyMetrics.$inferSelect;

const toRow = ({ userId: _, series: __, updatedAt, ...m }: Row): DailyMetricsRow => ({ ...m, updatedAt: updatedAt.toISOString() });

const trendPoint = (m: Row): DailyMetricsTrendPoint => ({
  date: m.date,
  sleepSeconds: m.sleepSeconds,
  sleepScore: m.sleepScore,
  hrvLastNight: m.hrvLastNight,
  restingHr: m.restingHr,
  bodyBatteryHigh: m.bodyBatteryHigh,
  bodyBatteryChange: m.details?.sleep?.bodyBatteryChange ?? null,
  stressAvg: m.details?.day?.stressAvg ?? null,
  readiness: m.details?.readiness?.score ?? null,
});

/** El día con todo (series incluidas) y los 28 días que acaban en él. */
export async function metricsDay(ctx: Ctx, date: string) {
  const rows = await ctx.db
    .select()
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, addDays(date, -(TREND_DAYS - 1))), lte(dailyMetrics.date, date)))
    .orderBy(asc(dailyMetrics.date));
  const day = rows.find((r) => r.date === date);
  if (!day) throw new HttpError(404, "No hay métricas de Garmin de ese día");
  return {
    metrics: toRow(day),
    series: (day.series ?? null) as DailyMetricsSeries | null,
    trend: rows.map(trendPoint),
  };
}

/** Las métricas de un rango, con el resto de lo que da Garmin; las series, solo si se piden. */
export async function metricsRange(ctx: Ctx, from: string, to: string, withSeries = false) {
  const rows = await ctx.db
    .select()
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, from), lte(dailyMetrics.date, to)))
    .orderBy(asc(dailyMetrics.date));
  return rows.map((r) => ({ ...toRow(r), ...(withSeries ? { series: r.series ?? null } : {}) }));
}
