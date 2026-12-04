import type { AthleteThresholds } from "./athlete.js";
import { formatPace } from "./format.js";
import { estimateStep } from "./metrics.js";
import { thresholdFamily, type Sport } from "./sports.js";
import { flattenStructure, type StepTarget, type WorkoutStructure } from "./structure.js";
import { computeZones, resolveThresholds, zoneBandsFor, type ComputedZone, type ZoneKind } from "./zones.js";

/**
 * Objetivos de los pasos en valores absolutos del atleta («10 min @ 130–156 W · Z1–Z2»)
 * y tiempo planificado o realizado en cada zona, como en la vista de TrainingPeaks.
 */

export type AbsoluteUnit = "W" | "bpm" | "s/km" | "s/100m" | "rpm";

export interface AbsoluteTarget {
  /** Tipo de zona al que corresponde (null en cadencia). */
  kind: ZoneKind | null;
  unit: AbsoluteUnit;
  /** low ≤ high. En ritmo, low es el más rápido (menos segundos). */
  low: number;
  high: number;
}

const KIND_OF_METRIC: Record<StepTarget["metric"], ZoneKind | null> = {
  power: "power",
  heart_rate: "hr",
  pace: "pace",
  cadence: null,
  rpe: null,
};

function paceUnit(sport: Sport): AbsoluteUnit {
  return thresholdFamily(sport) === "swim" ? "s/100m" : "s/km";
}

/** Zonas absolutas del atleta para un tipo y deporte; null si falta el umbral. */
export function athleteZones(kind: ZoneKind, sport: Sport, athlete: AthleteThresholds): ComputedZone[] | null {
  const t = resolveThresholds(athlete, athlete.zones, sport);
  const { basis, bands } = zoneBandsFor(kind, athlete.zones, sport);
  const threshold = kind === "power" ? t.ftp : kind === "pace" ? (thresholdFamily(sport) === "swim" ? t.css : t.thresholdPace) : null;
  return computeZones(basis, bands, { threshold, lthr: t.lthr, maxHr: t.maxHr, restHr: t.restHr });
}

function sorted(kind: ZoneKind | null, unit: AbsoluteUnit, a: number, b: number): AbsoluteTarget {
  return { kind, unit, low: Math.min(a, b || a), high: Math.max(a, b) };
}

/** Objetivo en W, ppm, ritmo o rpm. Null si no se puede (sin umbral, RPE…). */
export function absoluteTarget(target: StepTarget, sport: Sport, athlete: AthleteThresholds): AbsoluteTarget | null {
  const t = resolveThresholds(athlete, athlete.zones, sport);
  const { low, high } = target;
  switch (target.unit) {
    case "pct_ftp":
      return t.ftp ? sorted("power", "W", low * t.ftp, high * t.ftp) : null;
    case "watts":
      return sorted("power", "W", low, high);
    case "pct_lthr":
      return t.lthr ? sorted("hr", "bpm", low * t.lthr, high * t.lthr) : null;
    case "pct_max_hr":
      return t.maxHr ? sorted("hr", "bpm", low * t.maxHr, high * t.maxHr) : null;
    case "bpm":
      return sorted("hr", "bpm", low, high);
    case "pct_threshold_pace":
      // Fracción de la velocidad umbral: el ritmo es umbral / fracción.
      return t.thresholdPace && low > 0 ? sorted("pace", "s/km", t.thresholdPace / low, t.thresholdPace / (high || low)) : null;
    case "pct_css":
      return t.css && low > 0 ? sorted("pace", "s/100m", t.css / low, t.css / (high || low)) : null;
    case "pace":
      return sorted("pace", paceUnit(sport), low, high);
    case "rpm":
      return sorted(null, "rpm", low, high);
    case "rpe":
      return null;
    case "zone": {
      const kind = KIND_OF_METRIC[target.metric];
      const zones = kind && athleteZones(kind, sport, athlete);
      if (!kind || !zones) return null;
      const z1 = zones[Math.max(0, Math.min(zones.length - 1, Math.round(low) - 1))]!;
      const z2 = zones[Math.max(0, Math.min(zones.length - 1, Math.round(high || low) - 1))]!;
      const unit = kind === "power" ? "W" : kind === "hr" ? "bpm" : paceUnit(sport);
      // Zonas abiertas: se toma el otro límite.
      const a = z1.min ?? z1.max;
      const b = z2.max ?? z2.min;
      return a == null || b == null ? null : sorted(kind, unit, a, b);
    }
  }
}

/** Índice de la zona que contiene `value` (con zonas abiertas en los extremos). */
export function zoneIndex(zones: readonly ComputedZone[], value: number): number {
  // En ritmo `min` es el más rápido y las zonas van de lenta a rápida: vale la misma regla
  // porque cada zona es [min, max] en su unidad.
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i]!;
    if ((z.min == null || value >= z.min) && (z.max == null || value <= z.max)) return i;
  }
  // Fuera de rango o en un hueco entre zonas: la más cercana.
  let best = 0;
  let dist = Infinity;
  zones.forEach((z, i) => {
    const d = Math.min(...[z.min, z.max].filter((v): v is number => v != null).map((v) => Math.abs(v - value)));
    if (d < dist) {
      dist = d;
      best = i;
    }
  });
  return best;
}

/** Nombres de las zonas que abarca un objetivo absoluto: «Z2 Aeróbico» o «Z1 … – Z2 …». */
export function targetZoneNames(abs: AbsoluteTarget, sport: Sport, athlete: AthleteThresholds): string | null {
  if (!abs.kind) return null;
  const zones = athleteZones(abs.kind, sport, athlete);
  if (!zones?.length) return null;
  // Los límites se comparten entre zonas (140 W cierra Z1 y abre Z2): se mete un poco
  // cada extremo hacia dentro para que «140–190 W» sea solo Z2.
  const eps = Math.min(1, (abs.high - abs.low) / 4);
  const a = zoneIndex(zones, abs.low + eps);
  const b = zoneIndex(zones, abs.high - eps);
  const [from, to] = a <= b ? [a, b] : [b, a];
  return from === to ? zones[from]!.name : `${zones[from]!.name} – ${zones[to]!.name}`;
}

/** «130–156 W», «145–152 ppm», «4:45–4:30 /km», «85–95 rpm». */
export function formatAbsoluteTarget(abs: AbsoluteTarget): string {
  const r = (a: string, b: string) => (a === b ? a : `${a}–${b}`);
  switch (abs.unit) {
    case "s/km":
    case "s/100m":
      // Del más lento al más rápido, como en TrainingPeaks.
      return `${r(formatPace(abs.high), formatPace(abs.low))} ${abs.unit === "s/km" ? "/km" : "/100m"}`;
    default:
      return `${r(String(Math.round(abs.low)), String(Math.round(abs.high)))} ${abs.unit === "bpm" ? "ppm" : abs.unit}`;
  }
}

export interface TimeInZone {
  name: string;
  min: number | null;
  max: number | null;
  seconds: number;
}

export interface ZoneDistribution {
  kind: ZoneKind;
  unit: AbsoluteUnit;
  zones: TimeInZone[];
}

const empty = (zones: ComputedZone[]): TimeInZone[] => zones.map((z) => ({ ...z, seconds: 0 }));

/**
 * Tiempo planificado en cada zona: cada paso suma su duración estimada en la zona del
 * centro de su objetivo. Usa la métrica principal del entreno.
 */
export function plannedTimeInZones(structure: WorkoutStructure, sport: Sport, athlete: AthleteThresholds): ZoneDistribution | null {
  const kind: ZoneKind | null = structure.primaryMetric === "rpe" ? null : KIND_OF_METRIC[structure.primaryMetric];
  const zones = kind && athleteZones(kind, sport, athlete);
  if (!kind || !zones?.length) return null;
  const out = empty(zones);
  let any = false;
  for (const step of flattenStructure(structure)) {
    const target = [step.target, step.secondaryTarget].find((x) => x && KIND_OF_METRIC[x.metric] === kind);
    const abs = target && absoluteTarget(target, sport, athlete);
    if (!abs) continue;
    out[zoneIndex(zones, (abs.low + abs.high) / 2)]!.seconds += estimateStep(step, sport, athlete).durationS;
    any = true;
  }
  return any ? { kind, unit: unitOf(kind, sport), zones: out } : null;
}

function unitOf(kind: ZoneKind, sport: Sport): AbsoluteUnit {
  return kind === "power" ? "W" : kind === "hr" ? "bpm" : paceUnit(sport);
}

/**
 * Tiempo realizado en cada zona a partir de una serie (W, ppm o velocidad en m/s; la
 * velocidad se pasa a ritmo). `t` son segundos desde el inicio.
 */
export function actualTimeInZones(
  kind: ZoneKind,
  t: readonly number[],
  values: readonly (number | null)[] | undefined,
  sport: Sport,
  athlete: AthleteThresholds,
): ZoneDistribution | null {
  const zones = values && athleteZones(kind, sport, athlete);
  if (!values || !zones?.length) return null;
  const per = thresholdFamily(sport) === "swim" ? 100 : 1000;
  const out = empty(zones);
  let any = false;
  // Las series pueden venir reducidas: el tope de pausa es 30 s o 3 muestras.
  const cap = Math.max(30, t.length > 1 ? (3 * (t[t.length - 1]! - t[0]!)) / (t.length - 1) : 30);
  for (let i = 0; i < t.length - 1; i++) {
    let v = values[i];
    if (v == null || v <= 0) continue;
    if (kind === "pace") v = per / v;
    const dt = Math.min(cap, t[i + 1]! - t[i]!);
    out[zoneIndex(zones, v)]!.seconds += dt;
    any = true;
  }
  return any ? { kind, unit: unitOf(kind, sport), zones: out } : null;
}
