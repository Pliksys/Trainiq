import { z } from "zod";
import type { Sport } from "./sports.js";
import type { Step, StepTarget, StructureItem, WorkoutStructure } from "./structure.js";

/**
 * TrainerPlan (la app donde la entrenadora crea los entrenos) → entrenos de Trainiq.
 *
 * Su calendario trae dos copias del mismo entreno a veces: la del plan (`plan_workout`)
 * y la del atleta (`workout`); se usa la del atleta. Los saltados no se importan. Qué se
 * importa lo deciden reglas por disciplina y día de la semana (p. ej. toda la carrera, la
 * natación del viernes y la bici del sábado).
 */

export interface TpStep {
  name?: string | null;
  duration_seconds?: number | null;
  distance_km?: number | null;
  until_lap_button?: boolean | null;
  target?: { type?: string | null; zone?: number | null; min?: number | null; max?: number | null } | null;
  repeat?: { id: number; times: number; parent_id?: number | null } | null;
}

export interface TpWorkout {
  id: number;
  type: string;
  date: string;
  activity: string;
  title: string;
  description?: string | null;
  status?: string | null;
  planned?: { duration_seconds?: number | null; distance_km?: number | null } | null;
  steps?: TpStep[] | null;
  updated_at?: string | null;
}

/** Disciplinas que se pueden importar. */
export const TP_SPORTS = ["run", "bike", "swim"] as const;
export type TpSport = (typeof TP_SPORTS)[number];

/** Días ISO (1 = lunes … 7 = domingo) que se importan de cada disciplina; vacío = nada. */
export const TrainerPlanRules = z.object({
  run: z.array(z.number().int().min(1).max(7)).max(7),
  bike: z.array(z.number().int().min(1).max(7)).max(7),
  swim: z.array(z.number().int().min(1).max(7)).max(7),
});
export type TrainerPlanRules = z.infer<typeof TrainerPlanRules>;

export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
export const DEFAULT_TP_RULES: TrainerPlanRules = { run: ALL_DAYS, bike: ALL_DAYS, swim: ALL_DAYS };

const ACTIVITY: Record<string, TpSport> = { running: "run", cycling: "bike", swimming: "swim" };

/** Día ISO de una fecha YYYY-MM-DD. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Clave estable de un entreno de TrainerPlan (la copia del plan y la del atleta comparten). */
export function tpKey(w: Pick<TpWorkout, "date" | "activity" | "title">): string {
  return `${w.date}|${w.activity}|${w.title.trim().toLowerCase()}`;
}

/** Entrenos que se importan según las reglas, sin duplicados ni saltados. */
export function selectTpWorkouts(list: TpWorkout[], rules: TrainerPlanRules): TpWorkout[] {
  const byKey = new Map<string, TpWorkout>();
  for (const w of list) {
    const sport = ACTIVITY[w.activity];
    if (!sport || w.status === "skipped") continue;
    if (!rules[sport].includes(isoWeekday(w.date))) continue;
    const k = tpKey(w);
    const prev = byKey.get(k);
    // La copia del atleta (workout) manda sobre la del plan.
    if (!prev || (prev.type === "plan_workout" && w.type !== "plan_workout")) byKey.set(k, w);
  }
  return [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Todo lo que la entrenadora tiene en TrainerPlan entre unas fechas (cualquier disciplina, se
 * importe o no), sin duplicados ni saltados, en formato breve: para el planificador.
 */
export function tpPlanSummary(list: TpWorkout[], rules: TrainerPlanRules) {
  const byKey = new Map<string, TpWorkout>();
  for (const w of list) {
    if (w.status === "skipped") continue;
    const k = `${w.date}|${w.activity}|${w.title.trim().toLowerCase()}`;
    const prev = byKey.get(k);
    if (!prev || (prev.type === "plan_workout" && w.type !== "plan_workout")) byKey.set(k, w);
  }
  return [...byKey.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((w) => {
      const sport = ACTIVITY[w.activity];
      return {
        date: w.date,
        activity: w.activity,
        sport: sport ?? null,
        title: w.title.trim(),
        description: w.description?.trim().slice(0, 1500) || null,
        plannedDurationS: w.planned?.duration_seconds ?? null,
        plannedDistanceKm: w.planned?.distance_km ?? null,
        /** Si Trainiq lo importa a su calendario (según las reglas). */
        importedToTrainiq: !!sport && rules[sport].includes(isoWeekday(w.date)),
      };
    });
}

const METRIC: Record<string, StepTarget["metric"]> = {
  pace_zone: "pace",
  speed_zone: "pace",
  heart_rate_zone: "heart_rate",
  hr_zone: "heart_rate",
  power_zone: "power",
};

function target(t: TpStep["target"]): StepTarget | undefined {
  const metric = t?.type ? METRIC[t.type] : undefined;
  if (!metric || !t?.zone) return undefined;
  return { metric, unit: "zone", low: t.zone, high: t.zone };
}

function toStep(s: TpStep, kind: Step["kind"]): Step | null {
  const duration = s.until_lap_button
    ? ({ type: "open" } as const)
    : s.duration_seconds
      ? ({ type: "time", seconds: s.duration_seconds } as const)
      : s.distance_km
        ? ({ type: "distance", meters: Math.round(s.distance_km * 1000) } as const)
        : null;
  if (!duration) return null;
  const t = target(s.target);
  return { type: "step", kind, duration, ...(s.name ? { name: s.name.slice(0, 200) } : {}), ...(t ? { target: t } : {}) };
}

/** Pasos de TrainerPlan → estructura de Trainiq (null si no hay pasos con duración). */
export function tpStructure(steps: TpStep[] | null | undefined): WorkoutStructure | null {
  if (!steps?.length) return null;
  const items: StructureItem[] = [];
  let i = 0;
  while (i < steps.length) {
    const s = steps[i]!;
    if (s.repeat) {
      const group: TpStep[] = [];
      while (i < steps.length && steps[i]!.repeat?.id === s.repeat.id) group.push(steps[i++]!);
      const inner = group
        .map((g, j) => toStep(g, j === 0 ? "active" : (g.target?.zone ?? 9) < (group[0]!.target?.zone ?? 0) ? "recovery" : "active"))
        .filter((x): x is Step => !!x);
      if (inner.length) items.push({ type: "repeat", count: Math.max(1, s.repeat.times), steps: inner });
      continue;
    }
    const last = i === steps.length - 1;
    const kind: Step["kind"] = steps.length > 2 && i === 0 ? "warmup" : steps.length > 2 && last ? "cooldown" : "active";
    const step = toStep(s, kind);
    if (step) items.push(step);
    i++;
  }
  if (!items.length) return null;
  const metric = steps.find((s) => s.target?.type)?.target?.type;
  const primary = metric ? METRIC[metric] : undefined;
  return { primaryMetric: primary && primary !== "cadence" && primary !== "rpe" ? primary : "rpe", items };
}

const capitalize = (s: string) => (s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);

/** Entreno de TrainerPlan → datos del entreno de Trainiq. */
export function tpToWorkout(w: TpWorkout): { date: string; sport: Sport; title: string; description?: string; structure: WorkoutStructure | null; plannedDurationS: number | null; plannedDistanceM: number | null } {
  const sport = ACTIVITY[w.activity];
  if (!sport) throw new Error(`Actividad de TrainerPlan no admitida: ${w.activity}`);
  return {
    date: w.date,
    sport,
    title: capitalize(w.title.trim()).slice(0, 200) || sport,
    ...(w.description?.trim() ? { description: w.description.trim().slice(0, 10_000) } : {}),
    structure: tpStructure(w.steps),
    plannedDurationS: w.planned?.duration_seconds ?? null,
    plannedDistanceM: w.planned?.distance_km != null ? Math.round(w.planned.distance_km * 1000) : null,
  };
}
