import type { AthleteThresholds } from "./athlete.js";
import type { Sport } from "./sports.js";
import type { Step, StepTarget, WorkoutStructure } from "./structure.js";
import { absoluteTarget, athleteZones } from "./targets.js";
import { thresholdFamily } from "./sports.js";

/**
 * Entreno estructurado de Trainiq → JSON de entreno de Garmin Connect
 * (`POST /workout-service/workout`), para que llegue al reloj como los de TrainingPeaks.
 *
 * Los objetivos van en valores absolutos del atleta (W, ppm, ritmo en m/s, rpm), así que
 * si cambia el umbral hay que volver a enviarlo. Sin umbral (o con RPE), el paso va sin
 * objetivo y la intensidad en la descripción del paso.
 */

const SPORTS: Partial<Record<Sport, { sportTypeId: number; sportTypeKey: string }>> = {
  run: { sportTypeId: 1, sportTypeKey: "running" },
  bike: { sportTypeId: 2, sportTypeKey: "cycling" },
  mtb: { sportTypeId: 2, sportTypeKey: "cycling" },
  swim: { sportTypeId: 4, sportTypeKey: "swimming" },
};

/** Deportes que se pueden enviar (los de resistencia con estructura). */
export function garminSupports(sport: Sport): boolean {
  return sport in SPORTS;
}

const STEP_TYPES: Record<Step["kind"], { stepTypeId: number; stepTypeKey: string }> = {
  warmup: { stepTypeId: 1, stepTypeKey: "warmup" },
  cooldown: { stepTypeId: 2, stepTypeKey: "cooldown" },
  active: { stepTypeId: 3, stepTypeKey: "interval" },
  recovery: { stepTypeId: 4, stepTypeKey: "recovery" },
  rest: { stepTypeId: 5, stepTypeKey: "rest" },
  other: { stepTypeId: 7, stepTypeKey: "other" },
};

const NO_TARGET = { workoutTargetTypeId: 1, workoutTargetTypeKey: "no.target", displayOrder: 1 };

export interface GarminWorkoutInput {
  title: string;
  sport: Sport;
  description?: string | null;
  structure: WorkoutStructure;
  plannedDurationS?: number | null;
}

type Json = Record<string, unknown>;

interface Target {
  type: Json;
  one: number;
  two: number;
}

const round = (x: number, d = 0) => Math.round(x * 10 ** d) / 10 ** d;

/** Extremos para zonas abiertas (como hace TrainerPlan: «5:36-59:59»). */
const SLOWEST_MPS = 0.278; // ~59:59 /km
const FASTEST_MPS = 10;
const MAX_BPM = 240;
const MAX_W = 2000;

/** Objetivo por zona del atleta, respetando que la primera y la última son abiertas. */
function zoneTarget(t: StepTarget, sport: Sport, athlete: AthleteThresholds): Target | null {
  const kind = t.metric === "power" ? "power" : t.metric === "heart_rate" ? "hr" : t.metric === "pace" ? "pace" : null;
  const zones = kind && athleteZones(kind, sport, athlete);
  if (!kind || !zones?.length) return null;
  const at = (n: number) => zones[Math.max(0, Math.min(zones.length - 1, Math.round(n) - 1))]!;
  const lo = at(Math.min(t.low, t.high || t.low));
  const hi = at(Math.max(t.low, t.high || t.low));
  if (kind === "pace") {
    // En ritmo, min = más rápido y max = más lento (segundos); a Garmin, velocidad en m/s.
    const meters = thresholdFamily(sport) === "swim" ? 100 : 1000;
    const slow = [lo.max, hi.max].filter((x): x is number => x != null);
    const fast = [lo.min, hi.min].filter((x): x is number => x != null);
    const lowSpeed = lo.max == null || hi.max == null ? SLOWEST_MPS : meters / Math.max(...slow);
    const highSpeed = lo.min == null || hi.min == null ? FASTEST_MPS : meters / Math.min(...fast);
    return { type: { workoutTargetTypeId: 6, workoutTargetTypeKey: "pace.zone" }, one: round(Math.min(lowSpeed, highSpeed), 4), two: round(Math.max(lowSpeed, highSpeed), 4) };
  }
  const low = lo.min ?? 0;
  const high = hi.max ?? (kind === "hr" ? MAX_BPM : MAX_W);
  const type = kind === "hr" ? { workoutTargetTypeId: 4, workoutTargetTypeKey: "heart.rate.zone" } : { workoutTargetTypeId: 2, workoutTargetTypeKey: "power.zone" };
  return { type, one: round(low), two: round(high) };
}

/** Objetivo de Garmin para un objetivo de Trainiq (null = sin objetivo). */
function garminTarget(t: StepTarget | undefined, sport: Sport, athlete: AthleteThresholds): Target | null {
  if (!t || t.metric === "rpe") return null;
  if (t.unit === "zone") return zoneTarget(t, sport, athlete);
  const abs = absoluteTarget(t, sport, athlete);
  if (!abs) return null;
  switch (abs.unit) {
    case "W":
      return { type: { workoutTargetTypeId: 2, workoutTargetTypeKey: "power.zone" }, one: round(abs.low), two: round(abs.high) };
    case "bpm":
      return { type: { workoutTargetTypeId: 4, workoutTargetTypeKey: "heart.rate.zone" }, one: round(abs.low), two: round(abs.high) };
    case "rpm":
      return { type: { workoutTargetTypeId: 3, workoutTargetTypeKey: "cadence" }, one: round(abs.low), two: round(abs.high) };
    case "s/km":
    case "s/100m": {
      // Ritmo en m/s: el límite inferior es el ritmo más lento (más segundos).
      const meters = abs.unit === "s/km" ? 1000 : 100;
      return { type: { workoutTargetTypeId: 6, workoutTargetTypeKey: "pace.zone" }, one: round(meters / abs.high, 4), two: round(meters / abs.low, 4) };
    }
  }
}

function describeRpe(t: StepTarget | undefined): string | undefined {
  if (t?.metric !== "rpe") return undefined;
  return t.low === t.high ? `RPE ${t.low}` : `RPE ${t.low}-${t.high}`;
}

export function toGarminWorkout(w: GarminWorkoutInput, athlete: AthleteThresholds): Json {
  const sportType = SPORTS[w.sport];
  if (!sportType) throw new Error(`Garmin no admite entrenos de ${w.sport}`);
  let order = 0;

  const step = (s: Step): Json => {
    const main = garminTarget(s.target, w.sport, athlete);
    const second = s.secondaryTarget ? garminTarget(s.secondaryTarget, w.sport, athlete) : null;
    const notes = [s.name, describeRpe(s.target), s.notes].filter(Boolean).join(" · ");
    const end =
      s.duration.type === "time"
        ? { condition: { conditionTypeId: 2, conditionTypeKey: "time", displayOrder: 2, displayable: true }, value: s.duration.seconds }
        : s.duration.type === "distance"
          ? { condition: { conditionTypeId: 3, conditionTypeKey: "distance", displayOrder: 3, displayable: true }, value: s.duration.meters }
          : { condition: { conditionTypeId: 1, conditionTypeKey: "lap.button", displayOrder: 1, displayable: true }, value: null };
    return {
      type: "ExecutableStepDTO",
      stepOrder: ++order,
      stepType: { ...STEP_TYPES[s.kind], displayOrder: STEP_TYPES[s.kind].stepTypeId },
      endCondition: end.condition,
      endConditionValue: end.value,
      targetType: main ? { ...main.type, displayOrder: 1 } : NO_TARGET,
      targetValueOne: main?.one ?? null,
      targetValueTwo: main?.two ?? null,
      ...(second && second.type.workoutTargetTypeId !== main?.type.workoutTargetTypeId
        ? { secondaryTargetType: { ...second.type, displayOrder: 2 }, secondaryTargetValueOne: second.one, secondaryTargetValueTwo: second.two }
        : {}),
      ...(w.sport === "swim" ? { strokeType: { strokeTypeId: 0, displayOrder: 0 }, equipmentType: { equipmentTypeId: 0, displayOrder: 0 } } : {}),
      ...(notes ? { description: notes.slice(0, 500) } : {}),
    };
  };

  const steps: Json[] = w.structure.items.map((item) => {
    if (item.type === "step") return step(item);
    const groupOrder = ++order;
    return {
      type: "RepeatGroupDTO",
      stepOrder: groupOrder,
      stepType: { stepTypeId: 6, stepTypeKey: "repeat", displayOrder: 6 },
      numberOfIterations: item.count,
      endCondition: { conditionTypeId: 7, conditionTypeKey: "iterations", displayOrder: 7, displayable: false },
      endConditionValue: item.count,
      smartRepeat: false,
      workoutSteps: item.steps.map(step),
    };
  });

  return {
    workoutName: w.title.slice(0, 80),
    ...(w.description ? { description: w.description.slice(0, 1000) } : {}),
    sportType: { ...sportType, displayOrder: sportType.sportTypeId },
    estimatedDurationInSecs: Math.round(w.plannedDurationS ?? 0),
    ...(w.sport === "swim" ? { poolLength: 25, poolLengthUnit: { unitId: 1, unitKey: "meter", factor: 100 } } : {}),
    workoutSegments: [{ segmentOrder: 1, sportType: { ...sportType, displayOrder: sportType.sportTypeId }, workoutSteps: steps }],
  };
}
