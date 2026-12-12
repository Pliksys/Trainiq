import type { AthleteThresholds } from "./athlete.js";
import { addDays, eachDay, type IsoDate } from "./dates.js";
import { thresholdFamily, type Sport } from "./sports.js";
import { flattenStructure, type Step, type StepTarget, type WorkoutStructure } from "./structure.js";
import { resolveThresholds, zoneIntensity } from "./zones.js";

/**
 * Métricas de carga al estilo del Performance Management Chart:
 * - TSS (Training Stress Score): 100 = una hora a umbral.
 * - CTL (fitness): media exponencial de 42 días del TSS diario.
 * - ATL (fatiga): media exponencial de 7 días.
 * - TSB (forma): CTL - ATL del día anterior.
 */

export type TssMethod = "power" | "pace" | "swim" | "heart_rate" | "rpe" | "estimated";

export interface TssResult {
  tss: number;
  intensityFactor: number;
  method: TssMethod;
}

/** IF aproximado a partir del RPE (1-10). */
export function rpeToIf(rpe: number): number {
  return Math.min(1.2, 0.45 + rpe * 0.065);
}

function tssFrom(hours: number, intensity: number, sport: Sport): number {
  // En natación el coste crece más deprisa con la intensidad (sTSS usa IF³).
  const exp = thresholdFamily(sport) === "swim" ? 3 : 2;
  return hours * intensity ** exp * 100;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Potencia normalizada a partir de una serie de 1 Hz (media móvil 30 s, potencia 4). */
export function normalizedPower(watts: readonly (number | null)[]): number | null {
  const values = watts.map((w) => w ?? 0);
  if (values.length < 30) return null;
  let sum = 0;
  let acc = 0;
  let n = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= 30) sum -= values[i - 30]!;
    if (i >= 29) {
      acc += (sum / 30) ** 4;
      n++;
    }
  }
  return n ? (acc / n) ** 0.25 : null;
}

export interface ActivityForTss {
  sport: Sport;
  /** Tiempo en movimiento (o total) en segundos. */
  durationS: number;
  distanceM?: number | null;
  avgPower?: number | null;
  normalizedPower?: number | null;
  avgHr?: number | null;
  /** Serie de pulso a 1 Hz, si la hay (mejora el hrTSS). */
  hrSamples?: readonly (number | null)[] | null;
  rpe?: number | null;
}

/**
 * Tiempo nadando de una sesión de piscina: suma de las vueltas con distancia, sin los
 * descansos entre series (como TrainingPeaks para el sTSS). null si no hay vueltas útiles.
 */
export function swimmingTimeS(laps: readonly { distanceM?: number | null; durationS: number }[] | null | undefined): number | null {
  const t = (laps ?? []).reduce((s, l) => (l.distanceM && l.distanceM > 0 ? s + l.durationS : s), 0);
  return t > 0 ? t : null;
}

/**
 * TSS de una actividad realizada, con el mejor método disponible. Usa los umbrales de
 * la disciplina (zonas) si la hay: p. ej. la CP de Stryd para carrera con potencia.
 */
export function activityTss(a: ActivityForTss, athlete: AthleteThresholds): TssResult {
  const t = resolveThresholds(athlete, athlete.zones, a.sport);
  const hours = a.durationS / 3600;
  const family = thresholdFamily(a.sport);
  const result = (intensity: number, method: TssMethod): TssResult => ({
    tss: round1(tssFrom(hours, intensity, a.sport)),
    intensityFactor: round3(intensity),
    method,
  });

  if (hours <= 0) return { tss: 0, intensityFactor: 0, method: "estimated" };

  const np = a.normalizedPower ?? (a.avgPower ? a.avgPower * 1.05 : null);
  // Potencia: en ciclismo con el FTP; en otros deportes solo si tienen su propio umbral.
  if (family !== "swim" && np && t.ftp) return result(np / t.ftp, "power");

  if (family === "run" && a.distanceM && t.thresholdPace) {
    const speed = a.distanceM / a.durationS;
    return result(speed / (1000 / t.thresholdPace), "pace");
  }

  if (family === "swim" && a.distanceM && t.css) {
    const speed = a.distanceM / a.durationS;
    return result(speed / (100 / t.css), "swim");
  }

  if (t.lthr && a.hrSamples && a.hrSamples.length > 60) {
    // hrTSS por muestra: suma de (FC/LTHR)² · dt. Ignora huecos y lecturas absurdas.
    let acc = 0;
    let n = 0;
    for (const hr of a.hrSamples) {
      if (hr && hr > 30 && hr < 240) {
        acc += (hr / t.lthr) ** 2;
        n++;
      }
    }
    if (n > 0) {
      const intensity = Math.sqrt(acc / n);
      return result(intensity, "heart_rate");
    }
  }

  if (t.lthr && a.avgHr) return result(a.avgHr / t.lthr, "heart_rate");

  if (a.rpe) return result(rpeToIf(a.rpe), "rpe");

  // Sin datos: intensidad moderada por defecto.
  return result(a.sport === "strength" || a.sport === "mobility" ? 0.6 : 0.7, "estimated");
}

// ---------------------------------------------------------------------------
// Estimación de entrenos planificados
// ---------------------------------------------------------------------------

const DEFAULT_IF_BY_KIND: Record<Step["kind"], number> = {
  warmup: 0.6,
  active: 0.8,
  recovery: 0.55,
  rest: 0.4,
  cooldown: 0.55,
  other: 0.65,
};

/** Zonas -> IF aproximado (punto medio de cada zona). */
const ZONE_IF = [0.5, 0.65, 0.82, 0.97, 1.1, 1.3, 1.6];

/** IF del objetivo de un paso (relativo al umbral), o null si no se puede saber. */
export function targetIntensity(target: StepTarget, sport: Sport, athlete: AthleteThresholds): number | null {
  const t = resolveThresholds(athlete, athlete.zones, sport);
  const mid = (target.low + target.high) / 2;
  const family = thresholdFamily(sport);
  switch (target.unit) {
    case "pct_ftp":
    case "pct_lthr":
    case "pct_threshold_pace":
    case "pct_css":
      return mid;
    case "watts":
      return t.ftp ? mid / t.ftp : null;
    case "bpm":
      return t.lthr ? mid / t.lthr : null;
    case "pct_max_hr":
      // Sin LTHR se asume LTHR ≈ 90 % del pulso máximo.
      return t.maxHr && t.lthr ? (mid * t.maxHr) / t.lthr : mid / 0.9;
    case "pace": {
      if (mid <= 0) return null;
      if (family === "swim") return t.css ? t.css / mid : null;
      return t.thresholdPace ? t.thresholdPace / mid : null;
    }
    case "rpe":
      return rpeToIf(mid);
    case "zone": {
      const kind = target.metric === "power" ? "power" : target.metric === "heart_rate" ? "hr" : target.metric === "pace" ? "pace" : null;
      const fromZones = kind && athlete.zones ? zoneIntensity(kind, mid, athlete.zones, sport, t) : null;
      if (fromZones) return fromZones;
      return ZONE_IF[Math.max(0, Math.min(ZONE_IF.length - 1, Math.round(mid) - 1))]!;
    }
    case "rpm":
      return null;
  }
}

/** Velocidad umbral (m/s) del deporte, para convertir distancia en tiempo. */
function thresholdSpeed(sport: Sport, athlete: AthleteThresholds): number {
  const t = resolveThresholds(athlete, athlete.zones, sport);
  switch (thresholdFamily(sport)) {
    case "run":
      return t.thresholdPace ? 1000 / t.thresholdPace : 1000 / 300; // 5:00/km
    case "swim":
      return t.css ? 100 / t.css : 100 / 110; // 1:50/100 m
    case "bike":
      return 36 / 3.6; // ~36 km/h a umbral en llano
    default:
      return 1000 / 420;
  }
}

export interface StepEstimate {
  durationS: number;
  distanceM: number | null;
  intensity: number;
}

const OPEN_STEP_S = 300;

export function estimateStep(step: Step, sport: Sport, t: AthleteThresholds): StepEstimate {
  const intensity =
    (step.target && targetIntensity(step.target, sport, t)) ?? DEFAULT_IF_BY_KIND[step.kind];
  const d = step.duration;
  if (d.type === "time") {
    const speed = thresholdSpeed(sport, t) * intensity;
    return { durationS: d.seconds, distanceM: sport === "strength" ? null : d.seconds * speed, intensity };
  }
  if (d.type === "distance") {
    let speed: number;
    if (step.target?.unit === "pace" && step.target.low > 0) {
      const pace = (step.target.low + step.target.high) / 2;
      speed = (thresholdFamily(sport) === "swim" ? 100 : 1000) / pace;
    } else {
      speed = thresholdSpeed(sport, t) * Math.max(0.4, intensity);
    }
    return { durationS: d.meters / speed, distanceM: d.meters, intensity };
  }
  return { durationS: OPEN_STEP_S, distanceM: null, intensity };
}

export interface StructureEstimate {
  durationS: number;
  distanceM: number;
  tss: number;
  intensityFactor: number;
}

/** Duración, distancia, TSS e IF estimados de un entreno estructurado. */
export function estimateStructure(
  structure: WorkoutStructure,
  sport: Sport,
  t: AthleteThresholds,
): StructureEstimate {
  let durationS = 0;
  let distanceM = 0;
  let load = 0; // Σ horas · IF^exp
  const exp = thresholdFamily(sport) === "swim" ? 3 : 2;
  for (const step of flattenStructure(structure)) {
    const e = estimateStep(step, sport, t);
    durationS += e.durationS;
    distanceM += e.distanceM ?? 0;
    load += (e.durationS / 3600) * e.intensity ** exp;
  }
  const hours = durationS / 3600;
  const intensityFactor = hours > 0 ? (load / hours) ** (1 / exp) : 0;
  return {
    durationS: Math.round(durationS),
    distanceM: Math.round(distanceM),
    tss: round1(load * 100),
    intensityFactor: round3(intensityFactor),
  };
}

// ---------------------------------------------------------------------------
// Performance Management Chart
// ---------------------------------------------------------------------------

export interface PmcDay {
  date: IsoDate;
  tss: number;
  ctl: number;
  atl: number;
  tsb: number;
}

export interface PmcOptions {
  ctlDays?: number;
  atlDays?: number;
  initialCtl?: number;
  initialAtl?: number;
}

/**
 * Calcula CTL/ATL/TSB día a día entre `from` y `to` (incluidos) a partir del TSS
 * diario. Para que el CTL sea fiable, `from` debería quedar ~3 meses antes del
 * periodo que se quiere mostrar.
 */
export function computePmc(
  dailyTss: ReadonlyMap<IsoDate, number> | Record<IsoDate, number>,
  from: IsoDate,
  to: IsoDate,
  opts: PmcOptions = {},
): PmcDay[] {
  const get = (d: IsoDate) =>
    dailyTss instanceof Map ? (dailyTss.get(d) ?? 0) : ((dailyTss as Record<string, number>)[d] ?? 0);
  const kCtl = 1 / (opts.ctlDays ?? 42);
  const kAtl = 1 / (opts.atlDays ?? 7);
  let ctl = opts.initialCtl ?? 0;
  let atl = opts.initialAtl ?? 0;
  const out: PmcDay[] = [];
  for (const date of eachDay(from, to)) {
    const tss = get(date);
    const tsb = ctl - atl; // la forma de hoy es la de ayer
    ctl += (tss - ctl) * kCtl;
    atl += (tss - atl) * kAtl;
    out.push({ date, tss: round1(tss), ctl: round1(ctl), atl: round1(atl), tsb: round1(tsb) });
  }
  return out;
}

/** Variación de CTL en la última semana (ramp rate). */
export function rampRate(pmc: readonly PmcDay[]): number {
  if (pmc.length < 8) return 0;
  return round1(pmc[pmc.length - 1]!.ctl - pmc[pmc.length - 8]!.ctl);
}

/** Primer día desde el que calcular el PMC para que el CTL de `from` esté asentado. */
export function pmcWarmupStart(from: IsoDate, days = 120): IsoDate {
  return addDays(from, -days);
}
