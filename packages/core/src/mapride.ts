import type { AthleteThresholds } from "./athlete.js";
import { estimateStep, targetIntensity } from "./metrics.js";
import type { Sport } from "./sports.js";
import type { Step, StepTarget, WorkoutStructure } from "./structure.js";

/**
 * Entreno de bici de Trainiq → formato de entreno de MapRide (app de rodillo, repo
 * Pliksys/RodaMap: `packages/core/src/workout/model.ts`). Lista plana de pasos con las
 * repeticiones expandidas y el objetivo en fracción de FTP, para que MapRide lo lleve en
 * ERG con su propio FTP.
 *
 * - Potencia en % de FTP o zona: fracción de FTP (centro del rango).
 * - Potencia en vatios: vatios.
 * - Pulso, ritmo o RPE: no se pueden llevar en ERG; se estima la fracción de FTP
 *   equivalente (la misma que se usa para el TSS) y el objetivo original va en la etiqueta.
 * - Pasos por distancia o «hasta pulsar vuelta»: duración estimada.
 */

export type MapRideTarget = { kind: "ftp"; start: number; end: number } | { kind: "watts"; start: number; end: number } | { kind: "free" };

export interface MapRideStep {
  durationS: number;
  target: MapRideTarget;
  intensity: "warmup" | "active" | "rest" | "cooldown" | "free";
  label?: string;
  cadenceRpm?: number;
  repeat?: { index: number; of: number };
}

export interface MapRideWorkout {
  name: string;
  description?: string;
  author?: string;
  format: "mapride";
  steps: MapRideStep[];
}

export interface MapRideInput {
  title: string;
  sport: Sport;
  description?: string | null;
  structure: WorkoutStructure;
}

const INTENSITY: Record<Step["kind"], MapRideStep["intensity"]> = {
  warmup: "warmup",
  active: "active",
  recovery: "rest",
  rest: "rest",
  cooldown: "cooldown",
  other: "active",
};

const KIND_LABEL: Record<Step["kind"], string> = {
  warmup: "Calentamiento",
  active: "Intervalo",
  recovery: "Recuperación",
  rest: "Descanso",
  cooldown: "Vuelta a la calma",
  other: "Bloque",
};

const r3 = (x: number) => Math.round(x * 1000) / 1000;

function originalTarget(t: StepTarget): string {
  const range = (f: (v: number) => string) => (t.low === t.high || !t.high ? f(t.low) : `${f(t.low)}-${f(t.high)}`);
  switch (t.unit) {
    case "zone":
      return `Z${range((v) => String(Math.round(v)))} ${t.metric === "heart_rate" ? "pulso" : t.metric === "pace" ? "ritmo" : ""}`.trim();
    case "bpm":
      return `${range((v) => String(Math.round(v)))} ppm`;
    case "pct_lthr":
      return `${range((v) => String(Math.round(v * 100)))} % LTHR`;
    case "pct_max_hr":
      return `${range((v) => String(Math.round(v * 100)))} % FC máx`;
    case "rpe":
      return `RPE ${range((v) => String(v))}`;
    default:
      return "";
  }
}

function convertTarget(step: Step, sport: Sport, athlete: AthleteThresholds): { target: MapRideTarget; note?: string } {
  const t = step.target;
  if (!t || t.metric === "cadence") return { target: { kind: "free" } };
  if (t.metric === "power" && t.unit === "watts") {
    const w = Math.round((t.low + (t.high || t.low)) / 2);
    return { target: { kind: "watts", start: w, end: w } };
  }
  const f = targetIntensity(t, sport, athlete);
  if (f == null || f <= 0) return { target: { kind: "free" } };
  const frac = r3(f);
  return { target: { kind: "ftp", start: frac, end: frac }, note: t.metric === "power" ? undefined : originalTarget(t) };
}

function cadenceOf(step: Step): number | undefined {
  const c = step.target?.metric === "cadence" ? step.target : step.secondaryTarget?.metric === "cadence" ? step.secondaryTarget : null;
  return c && c.low > 0 ? Math.round((c.low + (c.high || c.low)) / 2) : undefined;
}

export function toMapRideWorkout(w: MapRideInput, athlete: AthleteThresholds): MapRideWorkout {
  const steps: MapRideStep[] = [];
  const add = (s: Step, repeat?: { index: number; of: number }) => {
    const { target, note } = convertTarget(s, w.sport, athlete);
    const intensity = target.kind === "free" && INTENSITY[s.kind] === "active" ? "free" : INTENSITY[s.kind];
    const label = [s.name?.trim() || KIND_LABEL[s.kind], note && `(${note})`].filter(Boolean).join(" ").slice(0, 60);
    const cadence = cadenceOf(s);
    steps.push({
      durationS: Math.max(1, Math.round(estimateStep(s, w.sport, athlete).durationS)),
      target,
      intensity,
      label,
      ...(cadence ? { cadenceRpm: cadence } : {}),
      ...(repeat ? { repeat } : {}),
    });
  };
  for (const item of w.structure.items) {
    if (item.type === "step") add(item);
    else for (let i = 1; i <= item.count; i++) for (const s of item.steps) add(s, { index: i, of: item.count });
  }
  return {
    name: w.title.slice(0, 80),
    ...(w.description ? { description: w.description.slice(0, 500) } : {}),
    author: "Trainiq",
    format: "mapride",
    steps,
  };
}
