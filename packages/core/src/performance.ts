import { z } from "zod";
import { addDays, type IsoDate } from "./dates.js";

/**
 * Rendimiento estimado a partir de los entrenos (pestaña «Rendimiento»):
 * - CP de carrera y FTP de ciclismo con el modelo de potencia crítica de 2 parámetros
 *   (Monod: trabajo = CP·t + W′) sobre la curva de potencia máxima de los últimos 90 días,
 *   como el CP automático de Stryd.
 * - Predicciones de carrera y ritmo umbral con el VDOT de Jack Daniels a partir de los
 *   mejores tiempos por distancia de los últimos 90 días.
 */

export const PERFORMANCE_WINDOW_DAYS = 90;

/**
 * Grupo de una actividad para el rendimiento: solo correr cuenta como carrera (caminar y
 * senderismo no: hundirían el VDOT), y bici y BTT como ciclismo.
 */
export function performanceFamily(sport: string): "bike" | "run" | "swim" | "none" {
  if (sport === "run") return "run";
  if (sport === "bike" || sport === "mtb") return "bike";
  if (sport === "swim") return "swim";
  return "none";
}

/** Duraciones (s) de la curva de potencia que se guarda por actividad. */
export const MMP_DURATIONS_S = [5, 15, 30, 60, 120, 180, 240, 300, 420, 600, 720, 900, 1200, 1800, 2400, 3600, 5400, 7200];
/** Distancias (m) de los mejores tiempos de carrera que se guardan por actividad. */
export const BEST_EFFORT_DISTANCES_M = [400, 1000, 1609, 3000, 5000, 10000, 15000, 21097, 42195];

/** Esfuerzos que entran en el ajuste del CP: de 3 a 20 minutos. */
export const CP_MIN_S = 180;
export const CP_MAX_S = 1200;

export interface PowerPoint {
  durationS: number;
  power: number;
}

export interface BestEffort {
  distanceM: number;
  timeS: number;
}

/**
 * Velocidad máxima creíble corriendo (m/s) por distancia: algo por encima del récord del
 * mundo. Más rápido es GPS loco o un tramo en bici dentro de la actividad.
 */
const MAX_RUN_SPEED: Record<number, number> = { 400: 9.4, 1000: 7.7, 1609: 7.35, 3000: 6.95, 5000: 6.7, 10000: 6.45, 15000: 6.25, 21097: 6.15, 42195: 5.95 };

export function plausibleRunEffort(e: BestEffort): boolean {
  const max = MAX_RUN_SPEED[e.distanceM] ?? 7;
  return e.timeS > 0 && e.distanceM / e.timeS <= max;
}

/**
 * Lo que cuenta de una actividad: si una carrera tiene algún tramo imposible, no cuenta
 * nada de ella (ni marcas ni potencia), porque las series mezclan otro deporte.
 */
export function usableBests<T extends Pick<ActivityBests, "family" | "power" | "efforts">>(r: T): T {
  if (r.family === "run" && r.efforts.some((e) => !plausibleRunEffort(e))) return { ...r, power: [], efforts: [] };
  return r;
}

export interface CpFit {
  /** Potencia crítica (W): la que se podría mantener «indefinidamente» (≈ 30-60 min). */
  cp: number;
  /** Capacidad de trabajo por encima del CP (J). */
  wPrime: number;
  /** Puntos de la curva usados en el ajuste. */
  points: PowerPoint[];
  /** Bondad del ajuste (0-1). */
  r2: number;
}

/**
 * Ajuste del modelo de 2 parámetros por mínimos cuadrados (trabajo frente a tiempo).
 * Necesita al menos 3 esfuerzos entre 3 y 20 minutos, uno de 10 minutos o más.
 */
export function fitCriticalPower(curve: readonly PowerPoint[], minS = CP_MIN_S, maxS = CP_MAX_S): CpFit | null {
  const pts = curve.filter((p) => p.durationS >= minS && p.durationS <= maxS && p.power > 0);
  if (pts.length < 3 || Math.max(...pts.map((p) => p.durationS)) < 600) return null;
  const xs = pts.map((p) => p.durationS);
  const ys = pts.map((p) => p.power * p.durationS);
  const n = pts.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  if (sxx === 0) return null;
  const cp = sxy / sxx;
  const wPrime = my - cp * mx;
  if (!(cp > 0) || wPrime < 0) return null;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return { cp: Math.round(cp), wPrime: Math.round(wPrime), points: pts, r2: Math.round(r2 * 1000) / 1000 };
}

/** Curva de potencia máxima: el mejor valor de cada duración entre varias actividades. */
export function powerEnvelope(curves: readonly (readonly PowerPoint[])[]): PowerPoint[] {
  const best = new Map<number, number>();
  for (const c of curves) for (const p of c) best.set(p.durationS, Math.max(best.get(p.durationS) ?? 0, p.power));
  return [...best.entries()].sort((a, b) => a[0] - b[0]).map(([durationS, power]) => ({ durationS, power: Math.round(power) }));
}

// ── VDOT de Jack Daniels ─────────────────────────────────────────────────────────

/** VO2 (ml/kg/min) a una velocidad v (m/min). */
const vo2At = (v: number) => -4.6 + 0.182258 * v + 0.000104 * v * v;
/** Fracción del VO2max sostenible durante t minutos. */
const fractionFor = (tMin: number) => 0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin);

/** VDOT de una marca (distancia en m, tiempo en s). */
export function vdotFromRace(distanceM: number, timeS: number): number {
  const tMin = timeS / 60;
  return vo2At(distanceM / tMin) / fractionFor(tMin);
}

/** Tiempo (s) previsto en una distancia para un VDOT (bisección). */
export function raceTimeForVdot(vdot: number, distanceM: number): number {
  let lo = distanceM / 10; // 10 m/s
  let hi = distanceM / 0.5; // 0,5 m/s
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    // Más tiempo = menos VDOT.
    if (vdotFromRace(distanceM, mid) > vdot) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Velocidad (m/s) a una fracción del VO2max para un VDOT. */
export function velocityAtFraction(vdot: number, fraction: number): number {
  const c = 4.6 + fraction * vdot;
  const v = (-0.182258 + Math.sqrt(0.182258 ** 2 + 4 * 0.000104 * c)) / (2 * 0.000104);
  return v / 60;
}

/** Ritmo umbral (T de Daniels, ~88 % del VO2max) en s/km. */
export function thresholdPaceFromVdot(vdot: number): number {
  return 1000 / velocityAtFraction(vdot, 0.88);
}

export const RACE_DISTANCES = [
  { key: "5k", label: "5K", distanceM: 5000 },
  { key: "10k", label: "10K", distanceM: 10000 },
  { key: "half", label: "Media maratón", distanceM: 21097.5 },
  { key: "marathon", label: "Maratón", distanceM: 42195 },
] as const;
export type RaceKey = (typeof RACE_DISTANCES)[number]["key"];

export interface RacePrediction {
  key: RaceKey;
  label: string;
  distanceM: number;
  timeS: number;
  /** s/km */
  paceS: number;
}

export function predictRaces(vdot: number): RacePrediction[] {
  return RACE_DISTANCES.map((r) => {
    const timeS = raceTimeForVdot(vdot, r.distanceM);
    return { key: r.key, label: r.label, distanceM: r.distanceM, timeS: Math.round(timeS), paceS: Math.round((timeS / r.distanceM) * 1000) };
  });
}

/**
 * Mejor VDOT entre los mejores tiempos. Solo distancias de 1 milla o más (en distancias
 * cortas el GPS y el sprint final lo inflan) y velocidades creíbles (< 7 m/s).
 */
export function bestVdot<E extends BestEffort>(efforts: readonly E[]): { vdot: number; effort: E } | null {
  let best: { vdot: number; effort: E } | null = null;
  for (const e of efforts) {
    if (e.distanceM < 1609 || e.timeS <= 0 || e.distanceM / e.timeS > 7) continue;
    const vdot = vdotFromRace(e.distanceM, e.timeS);
    if (vdot > 85 || vdot < 15) continue;
    if (!best || vdot > best.vdot) best = { vdot: Math.round(vdot * 10) / 10, effort: e };
  }
  return best;
}

/** Fuentes del ritmo umbral automático de carrera. */
export const RUN_PACE_SOURCES = [
  { id: "vdot_t", label: "Ritmo T de Daniels (VDOT)" },
  { id: "pred_10k", label: "Predicción 10K" },
  { id: "pred_5k", label: "Predicción 5K" },
] as const;
export type RunPaceSource = (typeof RUN_PACE_SOURCES)[number]["id"];

/**
 * Qué umbrales se actualizan solos con los entrenos: CP de carrera, FTP de ciclismo y
 * ritmo umbral de carrera (con la fuente elegida; null = a mano).
 */
export const AutoThresholds = z.object({
  /** FC máxima, en reposo y umbral de lactato (y con ellos las zonas de FC) desde Garmin. */
  hrFromGarmin: z.boolean().optional(),
  runCp: z.boolean().optional(),
  bikeFtp: z.boolean().optional(),
  runPace: z.enum(["vdot_t", "pred_10k", "pred_5k"]).nullable().optional(),
});
export type AutoThresholds = z.infer<typeof AutoThresholds>;

/** Ritmo umbral (s/km) que da cada fuente para un VDOT. */
export function runPaceFromSource(source: RunPaceSource, vdot: number): number {
  if (source === "vdot_t") return Math.round(thresholdPaceFromVdot(vdot));
  const d = source === "pred_10k" ? 10000 : 5000;
  return Math.round((raceTimeForVdot(vdot, d) / d) * 1000);
}

// ── Ventanas de 90 días ──────────────────────────────────────────────────────────

/** Lo que se guarda de cada actividad para estimar el rendimiento. */
export interface ActivityBests {
  activityId: string;
  date: IsoDate;
  family: "bike" | "run" | "swim" | "none";
  power: PowerPoint[];
  efforts: BestEffort[];
}

export interface PerformanceEstimate {
  runCp: CpFit | null;
  bikeFtp: CpFit | null;
  vdot: { vdot: number; distanceM: number; timeS: number; activityId: string; date: IsoDate } | null;
}

/** Estimaciones con las actividades de los 90 días que acaban en `date` (incluida). */
export function estimateAt(rows: readonly ActivityBests[], date: IsoDate, windowDays = PERFORMANCE_WINDOW_DAYS): PerformanceEstimate {
  const from = addDays(date, -(windowDays - 1));
  const inWindow = rows.filter((r) => r.date >= from && r.date <= date).map(usableBests);
  const fam = (f: ActivityBests["family"]) => inWindow.filter((r) => r.family === f);
  const efforts = fam("run").flatMap((r) => r.efforts.map((e) => ({ ...e, activityId: r.activityId, date: r.date })));
  const v = bestVdot(efforts);
  return {
    runCp: fitCriticalPower(powerEnvelope(fam("run").map((r) => r.power))),
    bikeFtp: fitCriticalPower(powerEnvelope(fam("bike").map((r) => r.power))),
    vdot: v ? { vdot: v.vdot, distanceM: v.effort.distanceM, timeS: Math.round(v.effort.timeS), activityId: v.effort.activityId, date: v.effort.date } : null,
  };
}

/** Evolución semanal (un punto cada 7 días hasta `today`). */
export function estimateHistory(rows: readonly ActivityBests[], today: IsoDate, weeks = 52) {
  const out: { date: IsoDate; runCp: number | null; bikeFtp: number | null; vdot: number | null }[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const date = addDays(today, -7 * w);
    const e = estimateAt(rows, date);
    out.push({ date, runCp: e.runCp?.cp ?? null, bikeFtp: e.bikeFtp?.cp ?? null, vdot: e.vdot?.vdot ?? null });
  }
  return out;
}

/**
 * ¿Ese umbral de Zonas lo pone el modo automático? CP → disciplina Carrera de potencia;
 * FTP → Ciclismo si tiene umbral propio, si no «por defecto»; ritmo → Carrera si tiene
 * umbral propio, si no «por defecto».
 */
export function isAutoZoneSet(
  kind: "hr" | "power" | "pace",
  sport: string,
  zones: { power?: { sport: string; threshold?: number | null }[]; pace?: { sport: string; threshold?: number | null }[] } | null | undefined,
  auto: AutoThresholds | null | undefined,
): boolean {
  if (!auto) return false;
  if (kind === "power" && sport === "run") return !!auto.runCp;
  if (kind === "power") {
    const own = zones?.power?.some((s) => s.sport === "bike" && s.threshold != null);
    return !!auto.bikeFtp && sport === (own ? "bike" : "default");
  }
  if (kind === "pace") {
    const own = zones?.pace?.some((s) => s.sport === "run" && s.threshold != null);
    return !!auto.runPace && sport === (own ? "run" : "default");
  }
  return false;
}

/** Umbrales de FC que usa Garmin en cada deporte (sus zonas de FC). */
export interface GarminHrThresholds {
  sports: { sport: "default" | "run" | "bike" | "swim"; method: string | null; maxHr: number | null; restHr: number | null; lthr: number | null }[];
  lactateThreshold: { heartRate: number | null; heartRateCycling: number | null; date: string | null };
}
