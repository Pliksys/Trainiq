import {
  BEST_EFFORT_DISTANCES_M,
  MMP_DURATIONS_S,
  PERFORMANCE_WINDOW_DAYS,
  RUN_PACE_SOURCES,
  addDays,
  bestAverages,
  bestTimes,
  defaultMethod,
  estimateAt,
  estimateHistory,
  powerEnvelope,
  predictRaces,
  runPaceFromSource,
  performanceFamily,
  usableBests,
  today as todayIn,
  type ActivityBests,
  type AutoThresholds,
  type GarminHrThresholds,
  type HrZoneSet,
  type PerformanceEstimate,
  type PowerZoneSet,
  type PaceZoneSet,
  type Sport,
  type ZoneSettings,
} from "@trainiq/core";
import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import { activities, activityBests, activityStreams, garminConnections, users, type Streams } from "../db/schema.js";
import type { Ctx } from "./context.js";
import { getUser } from "./profile.js";

type User = Awaited<ReturnType<typeof getUser>>;

/** Curva de potencia y mejores tiempos de una actividad (lo que se guarda en activity_bests). */
export function bestsFromStreams(sport: Sport, s: Streams | null | undefined): Pick<ActivityBests, "family" | "power" | "efforts"> {
  const family = performanceFamily(sport);
  if (!s?.t?.length) return { family, power: [], efforts: [] };
  const power =
    (family === "bike" || family === "run") && s.power?.some((v) => v != null)
      ? bestAverages(s.t, s.power, MMP_DURATIONS_S).map((p) => ({ durationS: p.durationS, power: Math.round(p.value) }))
      : [];
  const efforts =
    family === "run" && s.distance?.some((v) => v != null)
      ? bestTimes(s.t, s.distance, BEST_EFFORT_DISTANCES_M).map((e) => ({ distanceM: e.distanceM, timeS: Math.round(e.timeS * 10) / 10 }))
      : [];
  return { family, power, efforts };
}

export async function saveActivityBests(ctx: Ctx, a: { id: string; date: string; sport: Sport }, s: Streams | null | undefined) {
  const b = bestsFromStreams(a.sport, s);
  await ctx.db
    .insert(activityBests)
    .values({ activityId: a.id, userId: ctx.userId, date: a.date, ...b })
    .onConflictDoUpdate({ target: activityBests.activityId, set: { date: a.date, ...b } });
}

/** Calcula lo que falte (actividades de antes de existir esta tabla). */
export async function ensureBests(ctx: Ctx, since: string) {
  const missing = await ctx.db
    .select({ id: activities.id, date: activities.date, sport: activities.sport })
    .from(activities)
    .leftJoin(activityBests, eq(activityBests.activityId, activities.id))
    .where(and(eq(activities.userId, ctx.userId), gte(activities.date, since), isNull(activityBests.activityId)));
  for (const a of missing) {
    const [s] = await ctx.db.select({ data: activityStreams.data }).from(activityStreams).where(eq(activityStreams.activityId, a.id));
    await saveActivityBests(ctx, a, s?.data);
  }
}

async function bestsSince(ctx: Ctx, since: string): Promise<ActivityBests[]> {
  const rows = await ctx.db
    .select({ b: activityBests, sport: activities.sport })
    .from(activityBests)
    .innerJoin(activities, eq(activities.id, activityBests.activityId))
    .where(and(eq(activityBests.userId, ctx.userId), gte(activityBests.date, since)));
  // El grupo sale del deporte actual (las guardadas antes contaban caminar como carrera, y
  // el deporte de una actividad se puede cambiar).
  return rows.map(({ b, sport }) => ({ activityId: b.activityId, date: b.date, family: performanceFamily(sport), power: b.power, efforts: b.efforts }));
}

/** Umbrales en uso: CP de la disciplina Carrera, FTP de ciclismo y ritmo umbral de carrera. */
function inUse(u: User) {
  const z = u.zones;
  const hrOf = (sport: string) => {
    const s = z?.hr?.find((x) => x.sport === sport) as HrZoneSet | undefined;
    return { lthr: s?.lthr ?? u.lthr ?? null, maxHr: s?.maxHr ?? u.maxHr ?? null, restHr: s?.restHr ?? u.restHr ?? null };
  };
  return {
    runCp: z?.power?.find((s) => s.sport === "run")?.threshold ?? null,
    bikeFtp: z?.power?.find((s) => s.sport === "bike")?.threshold ?? u.ftp ?? null,
    runPace: z?.pace?.find((s) => s.sport === "run")?.threshold ?? u.thresholdPace ?? null,
    /** FC (umbral, máxima, reposo) general y de cada disciplina (lo propio o lo general). */
    hr: {
      default: { lthr: u.lthr ?? null, maxHr: u.maxHr ?? null, restHr: u.restHr ?? null },
      run: hrOf("run"),
      bike: hrOf("bike"),
      swim: hrOf("swim"),
    },
  };
}

const HR_SPORT_LABEL = { run: "carrera", bike: "ciclismo", swim: "natación" } as const;

/**
 * Lleva a los umbrales la FC de Garmin: lo general al perfil y, por disciplina (carrera,
 * ciclismo, natación), a su conjunto de zonas de FC solo si Garmin usa valores distintos
 * de los generales (o si ya había uno). Las zonas por umbral de lactato se recalculan solas.
 */
function applyGarminHr(u: User, g: GarminHrThresholds, patch: Partial<typeof users.$inferInsert>, changes: string[]) {
  const zones: ZoneSettings = (patch.zones as ZoneSettings | undefined) ?? structuredClone(u.zones ?? { hr: [], power: [], pace: [] });
  const round = (v: number | null | undefined) => (v == null ? null : Math.round(v));
  const differs = (a: number | null, b: number | null | undefined): a is number => a != null && (b == null || Math.abs(a - b) >= 1);
  const def = g.sports.find((s) => s.sport === "default");
  const base = {
    lthr: round(def?.lthr ?? g.lactateThreshold.heartRate),
    maxHr: round(def?.maxHr),
    restHr: round(def?.restHr),
  };
  const label = { lthr: "FC umbral", maxHr: "FC máx.", restHr: "FC reposo" } as const;
  for (const k of ["lthr", "maxHr", "restHr"] as const) {
    if (differs(base[k], u[k])) {
      changes.push(`${label[k]} ${u[k] ?? "—"} → ${base[k]} ppm`);
      patch[k] = base[k];
    }
  }
  let zonesChanged = false;
  for (const sport of ["run", "bike", "swim"] as const) {
    const gs = g.sports.find((s) => s.sport === sport);
    const fallbackLt = sport === "run" ? g.lactateThreshold.heartRate : sport === "bike" ? g.lactateThreshold.heartRateCycling : null;
    const vals = { lthr: round(gs?.lthr ?? fallbackLt), maxHr: round(gs?.maxHr), restHr: round(gs?.restHr) };
    const sets = zones.hr as HrZoneSet[];
    let set = sets.find((s) => s.sport === sport);
    const own = (["lthr", "maxHr", "restHr"] as const).some((k) => vals[k] != null && base[k] != null && Math.abs(vals[k]! - base[k]!) >= 1);
    if (!set && !own) continue;
    if (!set) {
      set = { sport, method: defaultMethod("hr", sport) };
      sets.push(set);
    }
    for (const k of ["lthr", "maxHr", "restHr"] as const) {
      if (differs(vals[k], set[k])) {
        changes.push(`${label[k]} de ${HR_SPORT_LABEL[sport]} ${set[k] ?? "—"} → ${vals[k]} ppm`);
        set[k] = vals[k];
        zonesChanged = true;
      }
    }
  }
  if (zonesChanged) patch.zones = zones;
}

/** Valores que pondría el modo automático con estas estimaciones. */
function autoValues(auto: AutoThresholds, est: PerformanceEstimate) {
  return {
    runCp: auto.runCp && est.runCp ? est.runCp.cp : null,
    bikeFtp: auto.bikeFtp && est.bikeFtp ? est.bikeFtp.cp : null,
    runPace: auto.runPace && est.vdot ? runPaceFromSource(auto.runPace, est.vdot.vdot) : null,
  };
}

/**
 * Aplica los umbrales automáticos activados si cambian (≥ 1 W o 1 s/km). El CP de carrera va
 * a la disciplina Carrera de las zonas de potencia; el FTP, a la de Ciclismo si tiene umbral
 * propio o al de por defecto; el ritmo, a la disciplina Carrera de ritmo si existe o al de
 * por defecto. No toca el TSS de lo ya hecho.
 */
export async function applyAutoThresholds(ctx: Ctx, est?: PerformanceEstimate): Promise<string[]> {
  const u = await getUser(ctx);
  const auto = u.autoThresholds ?? {};
  if (!auto.runCp && !auto.bikeFtp && !auto.runPace && !auto.hrFromGarmin) return [];
  const today = todayIn(u.timeZone);
  if (!est && (auto.runCp || auto.bikeFtp || auto.runPace)) {
    const since = addDays(today, -(PERFORMANCE_WINDOW_DAYS + 7));
    await ensureBests(ctx, since);
    est = estimateAt(await bestsSince(ctx, since), today);
  }
  const want = est ? autoValues(auto, est) : {};
  const { patch, changes } = thresholdPatch(u, want);
  if (auto.hrFromGarmin) {
    const [conn] = await ctx.db.select({ hr: garminConnections.hrThresholds }).from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
    if (conn?.hr) applyGarminHr(u, conn.hr, patch, changes);
  }
  if (changes.length) await ctx.db.update(users).set({ ...patch, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
  return changes;
}

type ThresholdValues = { runCp?: number | null; bikeFtp?: number | null; runPace?: number | null };

/**
 * Cambio del usuario para dejar esos umbrales (null o ausente = no tocar). El CP de carrera
 * va a la disciplina Carrera de potencia (se crea si falta); el FTP, a Ciclismo si tiene
 * umbral propio o al de por defecto; el ritmo, a Carrera si tiene umbral propio o al de
 * por defecto.
 */
function thresholdPatch(u: User, want: ThresholdValues) {
  const now = inUse(u);
  const zones: ZoneSettings = structuredClone(u.zones ?? { hr: [], power: [], pace: [] });
  const patch: Partial<typeof users.$inferInsert> = {};
  const changes: string[] = [];
  const differs = (a: number | null | undefined, b: number | null): a is number => a != null && (b == null || Math.abs(a - b) >= 1);

  if (differs(want.runCp, now.runCp)) {
    const sets = zones.power as PowerZoneSet[];
    const run = sets.find((s) => s.sport === "run");
    if (run) run.threshold = want.runCp;
    else sets.push({ sport: "run", method: defaultMethod("power", "run"), threshold: want.runCp });
    patch.zones = zones;
    changes.push(`CP de carrera ${now.runCp ?? "—"} → ${want.runCp} W`);
  }
  if (differs(want.bikeFtp, now.bikeFtp)) {
    const bike = (zones.power as PowerZoneSet[]).find((s) => s.sport === "bike" && s.threshold != null);
    if (bike) {
      bike.threshold = want.bikeFtp;
      patch.zones = zones;
    } else patch.ftp = want.bikeFtp;
    changes.push(`FTP de ciclismo ${now.bikeFtp ?? "—"} → ${want.bikeFtp} W`);
  }
  if (differs(want.runPace, now.runPace)) {
    const run = (zones.pace as PaceZoneSet[]).find((s) => s.sport === "run" && s.threshold != null);
    if (run) {
      run.threshold = want.runPace;
      patch.zones = zones;
    } else patch.thresholdPace = want.runPace;
    changes.push(`Ritmo umbral ${now.runPace ?? "—"} → ${want.runPace} s/km`);
  }
  return { patch, changes };
}

/**
 * Valores a mano desde Rendimiento (los mismos que en Zonas). Un umbral que se cambia a
 * mano deja de actualizarse solo, para que no lo pise la siguiente actividad.
 */
export async function setManualThresholds(ctx: Ctx, values: ThresholdValues) {
  const u = await getUser(ctx);
  const { patch } = thresholdPatch(u, values);
  const auto = { ...(u.autoThresholds ?? {}) };
  if (values.runCp != null) auto.runCp = false;
  if (values.bikeFtp != null) auto.bikeFtp = false;
  if (values.runPace != null) auto.runPace = null;
  await ctx.db.update(users).set({ ...patch, autoThresholds: auto, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
  return getPerformance(ctx);
}

/** Al guardar una actividad: su curva y, si toca, los umbrales automáticos. */
export async function onActivitySaved(ctx: Ctx, a: { id: string; date: string; sport: Sport }, s: Streams | null | undefined) {
  await saveActivityBests(ctx, a, s);
  await applyAutoThresholds(ctx);
}

export async function setAutoThresholds(ctx: Ctx, patch: AutoThresholds) {
  const u = await getUser(ctx);
  const next = { ...(u.autoThresholds ?? {}), ...patch };
  await ctx.db.update(users).set({ autoThresholds: next, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
  // Al activar la FC de Garmin, se vuelve a pedir en la siguiente sincronización.
  if (patch.hrFromGarmin) await ctx.db.update(garminConnections).set({ hrFetchedAt: null }).where(eq(garminConnections.userId, ctx.userId));
  return getPerformance(ctx);
}

/**
 * Pestaña «Rendimiento»: estimaciones de 90 días, su evolución, marcas y predicciones.
 * Con `apply` (por defecto) aplica también los umbrales automáticos; el MCP no lo hace.
 */
export async function getPerformance(ctx: Ctx, opts: { apply?: boolean } = {}) {
  const u0 = await getUser(ctx);
  const today = todayIn(u0.timeZone);
  const since = addDays(today, -(365 + PERFORMANCE_WINDOW_DAYS));
  await ensureBests(ctx, since);
  const rows = await bestsSince(ctx, since);
  const est = estimateAt(rows, today);
  const applied = opts.apply === false ? [] : await applyAutoThresholds(ctx, est);
  const u = applied.length ? await getUser(ctx) : u0;

  const windowFrom = addDays(today, -(PERFORMANCE_WINDOW_DAYS - 1));
  const recent = rows.filter((r) => r.date >= windowFrom).map(usableBests);
  // Mejor marca de cada distancia en la ventana, con su actividad.
  const bestByDistance = new Map<number, { distanceM: number; timeS: number; activityId: string; date: string }>();
  for (const r of recent) {
    if (r.family !== "run") continue;
    for (const e of r.efforts) {
      const cur = bestByDistance.get(e.distanceM);
      if (!cur || e.timeS < cur.timeS) bestByDistance.set(e.distanceM, { ...e, activityId: r.activityId, date: r.date });
    }
  }
  const ids = [...new Set([...bestByDistance.values()].map((b) => b.activityId).concat(est.vdot ? [est.vdot.activityId] : []))];
  const titles = ids.length
    ? await ctx.db.select({ id: activities.id, title: activities.title }).from(activities).where(inArray(activities.id, ids))
    : [];
  const titleOf = (id: string) => titles.find((t) => t.id === id)?.title ?? null;

  const auto = u.autoThresholds ?? {};
  const vdot = est.vdot?.vdot ?? null;
  const [conn] = await ctx.db
    .select({ hr: garminConnections.hrThresholds, at: garminConnections.hrFetchedAt, fitness: garminConnections.fitness })
    .from(garminConnections)
    .where(eq(garminConnections.userId, ctx.userId));
  const garminHr = conn?.hr ? { ...conn.hr, fetchedAt: conn.at?.toISOString() ?? null } : null;
  return {
    windowDays: PERFORMANCE_WINDOW_DAYS,
    today,
    auto: { runCp: !!auto.runCp, bikeFtp: !!auto.bikeFtp, runPace: auto.runPace ?? null, hrFromGarmin: !!auto.hrFromGarmin },
    garminHr: garminHr ?? null,
    vo2max: conn?.fitness?.vo2max ? { ...conn.fitness.vo2max, history: conn.fitness.vo2History ?? [] } : null,
    inUse: inUse(u),
    applied,
    runCp: est.runCp,
    bikeFtp: est.bikeFtp,
    runCurve: powerEnvelope(recent.filter((r) => r.family === "run").map((r) => r.power)),
    bikeCurve: powerEnvelope(recent.filter((r) => r.family === "bike").map((r) => r.power)),
    vdot: est.vdot ? { ...est.vdot, title: titleOf(est.vdot.activityId) } : null,
    predictions: vdot ? predictRaces(vdot) : [],
    paceSources: RUN_PACE_SOURCES.map((s) => ({ ...s, paceS: vdot ? runPaceFromSource(s.id, vdot) : null })),
    bestEfforts: [...bestByDistance.values()].sort((a, b) => a.distanceM - b.distanceM).map((b) => ({ ...b, title: titleOf(b.activityId) })),
    history: estimateHistory(rows, today, 52),
  };
}
