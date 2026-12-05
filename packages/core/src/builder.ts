import { thresholdFamily, type Sport } from "./sports.js";
import type { Step, StepKind, StepTarget, StructureItem, TargetUnit, WorkoutStructure } from "./structure.js";

/**
 * Piezas del constructor de entrenos por pasos, compartidas por la web y la app:
 * qué objetivos tiene cada deporte, valores por defecto y pasos nuevos.
 */

export const TARGET_UNIT_INFO: Record<TargetUnit, { label: string; metric: StepTarget["metric"]; pct?: boolean; pace?: boolean }> = {
  pct_ftp: { label: "% FTP / CP", metric: "power", pct: true },
  watts: { label: "Vatios", metric: "power" },
  pct_lthr: { label: "% FC umbral", metric: "heart_rate", pct: true },
  pct_max_hr: { label: "% FC máx", metric: "heart_rate", pct: true },
  bpm: { label: "Pulsaciones", metric: "heart_rate" },
  pct_threshold_pace: { label: "% ritmo umbral", metric: "pace", pct: true },
  pct_css: { label: "% CSS", metric: "pace", pct: true },
  pace: { label: "Ritmo", metric: "pace", pace: true },
  rpm: { label: "Cadencia", metric: "cadence" },
  rpe: { label: "RPE", metric: "rpe" },
  zone: { label: "Zona", metric: "heart_rate" },
};

/** Opción de objetivo: una unidad o «zone:<métrica>» (zonas de Ajustes → Zonas). */
export type TargetOption = TargetUnit | `zone:${"heart_rate" | "power" | "pace"}`;

const ZONE_OPTION_LABEL = { heart_rate: "Zona FC", power: "Zona potencia", pace: "Zona ritmo" } as const;

export function targetOptionLabel(o: TargetOption): string {
  return o.startsWith("zone:") ? ZONE_OPTION_LABEL[o.slice(5) as keyof typeof ZONE_OPTION_LABEL] : TARGET_UNIT_INFO[o as TargetUnit].label;
}

/** Objetivos que tienen sentido en cada deporte, el principal primero. */
export function targetOptionsFor(sport: Sport): TargetOption[] {
  switch (thresholdFamily(sport)) {
    case "bike":
      return ["pct_ftp", "watts", "zone:power", "pct_lthr", "bpm", "zone:heart_rate", "rpe"];
    case "run":
      // Potencia de carrera (Stryd): usa la CP de la disciplina «Carrera» en Zonas.
      return ["pct_threshold_pace", "pace", "zone:pace", "pct_ftp", "watts", "zone:power", "pct_lthr", "bpm", "zone:heart_rate", "rpe"];
    case "swim":
      return ["pct_css", "pace", "zone:pace", "rpe"];
    default:
      return ["pct_lthr", "pct_max_hr", "bpm", "zone:heart_rate", "pct_ftp", "watts", "zone:power", "rpe"];
  }
}

export function targetUnitsFor(sport: Sport): TargetUnit[] {
  return targetOptionsFor(sport).filter((o): o is TargetUnit => !o.startsWith("zone:"));
}

export function targetOptionOf(target: StepTarget | undefined): TargetOption | "" {
  if (!target) return "";
  if (target.unit !== "zone") return target.unit;
  const m = target.metric === "power" || target.metric === "pace" ? target.metric : "heart_rate";
  return `zone:${m}`;
}

/** Objetivo nuevo con valores razonables al elegir una opción. */
export function targetFromOption(opt: TargetOption): StepTarget {
  if (opt.startsWith("zone:")) return { metric: opt.slice(5) as StepTarget["metric"], unit: "zone", low: 2, high: 2 };
  const unit = opt as TargetUnit;
  const i = TARGET_UNIT_INFO[unit];
  const defaults: Record<string, [number, number]> = { pct: [0.7, 0.8], pace: [300, 280], rpe: [5, 6], zone: [2, 2], watts: [180, 200], bpm: [140, 150], rpm: [85, 95] };
  const [low, high] = i.pct ? defaults.pct! : i.pace ? defaults.pace! : (defaults[unit] ?? [0, 0]);
  return { metric: i.metric, unit, low, high };
}

export function defaultStructure(sport: Sport): WorkoutStructure {
  const unit = targetUnitsFor(sport)[0]!;
  const metric = TARGET_UNIT_INFO[unit].metric;
  const primaryMetric = metric === "cadence" ? "heart_rate" : metric;
  return { primaryMetric, items: [] };
}

/** Paso nuevo con el objetivo principal del deporte (fracciones del umbral). */
export function newStep(sport: Sport, kind: StepKind, seconds: number, low: number, high: number): Step {
  const unit = targetUnitsFor(sport)[0]!;
  return { type: "step", kind, duration: { type: "time", seconds }, target: { metric: TARGET_UNIT_INFO[unit].metric, unit, low, high } };
}

/** Bloques que ofrecen los botones del constructor. */
export const BUILDER_PRESETS: { label: string; make: (sport: Sport) => StructureItem }[] = [
  { label: "Calentamiento", make: (s) => newStep(s, "warmup", 600, 0.55, 0.65) },
  { label: "Paso", make: (s) => newStep(s, "active", 300, 0.85, 0.9) },
  { label: "Repetición", make: (s) => ({ type: "repeat", count: 4, steps: [newStep(s, "active", 240, 1.0, 1.05), newStep(s, "recovery", 120, 0.5, 0.6)] }) },
  { label: "Vuelta a la calma", make: (s) => newStep(s, "cooldown", 600, 0.5, 0.6) },
];
