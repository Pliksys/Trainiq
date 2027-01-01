import { and, eq, getTableColumns, gte, inArray, lte } from "drizzle-orm";
import {
  addDays,
  combineParts,
  compliance,
  computePmc,
  type Compliance,
  diffDays,
  eachDay,
  formStatus,
  rampRate,
  startOfWeek,
  today as todayIn,
  type PmcDay,
  type Sport,
  expectedLoad,
  type Load,
} from "@trainiq/core";
import { activities, dailyMetrics } from "../db/schema.js";
import { dailyTss, listActivities, type Activity } from "./activities.js";
import type { Ctx } from "./context.js";
import { listEvents } from "./events.js";
import { garminHome } from "./garminHome.js";
import { nutritionHome } from "./nutrition.js";
import { weightHome } from "./weight.js";
import { listNotes } from "./notes.js";
import { getUser } from "./profile.js";
import { extraActivityIds, listWorkouts, type Workout } from "./workouts.js";

const PMC_WARMUP_DAYS = 180;

export interface FitnessDay extends PmcDay {
  /** Día futuro: CTL/ATL proyectados con el TSS planificado. */
  projected: boolean;
}

/** Fitness (CTL), fatiga (ATL) y forma (TSB) entre dos fechas; el futuro se proyecta. */
export async function fitness(ctx: Ctx, from: string, to: string): Promise<FitnessDay[]> {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const start = addDays(from, -PMC_WARMUP_DAYS);
  const done = await dailyTss(ctx, start, to < today ? to : today);
  const tss = new Map(done);
  if (to > today) {
    for (const w of await listWorkouts(ctx, addDays(today, 1), to)) {
      tss.set(w.date, (tss.get(w.date) ?? 0) + (w.plannedTss ?? 0));
    }
    // Hoy: si aún no hay nada hecho, se cuenta lo planificado sin completar.
    if (!done.has(today)) {
      const pending = (await listWorkouts(ctx, today, today)).filter((w) => !w.activityId);
      const p = pending.reduce((s, w) => s + (w.plannedTss ?? 0), 0);
      if (p > 0) tss.set(today, p);
    }
  }
  return computePmc(tss, start, to)
    .filter((d) => d.date >= from)
    .map((d) => ({ ...d, projected: d.date > today }));
}

export interface SportTotals {
  sport: Sport;
  plannedDurationS: number;
  plannedDistanceM: number;
  plannedTss: number;
  completedDurationS: number;
  completedDistanceM: number;
  completedTss: number;
  /** Lo planificado más lo hecho sin plan: con esto se compara lo hecho (ver expectedLoad). */
  expectedDurationS: number;
  expectedDistanceM: number;
  expectedTss: number;
  count: number;
}

export interface PeriodSummary {
  from: string;
  to: string;
  bySport: SportTotals[];
  totals: Omit<SportTotals, "sport">;
  /** Entrenos planificados hechos / planificados hasta hoy. */
  compliance: { planned: number; completed: number; missed: number; pct: number | null };
}

async function activitiesById(ctx: Ctx, ids: string[]): Promise<Map<string, Activity>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.db
    .select()
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), inArray(activities.id, ids)));
  return new Map(rows.map((a) => [a.id, a]));
}

/** Planificado vs realizado por deporte en un periodo. */
export async function periodSummary(ctx: Ctx, from: string, to: string): Promise<PeriodSummary> {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const ws = await listWorkouts(ctx, from, to);
  const acts = await listActivities(ctx, { from, to, limit: 1000 });

  const by = new Map<Sport, SportTotals>();
  const bucket = (sport: Sport) => {
    let b = by.get(sport);
    if (!b) {
      b = { sport, plannedDurationS: 0, plannedDistanceM: 0, plannedTss: 0, completedDurationS: 0, completedDistanceM: 0, completedTss: 0, expectedDurationS: 0, expectedDistanceM: 0, expectedTss: 0, count: 0 };
      by.set(sport, b);
    }
    return b;
  };
  const load = (list: Activity[]) => ({
    durationS: list.reduce((s, a) => s + (a.movingTimeS ?? a.durationS), 0),
    distanceM: list.reduce((s, a) => s + (a.distanceM ?? 0), 0),
    tss: list.reduce((s, a) => s + (a.tss ?? 0), 0),
  });
  const expect = (sport: Sport, l: Load) => {
    const b = bucket(sport);
    b.expectedDurationS += l.durationS;
    b.expectedDistanceM += l.distanceM;
    b.expectedTss += l.tss;
  };
  const extras = await extraActivityIds(ctx, ws.map((w) => w.id));
  const linked = new Set<string>();
  for (const w of ws) {
    const b = bucket(w.sport);
    b.plannedDurationS += w.plannedDurationS ?? 0;
    b.plannedDistanceM += w.plannedDistanceM ?? 0;
    b.plannedTss += w.plannedTss ?? 0;
    const ids = new Set([...(w.activityId ? [w.activityId] : []), ...(extras.get(w.id) ?? [])]);
    ids.forEach((id) => linked.add(id));
    expect(w.sport, expectedLoad({ durationS: w.plannedDurationS, distanceM: w.plannedDistanceM, tss: w.plannedTss }, load(acts.filter((a) => ids.has(a.id)))));
  }
  for (const a of acts) {
    if (!linked.has(a.id)) expect(a.sport, load([a]));
    const b = bucket(a.sport);
    b.completedDurationS += a.movingTimeS ?? a.durationS;
    b.completedDistanceM += a.distanceM ?? 0;
    b.completedTss += a.tss ?? 0;
    b.count++;
  }
  const bySport = [...by.values()].map((b) => ({
    ...b,
    plannedTss: Math.round(b.plannedTss),
    completedTss: Math.round(b.completedTss),
    plannedDistanceM: Math.round(b.plannedDistanceM),
    completedDistanceM: Math.round(b.completedDistanceM),
    plannedDurationS: Math.round(b.plannedDurationS),
    completedDurationS: Math.round(b.completedDurationS),
    expectedTss: Math.round(b.expectedTss),
    expectedDistanceM: Math.round(b.expectedDistanceM),
    expectedDurationS: Math.round(b.expectedDurationS),
  }));
  const totals = bySport.reduce(
    (t, b) => ({
      plannedDurationS: t.plannedDurationS + b.plannedDurationS,
      plannedDistanceM: t.plannedDistanceM + b.plannedDistanceM,
      plannedTss: t.plannedTss + b.plannedTss,
      completedDurationS: t.completedDurationS + b.completedDurationS,
      completedDistanceM: t.completedDistanceM + b.completedDistanceM,
      completedTss: t.completedTss + b.completedTss,
      expectedDurationS: t.expectedDurationS + b.expectedDurationS,
      expectedDistanceM: t.expectedDistanceM + b.expectedDistanceM,
      expectedTss: t.expectedTss + b.expectedTss,
      count: t.count + b.count,
    }),
    { plannedDurationS: 0, plannedDistanceM: 0, plannedTss: 0, completedDurationS: 0, completedDistanceM: 0, completedTss: 0, expectedDurationS: 0, expectedDistanceM: 0, expectedTss: 0, count: 0 },
  );
  // Cuentan los de días pasados y los de hoy ya hechos (hoy aún se puede entrenar).
  const due = ws.filter((w) => w.date < today || (w.date === today && w.activityId));
  const completed = due.filter((w) => w.activityId).length;
  const missed = due.filter((w) => !w.activityId && w.date < today).length;
  return {
    from,
    to,
    bySport,
    totals,
    compliance: { planned: due.length, completed, missed, pct: due.length ? Math.round((completed / due.length) * 100) : null },
  };
}

/**
 * Estado de un entreno planificado como en TrainingPeaks: gris pendiente, rojo si pasó
 * el día sin hacerlo y, hecho, verde / amarillo / naranja según `compliance`.
 */
export type WorkoutStatus = "planned" | "completed" | "missed";

export function workoutStatus(w: Workout, activity: Activity | undefined, today: string): { status: WorkoutStatus; compliance: Compliance | null } {
  if (activity) {
    return {
      status: "completed",
      compliance: compliance(
        { durationS: w.plannedDurationS, distanceM: w.plannedDistanceM, tss: w.plannedTss },
        { durationS: activity.movingTimeS ?? activity.durationS, distanceM: activity.distanceM, tss: activity.tss },
      ),
    };
  }
  return { status: w.date < today ? "missed" : "planned", compliance: null };
}

function activitySummary(a: Activity) {
  return {
    id: a.id,
    sport: a.sport,
    virtual: a.virtual,
    title: a.title,
    startTime: a.startTime,
    durationS: a.movingTimeS ?? a.durationS,
    distanceM: a.distanceM,
    tss: a.tss,
    intensityFactor: a.intensityFactor,
    avgHr: a.avgHr,
    avgPower: a.avgPower,
    normalizedPower: a.normalizedPower,
    avgSpeed: a.avgSpeed,
    elevationGainM: a.elevationGainM,
    /** Trabajo mecánico (kJ) si hay potencia. */
    workKj: a.avgPower != null ? Math.round((a.avgPower * (a.movingTimeS ?? a.durationS)) / 1000) : null,
    rpe: a.rpe,
    source: a.source,
  };
}

interface SportWeek {
  /** Lo planificado más lo hecho sin plan (ver expectedLoad). */
  expectedDurationS: number;
  expectedDistanceM: number;
  expectedTss: number;
  plannedDurationS: number;
  completedDurationS: number;
  plannedDistanceM: number;
  completedDistanceM: number;
  plannedTss: number;
  completedTss: number;
}

interface WeekSummary {
  /** Lo planificado más lo hecho sin plan (ver expectedLoad). */
  expectedDurationS: number;
  expectedTss: number;
  plannedTss: number;
  completedTss: number;
  plannedDurationS: number;
  completedDurationS: number;
  completedDistanceM: number;
  elevationGainM: number;
  workKj: number;
  bySport: Partial<Record<Sport, SportWeek>>;
  /** CTL/ATL/TSB al final de la semana. */
  fitness: { ctl: number; atl: number; tsb: number; projected: boolean } | null;
}

const emptyWeek = (): WeekSummary => ({
  expectedDurationS: 0,
  expectedTss: 0,
  plannedTss: 0,
  completedTss: 0,
  plannedDurationS: 0,
  completedDurationS: 0,
  completedDistanceM: 0,
  elevationGainM: 0,
  workKj: 0,
  bySport: {},
  fitness: null,
});

/** Calendario: por día, entrenos (con su actividad), actividades sueltas y eventos. */
export async function calendar(ctx: Ctx, from: string, to: string) {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const ws = await listWorkouts(ctx, from, to);
  const acts = await listActivities(ctx, { from, to, limit: 2000 });
  const evs = await listEvents(ctx, from, to);
  const nts = await listNotes(ctx, from, to);
  // Actividades de cada entreno: la principal y las partes extra (hecho en varias partes).
  const extras = await extraActivityIds(ctx, ws.map((w) => w.id));
  const partsOf = (w: Workout) => [...(w.activityId ? [w.activityId] : []), ...(extras.get(w.id) ?? []).filter((x) => x !== w.activityId)];
  const linked = new Set(ws.flatMap(partsOf));
  const actMap = new Map(acts.map((a) => [a.id, a]));
  // Actividades vinculadas fuera del rango (raro, pero posible si se movió el entreno).
  const missing = [...linked].filter((id) => !actMap.has(id));
  for (const [id, a] of await activitiesById(ctx, missing)) actMap.set(id, a);

  // Métricas diarias de Garmin (sueño, Body Battery, FC en reposo, VFC). El resto y las
  // series van en el detalle del día (services/metrics.ts).
  const { details: _d, series: _s, userId: _u, updatedAt: _t, ...summaryCols } = getTableColumns(dailyMetrics);
  const metricRows = await ctx.db
    .select(summaryCols)
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, from), lte(dailyMetrics.date, to)));
  const metricsByDate = new Map(metricRows.map((m) => [m.date, m]));

  const days = eachDay(from, to).map((date) => ({
    date,
    metrics: metricsByDate.get(date) ?? null,
    workouts: ws
      .filter((w) => w.date === date)
      .map((w) => {
        const parts = partsOf(w)
          .map((id) => actMap.get(id))
          .filter((a): a is Activity => !!a)
          .sort((x, y) => x.startTime.getTime() - y.startTime.getTime());
        const a = parts.length ? combineParts(parts) : undefined;
        // activity: lo hecho en total (suma de las partes); parts: cada actividad vinculada.
        return { ...w, ...workoutStatus(w, a, today), activity: a ? activitySummary(a) : null, parts: parts.map(activitySummary) };
      }),
    activities: acts.filter((a) => a.date === date && !linked.has(a.id)).map(activitySummary),
    events: evs.filter((e) => e.date === date),
    notes: nts.filter((n) => n.date === date),
  }));

  // Resumen de cada semana (columna derecha del calendario): totales, por deporte y el
  // estado de forma al final de la semana (los días futuros, proyectados con lo planificado).
  const pmc = await fitness(ctx, from, to);
  const pmcByDate = new Map(pmc.map((p) => [p.date, p]));
  const weeks: Record<string, WeekSummary> = {};
  for (const d of days) {
    const wk = startOfWeek(d.date);
    const t = (weeks[wk] ??= emptyWeek());
    const end = pmcByDate.get(addDays(wk, 6)) ?? pmcByDate.get(d.date);
    if (end) t.fitness = { ctl: Math.round(end.ctl), atl: Math.round(end.atl), tsb: Math.round(end.tsb), projected: end.projected };
    const sport = (sp: Sport) => (t.bySport[sp] ??= { expectedDurationS: 0, expectedDistanceM: 0, expectedTss: 0, plannedDurationS: 0, completedDurationS: 0, plannedDistanceM: 0, completedDistanceM: 0, plannedTss: 0, completedTss: 0 });
    const expect = (sp: Sport, l: Load) => {
      const s = sport(sp);
      t.expectedDurationS += l.durationS;
      t.expectedTss += l.tss;
      s.expectedDurationS += l.durationS;
      s.expectedDistanceM += l.distanceM;
      s.expectedTss += l.tss;
    };
    for (const a of d.activities) expect(a.sport, expectedLoad(null, a));
    for (const w of d.workouts) {
      expect(w.sport, expectedLoad({ durationS: w.plannedDurationS, distanceM: w.plannedDistanceM, tss: w.plannedTss }, w.activity));
      t.plannedTss += w.plannedTss ?? 0;
      t.plannedDurationS += w.plannedDurationS ?? 0;
      const s = sport(w.sport);
      s.plannedTss += w.plannedTss ?? 0;
      s.plannedDurationS += w.plannedDurationS ?? 0;
      s.plannedDistanceM += w.plannedDistanceM ?? 0;
    }
    const all = [...d.workouts.map((w) => w.activity).filter((a) => a != null), ...d.activities];
    for (const a of all) {
      t.completedTss += a.tss ?? 0;
      t.completedDurationS += a.durationS;
      t.completedDistanceM += a.distanceM ?? 0;
      t.elevationGainM += a.elevationGainM ?? 0;
      t.workKj += a.workKj ?? 0;
      const s = sport(a.sport);
      s.completedTss += a.tss ?? 0;
      s.completedDurationS += a.durationS;
      s.completedDistanceM += a.distanceM ?? 0;
    }
  }
  return { from, to, today, days, weeks };
}

/** Semanas de la temporada alrededor de una: 13 hacia atrás y 8 hacia delante, o hasta la próxima carrera A. */
const SEASON = { before: 13, after: 8, max: 26 };

/** Carga de cada semana y eventos, para la franja de la temporada del calendario. */
export async function season(ctx: Ctx, date?: string) {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const now = startOfWeek(today);
  const week = startOfWeek(date ?? today);
  // La franja no se mueve mientras la semana pedida quepa en la de hoy.
  const near = week >= addDays(now, -SEASON.before * 7) && week <= addDays(now, SEASON.after * 7);
  const center = near ? now : week;
  const from = addDays(center, -SEASON.before * 7);
  let to = addDays(center, SEASON.after * 7 + 6);
  if (near) {
    const next = (await listEvents(ctx, today, addDays(now, SEASON.max * 7 + 6))).find((e) => e.priority === "A");
    if (next && next.date > to) to = addDays(startOfWeek(next.date), 6);
  }
  const weeks = new Map<string, { week: string; completedTss: number; pendingTss: number }>();
  for (let w = from; w <= to; w = addDays(w, 7)) weeks.set(w, { week: w, completedTss: 0, pendingTss: 0 });
  for (const [d, tss] of await dailyTss(ctx, from, to)) weeks.get(startOfWeek(d))!.completedTss += tss;
  if (to >= today) {
    for (const w of await listWorkouts(ctx, from > today ? from : today, to)) if (!w.activityId) weeks.get(startOfWeek(w.date))!.pendingTss += w.plannedTss ?? 0;
  }
  const evs = await listEvents(ctx, from, to);
  return {
    from,
    to,
    today,
    weeks: [...weeks.values()].map((w) => ({ ...w, completedTss: Math.round(w.completedTss), pendingTss: Math.round(w.pendingTss) })),
    events: evs.map((e) => ({ id: e.id, date: e.date, name: e.name, priority: e.priority })),
  };
}

/** Portada: estado de forma, semana actual, hoy, próximos eventos y últimas actividades. */
export async function dashboard(ctx: Ctx) {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const weekStart = startOfWeek(today);
  const weekEnd = addDays(weekStart, 6);
  const pmc = await fitness(ctx, addDays(today, -90), addDays(today, 21));
  const current = pmc.find((d) => d.date === today)!;
  const pastPmc = pmc.filter((d) => !d.projected);
  const upcoming = await listEvents(ctx, today, addDays(today, 365));
  const week = await periodSummary(ctx, weekStart, weekEnd);
  const prevWeek = await periodSummary(ctx, addDays(weekStart, -7), addDays(weekStart, -1));
  const cal = await calendar(ctx, weekStart, weekEnd);
  const recent = await listActivities(ctx, { limit: 8 });

  const nextA = upcoming.find((e) => e.priority === "A") ?? upcoming[0];
  const formOnEvent = nextA ? pmc.find((d) => d.date === nextA.date) : undefined;

  return {
    today,
    athlete: { name: user.name, ftp: user.ftp, lthr: user.lthr, thresholdPace: user.thresholdPace, css: user.css, weightKg: user.weightKg },
    form: {
      ctl: current.ctl,
      atl: current.atl,
      tsb: current.tsb,
      rampRate: rampRate(pastPmc),
      /** Interpretación del TSB al estilo de TrainingPeaks. */
      status: formStatus(current.tsb),
    },
    pmc,
    week: { ...week, days: cal.days },
    previousWeek: prevWeek,
    upcomingEvents: upcoming.slice(0, 5).map((e) => ({ ...e, daysToGo: diffDays(e.date, today) })),
    nextKeyEvent: nextA
      ? { ...nextA, daysToGo: diffDays(nextA.date, today), projectedForm: formOnEvent ?? null }
      : null,
    recentActivities: recent.map(activitySummary),
    /** Datos de Garmin: el día (kcal, pasos…), recuperación y condición (null sin Garmin). */
    garmin: await garminHome(ctx, today),
    /** Último peso, su media y la tendencia de 90 días (null sin pesajes). */
    weight: await weightHome(ctx, today),
    /** Lo que le queda por comer hoy, con sus macros. */
    nutrition: await nutritionHome(ctx),
  };
}

