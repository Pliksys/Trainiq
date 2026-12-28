import { z } from "zod";
import { average7 } from "./body.js";
import { addDays, diffDays, type IsoDate } from "./dates.js";
import type { Macros } from "./nutrition.js";

/**
 * Plan de nutrición: a partir de lo que gasta el atleta, su objetivo (bajar, mantener o subir),
 * sus entrenos y sus carreras, cuánto sumar o quitar cada día. Los límites de este archivo
 * mandan siempre: la IA reparte y explica dentro de ellos. Ver `docs/nutricion.md`.
 */

// ── Objetivo ────────────────────────────────────────────────────────────────────────

export const NutritionDirection = z.enum(["lose", "maintain", "gain"]);
export type NutritionDirection = z.infer<typeof NutritionDirection>;
export const DIRECTION_LABELS: Record<NutritionDirection, string> = { lose: "Bajar", maintain: "Mantener", gain: "Subir" };

export const NutritionGoal = z.object({
  direction: NutritionDirection,
  targetKg: z.number().min(30).max(250).nullable().default(null),
  /** kg por semana, sin signo (0 al mantener). */
  weeklyKg: z.number().min(0).max(1).default(0),
  /** Alergias y lo que no come. */
  avoid: z.string().trim().max(500).default(""),
  /** Lo que la IA debe saber: horarios, comidas fuera… */
  notes: z.string().trim().max(1000).default(""),
});
export type NutritionGoal = z.infer<typeof NutritionGoal>;
export type NutritionGoalInput = z.input<typeof NutritionGoal>;

export const KCAL_PER_KG = 7700;
/** Lo más rápido que se puede bajar o subir, en parte del peso por semana. */
const MAX_WEEKLY = { lose: 0.005, gain: 0.0025 } as const;
/** Días de antes de una carrera (y ella) sin recorte. */
const PROTECTED_DAYS: Record<string, number> = { A: 7, B: 2 };
/** Energía mínima fuera del entreno, por kg de masa libre de grasa. */
const MIN_KCAL_FFM = 30;
const MAX_SURPLUS = 500;
const MAX_CORRECTION = 400;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const to = (v: number, step: number) => Math.round(v / step) * step || 0;
const r2 = (v: number) => Math.round(v * 100) / 100 || 0;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

/** Lo más rápido que se permite, en kg por semana (redondeado hacia abajo a 50 g). */
export const maxWeeklyKg = (direction: NutritionDirection, weightKg: number) => (direction === "maintain" ? 0 : Math.floor(weightKg * MAX_WEEKLY[direction] * 20 + 1e-9) / 20);

/** Ritmos que se ofrecen. */
export function paceOptions(direction: NutritionDirection, weightKg: number): { label: string; weeklyKg: number }[] {
  const max = maxWeeklyKg(direction, weightKg);
  if (!max) return [];
  const half = Math.max(0.05, Math.round(max * 0.6 * 20) / 20);
  return [{ label: "Suave", weeklyKg: half }, { label: "Máximo", weeklyKg: max }];
}

/** Por qué no se puede usar ese objetivo (null si está bien). */
export function goalProblem(g: NutritionGoal, a: { weightKg: number | null; heightCm?: number | null; age?: number | null }): string | null {
  if (!a.weightKg) return "Falta tu peso: pésate o ponlo en Métricas";
  if (g.direction === "maintain") return null;
  if (!g.weeklyKg) return "Elige a qué ritmo";
  if (g.weeklyKg > maxWeeklyKg(g.direction, a.weightKg) + 1e-6) return `Como mucho, ${String(maxWeeklyKg(g.direction, a.weightKg)).replace(".", ",")} kg por semana`;
  if (g.direction === "lose") {
    if (a.age != null && a.age < 18) return "Bajar de peso con menos de 18 años tiene que llevarlo un profesional";
    const lowest = a.heightCm ? 18.5 * (a.heightCm / 100) ** 2 : 0;
    if (a.weightKg <= lowest || (g.targetKg ?? a.weightKg) < lowest) return "Ese peso es demasiado bajo para tu altura";
    if (g.targetKg != null && g.targetKg >= a.weightKg) return "El peso objetivo debe ser menor que el de ahora";
  } else if (g.targetKg != null && g.targetKg <= a.weightKg) return "El peso objetivo debe ser mayor que el de ahora";
  return null;
}

/** Ya está en el peso que buscaba (o en el mínimo sano): toca mantener. */
export const goalReached = (g: NutritionGoal, weightKg: number, heightCm?: number | null) =>
  g.direction === "lose"
    ? weightKg <= Math.max(g.targetKg ?? 0, heightCm ? 18.5 * (heightCm / 100) ** 2 : 0)
    : g.direction === "gain" && g.targetKg != null && weightKg >= g.targetKg;

/** Semanas hasta el peso objetivo a ese ritmo, sin contar las protegidas (null si no aplica). */
export const weeksToGoal = (g: Pick<NutritionGoal, "targetKg" | "weeklyKg">, weightKg: number | null) =>
  g.targetKg != null && g.weeklyKg > 0 && weightKg ? Math.ceil(Math.abs(weightKg - g.targetKg) / g.weeklyKg - 1e-9) : null;

// ── Plan de la semana ───────────────────────────────────────────────────────────────

export interface PlanBasis {
  weightKg: number;
  /** Masa libre de grasa (de la báscula o aproximada). */
  ffmKg: number;
  /** Lo que gasta un día sin entrenar, con la corrección de las revisiones. */
  maintenanceKcal: number;
  /** Corrección acumulada de las revisiones, ya sumada arriba. */
  correctionKcal: number;
}

export interface NutritionPlanDay {
  date: IsoDate;
  /** kcal que se suman (o se quitan) a lo que gasta. */
  adjustKcal: number;
  protein: number;
  fat: number;
  /** Por qué, en pocas palabras. */
  note: string;
  /** Carrera cerca: sin recorte. */
  protected: boolean;
}

export interface PlanInputDay {
  date: IsoDate;
  trainingKcal: number;
}

/** Masa libre de grasa: la de la báscula o, sin ella, una aproximación por sexo. */
export const ffmOf = (weightKg: number, fatPct: number | null | undefined, gender?: string | null) => weightKg * (fatPct != null ? 1 - fatPct / 100 : gender === "male" ? 0.82 : gender === "female" ? 0.74 : 0.78);

/** Días sin recorte: los que llevan a una carrera A (7) o B (2), con ella. */
export const protectedOn = (date: IsoDate, races: { date: IsoDate; priority: string | null }[]) =>
  races.some((r) => {
    const left = diffDays(r.date, date);
    return left >= 0 && left < (PROTECTED_DAYS[r.priority ?? ""] ?? 0);
  });

/** Lo máximo que se puede quitar un día sin quedarse corto de energía. */
export const maxDeficit = (b: Pick<PlanBasis, "ffmKg" | "maintenanceKcal">) => Math.max(0, Math.floor((b.maintenanceKcal - b.ffmKg * MIN_KCAL_FFM) / 10) * 10);

export interface RawPlanDay {
  date: IsoDate;
  adjustKcal: number;
  proteinPerKg?: number;
  fatPerKg?: number;
  note?: string;
}

const PROTEIN = { lose: [1.8, 2.4, 2], maintain: [1.6, 2.2, 1.8], gain: [1.6, 2.2, 1.8] } as const;
const FAT = [0.8, 1.3, 0.95] as const;

/** Reparto de partida, sin IA: el recorte va sobre todo a los días tranquilos; lo que se suma, a los duros. */
export function basePlanDays(goal: NutritionGoal, days: PlanInputDay[]): RawPlanDay[] {
  const total = (goal.weeklyKg * KCAL_PER_KG) / 7;
  const hard = (k: number) => (k >= 700 ? 2 : k >= 300 ? 1 : 0);
  const w = days.map((d) => (goal.direction === "lose" ? [1.25, 1, 0.6] : [0.75, 1, 1.25])[hard(d.trainingKcal)]!);
  const mean = sum(w) / (w.length || 1);
  const sign = goal.direction === "lose" ? -1 : goal.direction === "gain" ? 1 : 0;
  return days.map((d, i) => ({ date: d.date, adjustKcal: (sign * total * w[i]!) / mean }));
}

/** Mete un reparto (el de la IA o el de partida) en los límites. Sale un día por cada uno de `days`. */
export function fitPlanDays(goal: NutritionGoal, basis: PlanBasis, days: PlanInputDay[], raw: RawPlanDay[], races: { date: IsoDate; priority: string | null }[]): NutritionPlanDay[] {
  const byDate = new Map(raw.map((r) => [r.date, r]));
  const cut = maxDeficit(basis);
  const weekly = Math.min(goal.weeklyKg, maxWeeklyKg(goal.direction, basis.weightKg));
  const allowed = ((weekly * KCAL_PER_KG) / 7) * days.length;
  const guarded = days.map((d) => protectedOn(d.date, races));
  let adjust = days.map((d, i) => {
    const v = byDate.get(d.date)?.adjustKcal ?? 0;
    const lo = goal.direction === "gain" || guarded[i] ? 0 : -(goal.direction === "maintain" ? Math.min(cut, 250) : cut);
    const hi = goal.direction === "lose" ? 0 : goal.direction === "maintain" ? 250 : MAX_SURPLUS;
    return clamp(Number.isFinite(v) ? v : 0, lo, hi);
  });
  if (goal.direction === "maintain") {
    // Mantener: lo que se suma unos días se quita otros.
    const plus = sum(adjust.filter((v) => v > 0));
    const minus = -sum(adjust.filter((v) => v < 0));
    const net = Math.min(plus, minus);
    adjust = adjust.map((v) => (v > 0 ? (v * net) / plus : v < 0 ? (v * net) / minus : 0));
  } else {
    const total = Math.abs(sum(adjust));
    if (total > allowed) adjust = adjust.map((v) => (v * allowed) / total);
  }
  const [pLo, pHi, pDef] = PROTEIN[goal.direction];
  return days.map((d, i) => {
    const r = byDate.get(d.date);
    return {
      date: d.date,
      adjustKcal: Math.trunc(adjust[i]! / 10) * 10 || 0,
      protein: to(clamp(r?.proteinPerKg || pDef, pLo, pHi) * basis.weightKg, 5),
      fat: to(clamp(r?.fatPerKg || FAT[2], FAT[0], FAT[1]) * basis.weightKg, 5),
      note: (r?.note ?? "").trim().slice(0, 160),
      protected: guarded[i]!,
    };
  });
}

/** Objetivo de un día del plan: lo que gasta, el ajuste y el entreno. Los hidratos son el resto. */
export function planDayGoal(maintenanceKcal: number, d: Pick<NutritionPlanDay, "adjustKcal" | "protein" | "fat">, trainingKcal: number): Macros {
  const kcal = Math.round(maintenanceKcal + d.adjustKcal + Math.max(0, trainingKcal));
  return { kcal, protein: d.protein, carbs: Math.max(0, Math.round((kcal - d.protein * 4 - d.fat * 9) / 4)), fat: d.fat };
}

/** Cambio de peso que se espera de unos días, en kg. */
export const expectedKg = (days: Pick<NutritionPlanDay, "adjustKcal">[]) => r2(sum(days.map((d) => d.adjustKcal)) / KCAL_PER_KG);

// ── Revisión ────────────────────────────────────────────────────────────────────────

/** Días que mira la revisión, hasta ayer. */
export const REVIEW_DAYS = 21;

export interface NutritionReview {
  /** few_weights / few_days: faltan pesajes o días apuntados para saberlo. */
  status: "on_track" | "adjust" | "few_weights" | "few_days";
  from: IsoDate;
  to: IsoDate;
  points: { date: IsoDate; kg: number }[];
  /** Cambio de peso según la tendencia y el que se esperaba con el plan. */
  realKg: number | null;
  plannedKg: number | null;
  loggedDays: number;
  days: number;
  eatenAvg: number | null;
  goalAvg: number | null;
  /** Cuánto cambia lo que se estima que gasta (kcal al día). */
  changeKcal: number;
}

/** Pendiente de la recta que mejor se ajusta, en kg al día. */
function slope(points: { x: number; y: number }[]): number {
  const mx = sum(points.map((p) => p.x)) / points.length;
  const my = sum(points.map((p) => p.y)) / points.length;
  const den = sum(points.map((p) => (p.x - mx) ** 2));
  return den ? sum(points.map((p) => (p.x - mx) * (p.y - my))) / den : 0;
}

/**
 * Compara lo que ha cambiado el peso con lo que explican lo comido y lo gastado, y corrige la
 * mitad de la diferencia (el peso baila por el agua), con un tope. Con pocos pesajes o pocos
 * días apuntados no corrige nada.
 */
export function reviewPlan(p: {
  weights: { date: IsoDate; kg: number }[];
  /** Días con plan, hasta ayer. */
  days: { date: IsoDate; eatenKcal: number; goalKcal: number; spentKcal: number; adjustKcal: number }[];
  correctionKcal: number;
}): NutritionReview | null {
  if (p.days.length < 7) return null;
  const from = p.days[0]!.date;
  const end = p.days.at(-1)!.date;
  // Un pesaje por día: el primero, que suele ser en ayunas.
  const points = p.weights.filter((w, i) => w.date >= from && w.date <= end && p.weights.findIndex((x) => x.date === w.date) === i);
  // Con menos de la mitad del objetivo, falta por apuntar.
  const logged = p.days.filter((d) => d.eatenKcal >= d.goalKcal * 0.5);
  const mean = (v: number[]) => (v.length ? Math.round(sum(v) / v.length) : null);
  const base = {
    from,
    to: end,
    points,
    plannedKg: expectedKg(p.days),
    loggedDays: logged.length,
    days: p.days.length,
    eatenAvg: mean(logged.map((d) => d.eatenKcal)),
    goalAvg: mean(logged.map((d) => d.goalKcal)),
    changeKcal: 0,
  };
  const span = points.length > 1 ? diffDays(points.at(-1)!.date, points[0]!.date) : 0;
  if (points.length < 5 || span < 9) return { ...base, status: "few_weights", realKg: null };
  const perDay = slope(points.map((w) => ({ x: diffDays(w.date, from), y: w.kg })));
  const realKg = r2(perDay * (p.days.length - 1));
  if (logged.length < p.days.length * 0.7) return { ...base, status: "few_days", realKg };
  const spentReal = base.eatenAvg! - perDay * KCAL_PER_KG;
  const diff = spentReal - mean(logged.map((d) => d.spentKcal))!;
  // Si el peso va como se esperaba, o ya se aleja en el otro sentido, no se toca: lo más fácil es que falte algo por apuntar.
  const gap = weightGap({ ...base, realKg });
  const step = gap && Math.sign(diff) === -Math.sign(gap) ? clamp(diff / 2, -200, 200) : 0;
  const change = to(clamp(p.correctionKcal + step, -MAX_CORRECTION, MAX_CORRECTION) - p.correctionKcal, 10);
  return Math.abs(change) < 50 ? { ...base, status: "on_track", realKg } : { ...base, status: "adjust", realKg, changeKcal: change };
}

/** Kg de más o de menos frente a lo previsto; 0 si se separa menos de 0,1 kg por semana. */
export function weightGap(r: Pick<NutritionReview, "realKg" | "plannedKg" | "days">): number {
  const gap = r2((r.realKg ?? 0) - (r.plannedKg ?? 0));
  return Math.abs(gap) <= (0.1 * r.days) / 7 ? 0 : gap;
}

/** Título de la revisión. */
export function reviewTitle(r: Pick<NutritionReview, "status" | "realKg" | "plannedKg" | "days">): string {
  if (r.status === "few_weights") return "Faltan pesajes para revisar";
  if (r.status === "few_days") return "Faltan días apuntados para revisar";
  const gap = weightGap(r);
  return !gap ? "Vas como estaba previsto" : gap < 0 ? "Pesas menos de lo previsto" : "Pesas más de lo previsto";
}

/** Pesajes de la revisión con su media de 7 días, para la gráfica. */
export const reviewPoints = (r: Pick<NutritionReview, "points">) => {
  const rows = r.points.map((p) => ({ date: p.date, value: p.kg }));
  return rows.map((p) => ({ ...p, avg: average7(rows, p.date)! }));
};

/** Resumen de un objetivo: «Bajar hasta 70 kg · 0,3 kg por semana». */
export function goalLabel(g: NutritionGoal): string {
  const n = (v: number) => String(v).replace(".", ",");
  if (g.direction === "maintain") return "Mantener el peso";
  return `${DIRECTION_LABELS[g.direction]}${g.targetKg ? ` hasta ${n(g.targetKg)} kg` : ""} · ${n(g.weeklyKg)} kg por semana`;
}

// ── Guardado y respuestas ───────────────────────────────────────────────────────────

/** Plan de una semana, en marcha o propuesto. */
export interface NutritionWeekPlan {
  direction: NutritionDirection;
  /** Ya había llegado a su peso: el reparto es de mantener. */
  reached: boolean;
  basis: PlanBasis;
  days: NutritionPlanDay[];
  /** Por qué esta semana es así. */
  summary: string;
  /** Respuesta al último cambio pedido. */
  reply: string;
  /** Revisión de lo anterior, con lo que se propone (null en la primera semana). */
  review: (NutritionReview & { text: string }) | null;
}

export type NutritionPlanStatus = "none" | "generating" | "proposed" | "active";

export interface NutritionPlanViewDay {
  date: IsoDate;
  /** Entrenos y carreras del día. */
  titles: string[];
  trainingKcal: number;
  goal: Macros;
  adjustKcal: number;
  note: string;
  protected: boolean;
  /** Objetivo que cambiaría la propuesta (solo si ya hay plan en marcha y es otro). */
  before: Macros | null;
}

export interface NutritionPlanView {
  weekStart: IsoDate;
  today: IsoDate;
  goal: NutritionGoal | null;
  weightKg: number | null;
  heightCm: number | null;
  /** Próxima carrera A. */
  race: { date: IsoDate; name: string } | null;
  status: NutritionPlanStatus;
  error: string | null;
  /** Hay IA para prepararlo; sin ella, lo reparte Trainiq. */
  ai: boolean;
  /** Lo propuesto si lo hay; si no, lo que está en marcha. */
  plan: Pick<NutritionWeekPlan, "summary" | "reply" | "review"> | null;
  days: NutritionPlanViewDay[];
  avg: { kcal: number; protein: number } | null;
  expectedKg: number;
}

/** De dónde sale el objetivo de un día con plan. */
export interface DayPlanInfo {
  maintenanceKcal: number;
  adjustKcal: number;
  note: string;
  protected: boolean;
  /** Sigue el de una semana anterior: el de esta no se ha aceptado aún. */
  carried: boolean;
}

/** El plan de una semana llevado a otra: mismo reparto por día de la semana, con las carreras de ahora. */
export function carryPlanDay(plan: Pick<NutritionWeekPlan, "days">, date: IsoDate, races: { date: IsoDate; priority: string | null }[]): NutritionPlanDay | null {
  const same = plan.days.find((d) => diffDays(date, d.date) % 7 === 0) ?? plan.days.at(-1);
  if (!same) return null;
  const guarded = protectedOn(date, races);
  return { ...same, date, note: "", protected: guarded, adjustKcal: guarded ? Math.max(0, same.adjustKcal) : same.adjustKcal };
}

/** Siete días desde un lunes. */
export const weekDays = (weekStart: IsoDate) => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

// ── IA ──────────────────────────────────────────────────────────────────────────────

const num = { type: "number" };
export const NUTRITION_PLAN_AI_SCHEMA = {
  type: "object",
  properties: {
    days: {
      type: "array",
      items: {
        type: "object",
        properties: { date: { type: "string" }, adjustKcal: num, proteinPerKg: num, fatPerKg: num, note: { type: "string" } },
        required: ["date", "adjustKcal", "proteinPerKg", "fatPerKg", "note"],
        additionalProperties: false,
      },
    },
    summary: { type: "string" },
    review: { type: "string" },
    reply: { type: "string" },
  },
  required: ["days", "summary", "review", "reply"],
  additionalProperties: false,
};

export const NutritionPlanEdit = z.object({
  days: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), adjustKcal: z.number(), proteinPerKg: z.number().optional(), fatPerKg: z.number().optional(), note: z.string().optional() })).min(1).max(7),
  summary: z.string().max(3000).optional(),
  review: z.string().max(3000).optional(),
  reply: z.string().max(3000).optional(),
});
export type NutritionPlanEdit = z.infer<typeof NutritionPlanEdit>;
