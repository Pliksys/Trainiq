import type { AthleteThresholds } from "./athlete.js";
import { formatPace } from "./format.js";
import { estimateStep } from "./metrics.js";
import { thresholdFamily, type Sport } from "./sports.js";
import { flattenStructure, type Step, type StepKind, type WorkoutStructure } from "./structure.js";
import { absoluteTarget, formatAbsoluteTarget, type AbsoluteTarget } from "./targets.js";

/**
 * Cumplimiento paso a paso: cada paso planificado frente a lo hecho (duración, media de la
 * métrica del objetivo y % del tiempo dentro del objetivo). Los pasos se emparejan con las
 * vueltas del reloj (al ejecutar el entreno en Garmin, cada paso es una vuelta); si no cuadran,
 * por tiempo desde el inicio con la duración estimada de cada paso.
 */

/** Vuelta del reloj (lo que se usa de ella). */
export interface StepLap {
  startOffsetS: number;
  durationS: number;
  distanceM: number | null;
  avgHr: number | null;
  avgPower: number | null;
  avgSpeed: number | null;
}

/** Series por segundo (lo que se usa de ellas). */
export interface StepStreams {
  t: number[];
  hr?: (number | null)[];
  power?: (number | null)[];
  speed?: (number | null)[];
}

export type StepColor = "green" | "yellow" | "orange";

export interface StepResult {
  /** Posición en la lista plana de pasos (0…). */
  index: number;
  kind: StepKind;
  name: string | null;
  /** Repetición dentro de su bloque («2/3»), si viene de uno. */
  rep: string | null;
  planned: { durationS: number | null; distanceM: number | null; target: AbsoluteTarget | null; targetLabel: string | null };
  done: { startS: number; durationS: number; distanceM: number | null; avg: number | null; avgLabel: string | null };
  /** Hecho / planificado en % (duración, o distancia si el paso es por distancia). */
  amountPct: number | null;
  /** % del tiempo dentro del objetivo (±3 %); con la media de la vuelta si no hay series. */
  inTargetPct: number | null;
  color: StepColor;
}

export interface StepCompliance {
  method: "laps" | "time";
  steps: StepResult[];
  /** Nota global 0–100: media ponderada por duración de cantidad × tiempo en objetivo, en los pasos con objetivo. */
  score: number | null;
  /** Pasos planificados que no llegaron a hacerse (la actividad terminó antes). */
  missing: number;
}

const TOLERANCE = 0.03;

/** Valor de la serie en las unidades del objetivo (W, ppm o ritmo en s/km o s/100 m). */
function seriesFor(target: AbsoluteTarget, streams: StepStreams | null | undefined, sport: Sport): ((i: number) => number | null) | null {
  if (!streams) return null;
  if (target.unit === "W" && streams.power) return (i) => streams.power![i] ?? null;
  if (target.unit === "bpm" && streams.hr) return (i) => streams.hr![i] ?? null;
  if ((target.unit === "s/km" || target.unit === "s/100m") && streams.speed) {
    const per = thresholdFamily(sport) === "swim" ? 100 : 1000;
    return (i) => {
      const v = streams.speed![i];
      return v != null && v > 0.3 ? per / v : null;
    };
  }
  return null;
}

function lapValue(target: AbsoluteTarget, lap: StepLap | undefined, sport: Sport): number | null {
  if (!lap) return null;
  if (target.unit === "W") return lap.avgPower;
  if (target.unit === "bpm") return lap.avgHr;
  if ((target.unit === "s/km" || target.unit === "s/100m") && lap.avgSpeed) return (thresholdFamily(sport) === "swim" ? 100 : 1000) / lap.avgSpeed;
  return null;
}

const inRange = (v: number, t: AbsoluteTarget) => v >= t.low * (1 - TOLERANCE) && v <= t.high * (1 + TOLERANCE);

function label(v: number | null, t: AbsoluteTarget | null): string | null {
  if (v == null || !t) return null;
  if (t.unit === "s/km" || t.unit === "s/100m") return `${formatPace(v)} ${t.unit === "s/km" ? "/km" : "/100m"}`;
  return `${Math.round(v)} ${t.unit === "bpm" ? "ppm" : t.unit}`;
}

function colorOf(amountPct: number | null, inTargetPct: number | null): StepColor {
  const amountOk = amountPct == null ? null : amountPct >= 90 && amountPct <= 110 ? 2 : amountPct >= 75 && amountPct <= 125 ? 1 : 0;
  const targetOk = inTargetPct == null ? null : inTargetPct >= 70 ? 2 : inTargetPct >= 40 ? 1 : 0;
  const worst = Math.min(amountOk ?? 2, targetOk ?? 2);
  return worst === 2 ? "green" : worst === 1 ? "yellow" : "orange";
}

/** Pasos con su repetición («2/3»). */
function labelledSteps(structure: WorkoutStructure): { step: Step; rep: string | null }[] {
  const out: { step: Step; rep: string | null }[] = [];
  for (const item of structure.items) {
    if (item.type === "step") out.push({ step: item, rep: null });
    else for (let r = 0; r < item.count; r++) for (const s of item.steps) out.push({ step: s, rep: `${r + 1}/${item.count}` });
  }
  return out;
}

/** Vueltas que corresponden a pasos: descarta una última vuelta de menos de 20 s (al parar el reloj). */
function usableLaps(laps: readonly StepLap[], steps: number): StepLap[] | null {
  if (laps.length === steps) return [...laps];
  if (laps.length === steps + 1 && laps[laps.length - 1]!.durationS < 20) return laps.slice(0, -1);
  return null;
}

/**
 * Cumplimiento por pasos. Null si el entreno no tiene pasos o no hay ni vueltas ni series con
 * las que comparar.
 */
export function stepCompliance(
  structure: WorkoutStructure | null | undefined,
  sport: Sport,
  athlete: AthleteThresholds,
  activity: { durationS: number; laps?: readonly StepLap[] | null },
  streams?: StepStreams | null,
): StepCompliance | null {
  if (!structure?.items.length) return null;
  const plan = labelledSteps(structure);
  if (plan.length !== flattenStructure(structure).length) return null;
  const laps = usableLaps(activity.laps ?? [], plan.length);
  if (!laps && !streams?.t.length) return null;

  const results: StepResult[] = [];
  let cursor = 0;
  let missing = 0;
  for (let i = 0; i < plan.length; i++) {
    const { step, rep } = plan[i]!;
    const est = estimateStep(step, sport, athlete);
    const lap = laps?.[i];
    const start = lap ? lap.startOffsetS : cursor;
    const plannedDur = step.duration.type === "time" ? step.duration.seconds : step.duration.type === "distance" ? null : null;
    // Sin vueltas, cada paso dura lo estimado (un paso «hasta pulsar vuelta» no se puede ubicar: se para ahí).
    const dur = lap ? lap.durationS : step.duration.type === "open" ? 0 : Math.min(est.durationS, Math.max(0, activity.durationS - start));
    if (!lap && (dur <= 0 || start >= activity.durationS)) {
      missing = plan.length - i;
      break;
    }
    cursor = start + dur;

    const target = step.target ? absoluteTarget(step.target, sport, athlete) : null;
    const read = target ? seriesFor(target, streams, sport) : null;
    let avg: number | null = null;
    let inTargetPct: number | null = null;
    if (target && read && streams) {
      let sum = 0;
      let n = 0;
      let inside = 0;
      for (let k = 0; k < streams.t.length; k++) {
        const t = streams.t[k]!;
        if (t < start) continue;
        if (t >= start + dur) break;
        const v = read(k);
        if (v == null || v <= 0) continue;
        sum += v;
        n++;
        if (inRange(v, target)) inside++;
      }
      if (n) {
        avg = sum / n;
        inTargetPct = Math.round((inside / n) * 100);
      }
    }
    if (target && avg == null) {
      avg = lapValue(target, lap, sport);
      if (avg != null) inTargetPct = inRange(avg, target) ? 100 : 0;
    }

    const doneDist = lap?.distanceM ?? null;
    const amountPct =
      step.duration.type === "time"
        ? Math.round((dur / step.duration.seconds) * 100)
        : step.duration.type === "distance" && doneDist != null
          ? Math.round((doneDist / step.duration.meters) * 100)
          : null;

    results.push({
      index: i,
      kind: step.kind,
      name: step.name ?? null,
      rep,
      planned: {
        durationS: plannedDur ?? (step.duration.type === "open" ? null : est.durationS),
        distanceM: step.duration.type === "distance" ? step.duration.meters : null,
        target,
        targetLabel: target ? formatAbsoluteTarget(target) : null,
      },
      done: { startS: start, durationS: dur, distanceM: doneDist, avg, avgLabel: label(avg, target) },
      amountPct,
      inTargetPct,
      color: colorOf(amountPct, inTargetPct),
    });
  }

  // Nota: pasos con objetivo, ponderados por su duración planificada; los no hechos cuentan 0.
  let w = 0;
  let acc = 0;
  for (let i = 0; i < plan.length; i++) {
    const { step } = plan[i]!;
    if (!step.target || step.kind === "recovery" || step.kind === "rest") continue;
    const weight = estimateStep(step, sport, athlete).durationS || 1;
    const r = results[i];
    w += weight;
    if (!r) continue;
    const amount = r.amountPct == null ? 1 : Math.min(r.amountPct, 100) / 100;
    const inside = r.inTargetPct == null ? 1 : r.inTargetPct / 100;
    acc += weight * amount * inside;
  }
  return { method: laps ? "laps" : "time", steps: results, score: w ? Math.round((acc / w) * 100) : null, missing };
}
