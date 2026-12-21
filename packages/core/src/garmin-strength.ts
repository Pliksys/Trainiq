import { z } from "zod";
import { GARMIN_EXERCISES } from "./garmin-exercises.js";
import type { Sport } from "./sports.js";
import {
  performedStrength,
  strengthSequence,
  summarizeStrength,
  type ExerciseCategory,
  type StrengthExerciseEntry,
  type StrengthResult,
  type StrengthSet,
  type StrengthWorkout,
} from "./strength.js";

/**
 * Entreno de fuerza o movilidad de Trainiq → entreno de Fuerza de Garmin Connect
 * (`sportType` strength_training): un paso por serie con el ejercicio del catálogo de Garmin,
 * las repeticiones (o el tiempo) y el peso, y los descansos. En el reloj sale como la
 * actividad Fuerza: ejercicio a ejercicio, con su animación, y cuenta las repeticiones.
 *
 * La movilidad también va como Fuerza: Garmin tiene un deporte «Movilidad», pero relojes como
 * el Forerunner 965 no lo admiten en los entrenos.
 */

const isName = /^[A-Z0-9_]*$/;
let cache: Map<string, Set<string>> | undefined;
/** Catálogo por categoría (perezoso: la web no lo carga si no lo usa). */
const catalog = () => (cache ??= new Map(Object.entries(GARMIN_EXERCISES).map(([cat, names]) => [cat, new Set(names.split(" "))])));

/** ¿Acepta Garmin este par categoría / ejercicio? Nombre vacío = la categoría sola. */
export function isGarminExercise(category: string, name: string): boolean {
  return catalog().get(category)?.has(name) ?? false;
}

/** Ejercicio del catálogo de Garmin (`name` vacío = solo la categoría). */
export const GarminExercise = z
  .object({
    category: z.string().regex(isName).max(60),
    name: z.string().regex(isName).max(80).default(""),
  })
  .refine((g) => isGarminExercise(g.category, g.name), { message: "Ejercicio que no está en el catálogo de Garmin (búscalo con search_garmin_exercises)" });
export type GarminExercise = z.infer<typeof GarminExercise>;

/** Busca en el catálogo de Garmin por palabras en inglés («hip flexor», «band row»...). */
export function searchGarminExercises(query: string, limit = 50): GarminExercise[] {
  const words = query.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const out: GarminExercise[] = [];
  for (const [category, names] of catalog()) {
    for (const name of names) {
      const text = `${category} ${name}`;
      if (words.every((w) => text.includes(w))) out.push({ category, name });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Si el ejercicio no tiene equivalente en Garmin: la categoría más parecida. */
export const GARMIN_FALLBACK: Record<ExerciseCategory, GarminExercise> = {
  squat: { category: "SQUAT", name: "SQUAT" },
  hinge: { category: "DEADLIFT", name: "" },
  lunge: { category: "LUNGE", name: "LUNGE" },
  push: { category: "BENCH_PRESS", name: "" },
  pull: { category: "ROW", name: "ROW" },
  core: { category: "CORE", name: "" },
  carry: { category: "CARRY", name: "" },
  plyometric: { category: "PLYO", name: "" },
  olympic: { category: "OLYMPIC_LIFT", name: "" },
  isolation: { category: "TOTAL_BODY", name: "" },
  mobility: { category: "WARM_UP", name: "" },
  cardio: { category: "CARDIO", name: "" },
};

/** Deportes cuyos entrenos de fuerza (bloques) se pueden enviar. */
export function garminSupportsStrength(sport: Sport): boolean {
  return sport === "strength" || sport === "mobility";
}

/** Lo que hace falta de cada ejercicio del entreno. */
export interface GarminExerciseInfo {
  category: ExerciseCategory;
  garmin?: GarminExercise | null;
}

export interface GarminStrengthInput {
  title: string;
  description?: string | null;
  strength: StrengthWorkout;
}

type Json = Record<string, unknown>;

const STRENGTH = { sportTypeId: 5, sportTypeKey: "strength_training", displayOrder: 5 };
const NO_TARGET = { workoutTargetTypeId: 1, workoutTargetTypeKey: "no.target", displayOrder: 1 };
const KG = { unitId: 8, unitKey: "kilogram", factor: 1000 };
const COND = {
  lap: { conditionTypeId: 1, conditionTypeKey: "lap.button", displayOrder: 1, displayable: true },
  time: { conditionTypeId: 2, conditionTypeKey: "time", displayOrder: 2, displayable: true },
  distance: { conditionTypeId: 3, conditionTypeKey: "distance", displayOrder: 3, displayable: true },
  reps: { conditionTypeId: 10, conditionTypeKey: "reps", displayOrder: 10, displayable: true },
};

/** Una serie de un ejercicio y el descanso que la sigue (null = hasta pulsar vuelta; 0 = sin descanso). */
interface Unit {
  ex: StrengthExerciseEntry;
  set: StrengthSet;
  rest: number | null;
}

const unitKey = (u: Unit) => JSON.stringify([u.ex.exerciseId, u.ex.name, u.ex.notes, u.ex.perSide, u.ex.perDumbbell, u.set, u.rest]);

function describeSet(ex: StrengthExerciseEntry, set: StrengthSet): string {
  const parts: string[] = [ex.name ?? ex.exerciseId];
  if (ex.perSide) parts.push("por lado");
  if (set.setType === "warmup") parts.push("calentamiento");
  if (set.setType === "amrap") parts.push("AMRAP");
  if (set.setType === "failure") parts.push("al fallo");
  if (set.setType === "dropset") parts.push("drop set");
  if (set.load?.type === "kg" && ex.perDumbbell) parts.push("kg por mancuerna");
  if (set.load?.type === "pct_1rm") parts.push(`${Math.round(set.load.value * 100)} % 1RM`);
  if (set.load?.type === "rir") parts.push(`RIR ${set.load.value}`);
  if (set.load?.type === "bodyweight") parts.push("peso corporal");
  if (set.rpe) parts.push(`RPE ${set.rpe}`);
  if (set.tempo) parts.push(`tempo ${set.tempo}`);
  if (ex.notes) parts.push(ex.notes);
  return parts.join(" · ").slice(0, 500);
}

export function toGarminStrengthWorkout(w: GarminStrengthInput, exercises: Readonly<Record<string, GarminExerciseInfo>>): Json {
  let order = 0;

  const exerciseStep = ({ ex, set }: Unit): Json => {
    const info = exercises[ex.exerciseId];
    const garmin = info?.garmin ?? GARMIN_FALLBACK[info?.category ?? "isolation"];
    const open = set.setType === "amrap" || set.setType === "failure";
    const end =
      !open && set.reps
        ? { condition: COND.reps, value: set.reps }
        : !open && set.durationS
          ? { condition: COND.time, value: set.durationS }
          : !open && set.distanceM
            ? { condition: COND.distance, value: set.distanceM }
            : { condition: COND.lap, value: null };
    const warmup = set.setType === "warmup";
    return {
      type: "ExecutableStepDTO",
      stepOrder: ++order,
      stepType: warmup ? { stepTypeId: 1, stepTypeKey: "warmup", displayOrder: 1 } : { stepTypeId: 3, stepTypeKey: "interval", displayOrder: 3 },
      endCondition: end.condition,
      endConditionValue: end.value,
      targetType: NO_TARGET,
      category: garmin.category,
      exerciseName: garmin.name,
      ...(set.load?.type === "kg" ? { weightValue: set.load.value, weightUnit: KG } : {}),
      description: describeSet(ex, set),
    };
  };

  const restStep = (seconds: number | null): Json => ({
    type: "ExecutableStepDTO",
    stepOrder: ++order,
    stepType: { stepTypeId: 5, stepTypeKey: "rest", displayOrder: 5 },
    endCondition: seconds == null ? COND.lap : COND.time,
    endConditionValue: seconds,
    targetType: NO_TARGET,
  });

  const unitSteps = (units: Unit[]): Json[] =>
    units.flatMap((u) => {
      const steps = [exerciseStep(u)];
      if (u.rest !== 0) steps.push(restStep(u.rest));
      return steps;
    });

  const repeat = (count: number, units: Unit[]): Json => {
    const groupOrder = ++order;
    return {
      type: "RepeatGroupDTO",
      stepOrder: groupOrder,
      stepType: { stepTypeId: 6, stepTypeKey: "repeat", displayOrder: 6 },
      numberOfIterations: count,
      endCondition: { conditionTypeId: 7, conditionTypeKey: "iterations", displayOrder: 7, displayable: false },
      endConditionValue: count,
      smartRepeat: false,
      skipLastRestStep: false,
      workoutSteps: unitSteps(units),
    };
  };

  const steps: Json[] = [];
  for (const block of w.strength.blocks) {
    if (block.type === "single") {
      // Series iguales seguidas → un grupo «N veces» (como los entrenos de fuerza de Garmin).
      const units: Unit[] = block.exercises.flatMap((ex) => ex.sets.map((set) => ({ ex, set, rest: set.restS ?? null })));
      for (let i = 0; i < units.length; ) {
        let j = i + 1;
        while (j < units.length && unitKey(units[j]!) === unitKey(units[i]!)) j++;
        if (j - i > 1) steps.push(repeat(j - i, [units[i]!]));
        else steps.push(...unitSteps([units[i]!]));
        i = j;
      }
      continue;
    }
    // Superserie/circuito: la ronda r hace la serie r de cada ejercicio (o la última).
    const rounds = block.rounds ?? Math.max(...block.exercises.map((e) => e.sets.length));
    const roundUnits = (r: number): Unit[] =>
      block.exercises.map((ex, i) => {
        const set = ex.sets[Math.min(r, ex.sets.length - 1)]!;
        const last = i === block.exercises.length - 1;
        return { ex, set, rest: last ? (block.restBetweenRoundsS ?? null) : (set.restS ?? 0) };
      });
    const all = Array.from({ length: rounds }, (_, r) => roundUnits(r));
    const same = all.every((units) => units.map(unitKey).join() === all[0]!.map(unitKey).join());
    if (same && rounds > 1) steps.push(repeat(rounds, all[0]!));
    else for (const units of all) steps.push(...unitSteps(units));
  }

  // Sin descanso tras la última serie.
  const last = steps.at(-1);
  if (last?.type === "RepeatGroupDTO") {
    const inner = last.workoutSteps as Json[];
    if ((inner.at(-1)?.stepType as Json | undefined)?.stepTypeKey === "rest") last.skipLastRestStep = true;
  } else if ((last?.stepType as Json | undefined)?.stepTypeKey === "rest") {
    steps.pop();
  }

  return {
    workoutName: w.title.slice(0, 80),
    ...(w.description ? { description: w.description.slice(0, 1000) } : {}),
    sportType: STRENGTH,
    estimatedDurationInSecs: summarizeStrength(w.strength).durationS,
    workoutSegments: [{ segmentOrder: 1, sportType: STRENGTH, workoutSteps: steps }],
  };
}

/** Una serie hecha, lista para la actividad de Fuerza de Garmin. */
export interface GarminDoneSet {
  garmin: GarminExercise;
  reps: number | null;
  loadKg: number | null;
  /** Segundos desde el inicio de la sesión. */
  startS: number;
  durationS: number;
  /** Descanso que la sigue (0 = sin descanso). */
  restS: number;
}

const SECONDS_PER_REP = 3;
const DEFAULT_SET_S = 30;
/** Como mucho, esta parte de la sesión son series (el resto, descansos y cambios). */
const MAX_ACTIVE_SHARE = 0.85;

/**
 * Las series hechas en Trainiq, en el orden en que se hicieron, para subir la sesión a Garmin.
 * Trainiq no apunta a qué hora se hizo cada una: los tiempos son estimados (la duración de la
 * serie o 3 s por repetición, y el resto repartido según los descansos previstos) y siempre
 * suman la duración de la sesión.
 */
export function garminDoneSets(
  planned: StrengthWorkout,
  result: StrengthResult,
  durationS: number,
  exercises: Readonly<Record<string, GarminExerciseInfo>>,
): GarminDoneSet[] {
  const workout = performedStrength(planned, result);
  const logs = new Map(result.sets.map((s) => [`${s.blockIdx}:${s.exIdx}:${s.setIdx}`, s]));
  const done = strengthSequence(workout).flatMap((step) => {
    const log = logs.get(`${step.blockIdx}:${step.exIdx}:${step.setIdx}`);
    if (!log?.done) return [];
    const entry = workout.blocks[step.blockIdx]!.exercises[step.exIdx]!;
    const info = exercises[step.exerciseId];
    const reps = log.reps ?? step.set.reps ?? null;
    const seconds = log.durationS ?? step.set.durationS ?? (reps ? reps * SECONDS_PER_REP : DEFAULT_SET_S);
    return [
      {
        garmin: info?.garmin ?? GARMIN_FALLBACK[info?.category ?? "isolation"],
        reps,
        loadKg: log.loadKg ?? (step.set.load?.type === "kg" ? step.set.load.value : null),
        active: Math.max(1, seconds * (entry.perSide ? 2 : 1)),
        rest: step.restAfterS,
      },
    ];
  });
  if (!done.length) return [];

  const totalActive = done.reduce((a, s) => a + s.active, 0);
  const scale = Math.min(1, (durationS * (done.length > 1 ? MAX_ACTIVE_SHARE : 1)) / totalActive);
  const slack = Math.max(0, durationS - totalActive * scale);
  const totalRest = done.slice(0, -1).reduce((a, s) => a + s.rest, 0);
  let at = 0;
  return done.map((s, i) => {
    const last = i === done.length - 1;
    const active = s.active * scale;
    // Sin descansos previstos, el tiempo que sobra se reparte por igual.
    const rest = last ? 0 : totalRest > 0 ? (slack * s.rest) / totalRest : slack / (done.length - 1);
    const set = { garmin: s.garmin, reps: s.reps, loadKg: s.loadKg, startS: at, durationS: active, restS: rest };
    at += active + rest;
    return set;
  });
}
