import { z } from "zod";
import { Sport } from "./sports.js";
import { StepKind, TargetUnit, WorkoutStructure } from "./structure.js";

/**
 * Coach › Planificar: lo que pide el atleta, el formato en que responde la IA (JSON con
 * salida estructurada) y su conversión a entrenos de Trainiq.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PlanRequest = z.object({
  /** Lunes de la semana a planificar (por defecto, la que viene). */
  weekStart: isoDate.optional(),
  /** Minutos disponibles por día: 0 = descanso, null = sin límite. Los días que falten, sin límite. */
  availability: z.array(z.object({ date: isoDate, minutes: z.number().int().min(0).max(720).nullable() })).max(7).optional(),
  /** Indicaciones libres para el coach. */
  note: z.string().max(2000).optional(),
  /** true: no toca lo ya planificado y solo añade; false: propone la semana entera y sustituye lo pendiente. */
  respectExisting: z.boolean().default(true),
  includeStrength: z.boolean().default(true),
  /** Deportes que se planifican (por defecto, los del tipo de atleta). */
  sports: z.array(Sport).max(12).optional(),
});
export type PlanRequest = z.infer<typeof PlanRequest>;

/** Deportes de resistencia que se ofrecen al planificar. */
export const PLAN_SPORTS = ["run", "bike", "swim"] as const;

/** Deportes por defecto según el tipo de atleta (una corredora no recibe bici ni natación). */
export function defaultPlanSports(athleteType: string | null | undefined): Sport[] {
  switch (athleteType) {
    case "runner":
      return ["run"];
    case "cyclist":
      return ["bike"];
    case "swimmer":
      return ["swim"];
    case "duathlete":
      return ["run", "bike"];
    default:
      return ["run", "bike", "swim"];
  }
}

/** Semana ISO de una fecha: «2026-S51». */
export function isoWeekLabel(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3); // jueves de esa semana
  const year = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((d.getTime() - jan4.getTime()) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${year}-S${String(week).padStart(2, "0")}`;
}

export const PlanApply = z.object({
  /** Índices de los entrenos de la propuesta que se aplican. */
  indexes: z.array(z.number().int().min(0).max(50)).max(50),
  /** Abrir un PR en el cerebro con el archivo de la semana. */
  saveToCerebro: z.boolean().optional(),
});
export type PlanApply = z.infer<typeof PlanApply>;

/** Entreno propuesto, ya en formato de Trainiq. */
export interface PlanWorkout {
  date: string;
  sport: Sport;
  title: string;
  description: string;
  structure: WorkoutStructure | null;
  plannedDurationS: number | null;
  plannedDistanceM: number | null;
  plannedTss: number | null;
}

export interface PlanContent {
  title: string;
  /** Por qué esta semana (Markdown sencillo). */
  summary: string;
  /** Cierre de la semana anterior o en curso (Markdown sencillo). */
  review?: string;
  /** Archivo de la semana para el cerebro (Markdown), con el formato de las semanas anteriores. */
  weekFile?: string;
  /** Ruta del archivo en el cerebro y PR abierto al aplicar. */
  cerebro?: { path: string; kind?: "github" | "trainiq"; saved?: boolean; prUrl?: string | null; error?: string | null } | null;
  workouts: PlanWorkout[];
  totals: { tss: number; durationS: number };
  /** Forma prevista al final de la semana o el día del evento de la semana. */
  formAt: { date: string; ctl: number; atl: number; tsb: number; event?: string | null } | null;
}

// ── Lo que devuelve la IA ──────────────────────────────────────────────────────────────

const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });
const STEP_PROPS = {
  kind: { type: "string", enum: StepKind.options },
  name: { type: "string" },
  durationSec: nullable({ type: "number" }),
  distanceM: nullable({ type: "number" }),
  targetMetric: nullable({ type: "string", enum: ["power", "heart_rate", "pace", "cadence", "rpe"] }),
  targetUnit: nullable({ type: "string", enum: TargetUnit.options }),
  low: nullable({ type: "number" }),
  high: nullable({ type: "number" }),
};
const STEP = { type: "object", properties: STEP_PROPS, required: Object.keys(STEP_PROPS), additionalProperties: false };
const ITEM_PROPS = {
  ...STEP_PROPS,
  /** 1 = paso suelto; >1 = bloque que repite `steps`. */
  repeat: { type: "integer" },
  steps: { type: "array", items: STEP },
};

/** Esquema JSON de la respuesta de la IA (salida estructurada). */
export const PLAN_AI_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    review: { type: "string" },
    weekFile: { type: "string" },
    workouts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string" },
          sport: { type: "string", enum: Sport.options },
          title: { type: "string" },
          description: { type: "string" },
          durationMin: { type: "number" },
          distanceKm: nullable({ type: "number" }),
          tss: { type: "number" },
          primaryMetric: nullable({ type: "string", enum: ["power", "heart_rate", "pace", "rpe"] }),
          items: { type: "array", items: { type: "object", properties: ITEM_PROPS, required: Object.keys(ITEM_PROPS), additionalProperties: false } },
        },
        required: ["date", "sport", "title", "description", "durationMin", "distanceKm", "tss", "primaryMetric", "items"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "summary", "review", "weekFile", "workouts"],
  additionalProperties: false,
} as const;

interface AiStep {
  kind: string;
  name: string;
  durationSec: number | null;
  distanceM: number | null;
  targetMetric: string | null;
  targetUnit: string | null;
  low: number | null;
  high: number | null;
}
interface AiItem extends AiStep {
  repeat: number;
  steps: AiStep[];
}
export interface AiPlanWorkout {
  date: string;
  sport: string;
  title: string;
  description: string;
  durationMin: number;
  distanceKm: number | null;
  tss: number;
  primaryMetric: string | null;
  items: AiItem[];
}
export interface AiPlan {
  title: string;
  summary: string;
  review?: string;
  weekFile?: string;
  workouts: AiPlanWorkout[];
}

function step(s: AiStep) {
  const duration = s.durationSec && s.durationSec > 0 ? { type: "time" as const, seconds: Math.round(s.durationSec) } : s.distanceM && s.distanceM > 0 ? { type: "distance" as const, meters: Math.round(s.distanceM) } : { type: "open" as const };
  const target =
    s.targetMetric && s.targetUnit && s.low != null && s.high != null && s.targetMetric !== "cadence"
      ? { metric: s.targetMetric, unit: s.targetUnit, low: Math.min(s.low, s.high), high: Math.max(s.low, s.high) }
      : undefined;
  return { type: "step" as const, kind: s.kind, ...(s.name ? { name: s.name.slice(0, 200) } : {}), duration, ...(target ? { target } : {}) };
}

/** Estructura de Trainiq a partir de los pasos de la IA (null si no hay o no es válida). */
export function structureFromAi(w: Pick<AiPlanWorkout, "sport" | "primaryMetric" | "items">): WorkoutStructure | null {
  if (w.sport === "strength" || w.sport === "mobility" || !w.items.length) return null;
  const items: unknown[] = w.items.map((it): unknown =>
    it.repeat > 1 && it.steps.length ? { type: "repeat", count: Math.min(100, Math.round(it.repeat)), steps: it.steps.map(step) } : step(it),
  );
  const parsed = WorkoutStructure.safeParse({ primaryMetric: w.primaryMetric ?? "rpe", items });
  return parsed.success && parsed.data.items.length ? parsed.data : null;
}

/** Entrenos de la IA → entrenos de Trainiq, descartando los que no son de la semana. */
export function planWorkoutsFromAi(raw: AiPlan, weekStart: string, weekEnd: string): PlanWorkout[] {
  const out: PlanWorkout[] = [];
  for (const w of raw.workouts) {
    const sport = Sport.safeParse(w.sport);
    if (!sport.success || !/^\d{4}-\d{2}-\d{2}$/.test(w.date) || w.date < weekStart || w.date > weekEnd) continue;
    out.push({
      date: w.date,
      sport: sport.data,
      title: (w.title || "Entreno").slice(0, 200),
      description: (w.description ?? "").slice(0, 10_000),
      structure: structureFromAi({ sport: sport.data, primaryMetric: w.primaryMetric, items: w.items }),
      plannedDurationS: w.durationMin > 0 ? Math.round(w.durationMin * 60) : null,
      plannedDistanceM: w.distanceKm && w.distanceKm > 0 ? Math.round(w.distanceKm * 1000) : null,
      plannedTss: w.tss > 0 ? Math.round(w.tss) : null,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

