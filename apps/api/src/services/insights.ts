import { and, asc, eq, gte, lte } from "drizzle-orm";
import {
  addDays,
  diffDays,
  eventOutlook,
  formStatus,
  formSummary,
  rampRate,
  startOfWeek,
  today as todayIn,
  type Sport,
} from "@trainiq/core";
import { dailyMetrics } from "../db/schema.js";
import { listActivities } from "./activities.js";
import type { Ctx } from "./context.js";
import { calendar, fitness, periodSummary } from "./dashboard.js";
import { listEvents } from "./events.js";
import { getUser } from "./profile.js";

/**
 * Datos de las pantallas «Forma» y «Esta semana» (sin IA). Son también el contexto con el
 * que la IA analiza, para que lo que dice cuadre con lo que se ve.
 */

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Métricas de recuperación de Garmin de los últimos días (la más reciente primero). */
export async function recovery(ctx: Ctx, today: string, days = 14) {
  const rows = await ctx.db
    .select()
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, addDays(today, -days + 1)), lte(dailyMetrics.date, today)))
    .orderBy(asc(dailyMetrics.date));
  return rows
    .map((m) => ({
      date: m.date,
      sleepSeconds: m.sleepSeconds,
      sleepScore: m.sleepScore,
      hrvLastNight: m.hrvLastNight,
      hrvWeeklyAvg: m.hrvWeeklyAvg,
      hrvStatus: m.hrvStatus,
      restingHr: m.restingHr,
      bodyBatteryHigh: m.bodyBatteryHigh,
    }))
    .reverse();
}

export async function formReport(ctx: Ctx) {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const events = (await listEvents(ctx, today, addDays(today, 365))).slice(0, 3);
  // La gráfica llega hasta el próximo evento (con margen), como mínimo 3 semanas.
  const horizon = Math.max(21, Math.min(120, (events[0] ? diffDays(events[0].date, today) : 0) + 7));
  const pmc = await fitness(ctx, addDays(today, -90), addDays(today, horizon));
  const all = events.length ? await fitness(ctx, today, events.at(-1)!.date > addDays(today, horizon) ? events.at(-1)!.date : addDays(today, horizon)) : pmc;
  const current = pmc.find((d) => d.date === today)!;
  const form = {
    ctl: r1(current.ctl),
    atl: r1(current.atl),
    tsb: r1(current.tsb),
    rampRate: rampRate(pmc.filter((d) => !d.projected)),
  };
  // Carga por deporte de las últimas 4 semanas (en triatlón, qué disciplina se queda corta).
  const recent = await listActivities(ctx, { from: addDays(today, -27), to: today, limit: 500 });
  const bySport = new Map<Sport, { sport: Sport; tss: number; durationS: number; count: number }>();
  for (const a of recent) {
    const s = bySport.get(a.sport) ?? { sport: a.sport, tss: 0, durationS: 0, count: 0 };
    s.tss += a.tss ?? 0;
    s.durationS += a.movingTimeS ?? a.durationS;
    s.count++;
    bySport.set(a.sport, s);
  }
  return {
    today,
    form: { ...form, status: formStatus(form.tsb), summary: formSummary(form) },
    pmc: pmc.map((d) => ({ date: d.date, tss: Math.round(d.tss), ctl: r1(d.ctl), atl: r1(d.atl), tsb: r1(d.tsb), projected: d.projected })),
    events: events.map((e) => {
      const p = all.find((d) => d.date === e.date);
      const projected = p ? { ctl: r1(p.ctl), atl: r1(p.atl), tsb: r1(p.tsb) } : null;
      return { ...e, daysToGo: diffDays(e.date, today), projected, outlook: eventOutlook(projected, e.priority) };
    }),
    recovery: await recovery(ctx, today),
    loadBySport: [...bySport.values()].map((s) => ({ ...s, tss: Math.round(s.tss) })).sort((a, b) => b.tss - a.tss),
  };
}

export async function weekReport(ctx: Ctx, weekStart?: string) {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const from = startOfWeek(weekStart ?? today);
  const to = addDays(from, 6);
  const summary = await periodSummary(ctx, from, to);
  const cal = await calendar(ctx, from, to);
  return {
    today,
    ...summary,
    days: cal.days.map((d) => ({
      date: d.date,
      workouts: d.workouts.map((w) => ({
        id: w.id,
        sport: w.sport,
        title: w.title,
        plannedDurationS: w.plannedDurationS,
        plannedDistanceM: w.plannedDistanceM,
        plannedTss: w.plannedTss,
        status: w.status,
        compliance: w.compliance,
        activity: w.activity,
      })),
      // Hecho sin planificar.
      unplanned: d.activities,
      events: d.events.map((e) => ({ id: e.id, name: e.name, priority: e.priority })),
      notes: d.notes.map((n) => (n.body ? `${n.title}: ${n.body}` : n.title)),
    })),
  };
}

export type FormReport = Awaited<ReturnType<typeof formReport>>;
export type WeekReport = Awaited<ReturnType<typeof weekReport>>;
