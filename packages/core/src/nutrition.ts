import { z } from "zod";
import type { PlannedItem } from "./nutritionMenu.js";
import type { DayPlanInfo } from "./nutritionPlan.js";
import type { Sport } from "./sports.js";

/**
 * Nutrición: diario de comidas con sus macros, objetivo del día (base + lo que se gasta
 * entrenando), alimentos, códigos de barras y recetas. Ver `docs/nutricion.md`.
 */

// ── Comidas ─────────────────────────────────────────────────────────────────────────

export const Meal = z.enum(["breakfast", "midmorning", "lunch", "snack", "dinner"]);
export type Meal = z.infer<typeof Meal>;
export const MEALS = Meal.options;
export const MEAL_LABELS: Record<Meal, string> = { breakfast: "Desayuno", midmorning: "Almuerzo", lunch: "Comida", snack: "Merienda", dinner: "Cena" };
/** «Añadir a la merienda», «Añadir al desayuno». */
export const MEAL_TO: Record<Meal, string> = { breakfast: "al desayuno", midmorning: "al almuerzo", lunch: "a la comida", snack: "a la merienda", dinner: "a la cena" };
/** «Sueles merendar». */
export const MEAL_VERBS: Record<Meal, string> = { breakfast: "desayunar", midmorning: "almorzar", lunch: "comer", snack: "merendar", dinner: "cenar" };
/** «merienda de ayer». */
export const MEAL_OF: Record<Meal, string> = { breakfast: "el desayuno", midmorning: "el almuerzo", lunch: "la comida", snack: "la merienda", dinner: "la cena" };

/** La comida que toca a una hora local (0–23). */
export function mealAt(hour: number): Meal {
  if (hour < 5) return "dinner";
  if (hour < 10) return "breakfast";
  if (hour < 13) return "midmorning";
  if (hour < 16) return "lunch";
  if (hour < 20) return "snack";
  return "dinner";
}

// ── Nutrientes ──────────────────────────────────────────────────────────────────────

export interface Macros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

const grams = z.number().min(0).max(100);
/** Valores por 100 g o ml (o por ración, en las recetas y lo apuntado a ojo). */
export const Nutrients = z.object({
  kcal: z.number().min(0),
  protein: z.number().min(0),
  carbs: z.number().min(0),
  fat: z.number().min(0),
  fiber: z.number().min(0).nullish(),
  sugars: z.number().min(0).nullish(),
  satFat: z.number().min(0).nullish(),
  salt: z.number().min(0).nullish(),
});
export type Nutrients = z.infer<typeof Nutrients>;

const MACRO_KEYS = ["kcal", "protein", "carbs", "fat"] as const;
export const EXTRA_KEYS = ["fiber", "sugars", "satFat", "salt"] as const;
export const ZERO_MACROS: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Redondeo para enseñar: kcal enteras y gramos con un decimal. */
export const roundMacros = (m: Macros): Macros => ({ kcal: Math.round(m.kcal), protein: r1(m.protein), carbs: r1(m.carbs), fat: r1(m.fat) });

/** Multiplica todos los valores (los que faltan siguen faltando). */
export function scaleNutrients(n: Nutrients, factor: number): Nutrients {
  const out: Nutrients = { kcal: n.kcal * factor, protein: n.protein * factor, carbs: n.carbs * factor, fat: n.fat * factor };
  for (const k of EXTRA_KEYS) if (n[k] != null) out[k] = n[k]! * factor;
  return out;
}

/** Suma. Un dato opcional (fibra, sal…) sale si lo tiene algún alimento. */
export function sumNutrients(list: Nutrients[]): Nutrients {
  const out: Nutrients = { ...ZERO_MACROS };
  for (const n of list) {
    for (const k of MACRO_KEYS) out[k] += n[k];
    for (const k of EXTRA_KEYS) if (n[k] != null) out[k] = (out[k] ?? 0) + n[k]!;
  }
  return out;
}

/** kcal de unos gramos de macros (4 / 4 / 9). */
export const kcalOfMacros = (m: { protein: number; carbs: number; fat: number }) => Math.round(m.protein * 4 + m.carbs * 4 + m.fat * 9);

// ── Unidades y cantidades ───────────────────────────────────────────────────────────

/** `serving`: raciones (recetas y lo apuntado a ojo); lo demás, por 100. */
export const EntryUnit = z.enum(["g", "ml", "serving"]);
export type EntryUnit = z.infer<typeof EntryUnit>;
export type FoodUnit = Exclude<EntryUnit, "serving">;

/** Lo que aporta una cantidad: por 100 g/ml, o por ración. */
export const nutrientsFor = (per: Nutrients, amount: number, unit: EntryUnit): Nutrients => scaleNutrients(per, unit === "serving" ? amount : amount / 100);

const num = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");

/** «120 g», «250 ml», «1 ración», «1,5 raciones». */
export const amountLabel = (amount: number, unit: EntryUnit) => (unit === "serving" ? `${num(amount)} ${amount === 1 ? "ración" : "raciones"}` : `${num(amount)} ${unit}`);

/** Porción con exactamente esa cantidad («1 mediano»), si la hay. */
export const portionLabel = (portions: { label: string; amount: number }[] | undefined, amount: number) => portions?.find((p) => p.amount === amount)?.label ?? null;

/** Cantidad para una fila del diario: «1 mediano · 120 g», «Receta · 1 ración», «45 g · Marca». Lo apuntado a ojo no lleva. */
export function entryDetail(e: { amount: number; unit: EntryUnit; portion?: string | null; brand?: string | null; recipeId?: string | null }): string {
  const amount = amountLabel(e.amount, e.unit);
  if (e.unit === "serving") return e.recipeId ? `Receta · ${amount}` : e.amount === 1 ? "" : amount;
  return [e.portion, amount, e.brand].filter(Boolean).join(" · ");
}

/** Aviso si las kcal de una etiqueta no cuadran con sus macros (fibra, alcohol y polialcoholes aparte). */
export function kcalMismatch(n: { kcal: number; protein: number; carbs: number; fat: number }): number | null {
  const calc = kcalOfMacros(n);
  return Math.abs(calc - n.kcal) > Math.max(30, n.kcal * 0.25) ? calc : null;
}

// ── Objetivo del día ────────────────────────────────────────────────────────────────

/** Dónde se suma lo que se gasta entrenando: todo en hidratos, o repartido como la base. */
export const TrainingMacro = z.enum(["carbs", "all"]);
export type TrainingMacro = z.infer<typeof TrainingMacro>;

export const NutritionTargets = z.object({
  protein: z.number().int().min(0).max(600),
  carbs: z.number().int().min(0).max(1500),
  fat: z.number().int().min(0).max(500),
  /** Sumar al objetivo lo que se gasta entrenando. */
  addTraining: z.boolean(),
  trainingMacro: TrainingMacro,
}).refine((t) => kcalOfMacros(t) >= 500, { message: "El objetivo es demasiado bajo: revisa los gramos" });
export type NutritionTargets = z.infer<typeof NutritionTargets>;

/**
 * Punto de partida sin objetivos puestos: 30 kcal/kg (un día sin entrenar), 1,8 g/kg de
 * proteínas, 1 g/kg de grasas y el resto en hidratos. Lo cambia el atleta.
 */
export function suggestTargets(weightKg: number | null | undefined): NutritionTargets {
  const kg = weightKg ?? 70;
  const to5 = (v: number) => Math.round(v / 5) * 5;
  const protein = to5(kg * 1.8);
  const fat = to5(kg);
  return { protein, fat, carbs: to5(Math.max(100, (kg * 30 - protein * 4 - fat * 9) / 4)), addTraining: true, trainingMacro: "carbs" };
}

/** Objetivo de un día: la base y, si se quiere, las kcal del entreno. */
export function dayGoal(t: NutritionTargets, trainingKcal: number): Macros {
  const base = { protein: t.protein, carbs: t.carbs, fat: t.fat };
  const baseKcal = kcalOfMacros(base);
  const extra = t.addTraining ? Math.max(0, trainingKcal) : 0;
  if (!extra) return { kcal: baseKcal, ...base };
  const g =
    t.trainingMacro === "carbs"
      ? { ...base, carbs: base.carbs + extra / 4 }
      : { protein: base.protein * (1 + extra / baseKcal), carbs: base.carbs * (1 + extra / baseKcal), fat: base.fat * (1 + extra / baseKcal) };
  return { kcal: Math.round(baseKcal + extra), protein: Math.round(g.protein), carbs: Math.round(g.carbs), fat: Math.round(g.fat) };
}

/** Lo que queda (negativo si se ha pasado). */
export const macrosLeft = (goal: Macros, eaten: Macros): Macros =>
  roundMacros({ kcal: goal.kcal - eaten.kcal, protein: goal.protein - eaten.protein, carbs: goal.carbs - eaten.carbs, fat: goal.fat - eaten.fat });

// ── Códigos de barras ───────────────────────────────────────────────────────────────

/** EAN-13, EAN-8 o UPC con su dígito de control correcto; UPC-A pasa a EAN-13. Null si no lo es. */
export function normalizeBarcode(raw: string): string | null {
  const d = raw.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(d) || ![8, 12, 13, 14].includes(d.length)) return null;
  let sum = 0;
  for (let i = d.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(d[i]) * w;
  if ((10 - (sum % 10)) % 10 !== Number(d.at(-1))) return null;
  return d.length === 12 ? `0${d}` : d.length === 14 && d.startsWith("0") ? d.slice(1) : d;
}

/** Lo escrito en el buscador parece un código de barras. */
export const looksLikeBarcode = (q: string) => /^[\d\s-]{8,}$/.test(q.trim());

// ── Búsqueda ────────────────────────────────────────────────────────────────────────

/** Minúsculas y sin tildes. */
export const foldText = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Palabras que se buscan, en singular aproximado («huevos cocidos» → «huevo», «cocido»). */
export const searchTerms = (q: string) =>
  foldText(q)
    .split(/[^\p{L}\d%,.]+/u)
    .filter((w) => w && !["de", "con", "y", "la", "el", "en", "al", "a"].includes(w))
    .slice(0, 6)
    .map((w) => (w.length > 4 ? w.replace(/(?<=[nlrdj])es$|s$/, "") : w));

/** Orden de los resultados: cuanto menor, antes. Prima que el nombre empiece por lo buscado y que sea corto. */
export function searchRank(name: string, terms: string[]): number {
  const n = foldText(name);
  const words = n.split(/[^\p{L}\d]+/u);
  const first = terms[0] ?? "";
  const starts = n.startsWith(first) ? 0 : words.some((w) => w.startsWith(first)) ? 1 : 2;
  const missing = terms.filter((t) => !words.some((w) => w.startsWith(t))).length;
  return missing * 1000 + starts * 200 + n.length;
}

// ── Entradas de la API ──────────────────────────────────────────────────────────────

export const FoodSource = z.enum(["ciqual", "off", "own"]);
export type FoodSource = z.infer<typeof FoodSource>;

export const FoodPortion = z.object({ label: z.string().trim().min(1).max(60), amount: z.number().positive().max(5000) });
export type FoodPortion = z.infer<typeof FoodPortion>;

const Barcode = z.string().transform((v, c) => {
  const code = normalizeBarcode(v);
  if (!code) c.addIssue({ code: "custom", message: "El código de barras no es válido" });
  return code ?? "";
});

const per100 = z
  .object({
    kcal: z.number().min(0).max(950),
    protein: grams,
    carbs: grams,
    fat: grams,
    fiber: grams.nullish(),
    sugars: grams.nullish(),
    satFat: grams.nullish(),
    salt: grams.nullish(),
  })
  .refine((n) => n.protein + n.carbs + n.fat <= 105, { message: "Los macros por 100 suman más de 100: revisa la etiqueta" });

const foodFields = {
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).nullish(),
  barcode: Barcode.nullish(),
  unit: z.enum(["g", "ml"]),
  per100,
  portions: z.array(FoodPortion).max(8),
};
export const FoodInput = z.object({ ...foodFields, unit: foodFields.unit.default("g"), portions: foodFields.portions.default([]) });
export type FoodInput = z.input<typeof FoodInput>;
export const FoodPatch = z.object(foodFields).partial();
export type FoodPatch = z.input<typeof FoodPatch>;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const amount = z.number().positive().max(10_000);

/** Algo que se apunta: un alimento (g o ml), una receta (raciones) o unas kcal a ojo. */
export const EntryItem = z.union([
  z.object({ foodId: z.uuid(), amount }),
  z.object({ recipeId: z.uuid(), servings: z.number().positive().max(50) }),
  z.object({
    name: z.string().trim().min(1).max(120),
    kcal: z.number().min(0).max(10_000),
    protein: z.number().min(0).max(1000).default(0),
    carbs: z.number().min(0).max(2000).default(0),
    fat: z.number().min(0).max(1000).default(0),
  }),
]);
export type EntryItem = z.input<typeof EntryItem>;
export const EntriesInput = z.object({ date: isoDate, meal: Meal, items: z.array(EntryItem).min(1).max(60) });
export type EntriesInput = z.input<typeof EntriesInput>;
export const EntryPatch = z.object({ amount: amount.optional(), meal: Meal.optional(), date: isoDate.optional() }).refine((p) => Object.values(p).some((v) => v !== undefined), { message: "Nada que cambiar" });
export type EntryPatch = z.infer<typeof EntryPatch>;
/** Copiar una comida (o el día entero, sin `meal`) de otro día. */
export const CopyMeals = z.object({ from: isoDate, to: isoDate, meal: Meal.optional() });
export type CopyMeals = z.infer<typeof CopyMeals>;

export const RecipeInput = z.object({
  name: z.string().trim().min(1).max(120),
  servings: z.number().positive().max(100),
  items: z.array(z.object({ foodId: z.uuid(), amount })).min(1).max(60),
  notes: z.string().trim().max(5000).nullish(),
});
export type RecipeInput = z.infer<typeof RecipeInput>;
export const RecipePatch = RecipeInput.partial();
export type RecipePatch = z.infer<typeof RecipePatch>;

// ── Respuestas ──────────────────────────────────────────────────────────────────────

export interface Food {
  id: string;
  source: FoodSource;
  name: string;
  brand: string | null;
  barcode: string | null;
  unit: FoodUnit;
  per100: Nutrients;
  portions: FoodPortion[];
  /** Es del atleta: puede cambiarlo y borrarlo. */
  own: boolean;
  /** Última cantidad que apuntó de él (null si nunca). */
  lastAmount: number | null;
}

/** Cantidad con la que se añade de un toque: la última, la primera porción o 100. */
export const usualAmount = (f: Pick<Food, "lastAmount" | "portions">) => f.lastAmount ?? f.portions[0]?.amount ?? 100;

/** Cantidades que se ofrecen para un alimento, sin repetir. */
export function amountChoices(f: Pick<Food, "lastAmount" | "portions" | "unit">): FoodPortion[] {
  const all = [...(f.lastAmount ? [{ label: "Última vez", amount: f.lastAmount }] : []), ...f.portions, { label: `100 ${f.unit}`, amount: 100 }];
  return all.filter((p, i) => all.findIndex((x) => x.amount === p.amount) === i);
}

/** Lo que se encuentra con un código de barras. Sin datos suficientes, `draft` trae lo que se sepa. */
export type BarcodeResult = { food: Food; draft: null; barcode: string } | { food: null; draft: { name: string | null; brand: string | null }; barcode: string };

/** Borrador leído de la foto de una etiqueta: el atleta lo revisa antes de guardarlo. */
export interface LabelDraft {
  name: string | null;
  brand: string | null;
  unit: FoodUnit;
  per100: { [K in keyof Required<Nutrients>]: number | null };
  portions: FoodPortion[];
}

export interface DiaryEntry {
  id: string;
  date: string;
  meal: Meal;
  foodId: string | null;
  recipeId: string | null;
  name: string;
  brand: string | null;
  amount: number;
  unit: EntryUnit;
  /** Porción que coincide con la cantidad («1 mediano»), si hay. */
  portion: string | null;
  /** De la cantidad apuntada. */
  nutrients: Nutrients;
}

export interface NutritionDay {
  date: string;
  today: string;
  /** `suggested`: aún no ha puesto los suyos. */
  targets: NutritionTargets & { suggested: boolean };
  /** El plan de ese día, si hay: entonces el objetivo sale de él y no de `targets`. */
  plan: DayPlanInfo | null;
  /** kcal de entrenar ese día: lo hecho y, hoy o más adelante, lo previsto. */
  training: { kcal: number; items: { title: string; sport: Sport; kcal: number; done: boolean }[] };
  goal: Macros;
  eaten: Nutrients;
  left: Macros;
  meals: { meal: Meal; kcal: number; protein: number; carbs: number; fat: number; entries: DiaryEntry[]; planned: PlannedItem[] }[];
  /** kcal de lo previsto en el menú que falta por apuntar. */
  plannedKcal: number;
  /** Quemadas según Garmin (null sin datos). `forecast`: previstas al acabar el día, solo hoy. */
  burned: { total: number; active: number; resting: number; forecast: number | null; dataUntil: string | null } | null;
}

/** Resumen de cada día para la gráfica (goal con su entreno). */
export interface NutritionDaySummary {
  date: string;
  eaten: Macros;
  goal: Macros;
  /** Tiene algo apuntado. */
  logged: boolean;
}

/** Algo que se añade de un toque. */
export type Suggestion = {
  name: string;
  brand: string | null;
  foodId: string | null;
  recipeId: string | null;
  amount: number;
  unit: EntryUnit;
  portion: string | null;
  nutrients: Nutrients;
};

export interface NutritionSuggestions {
  /** Lo que suele tomar en esa comida, lo más repetido primero. */
  usual: Suggestion[];
  /** La misma comida del último día (de la semana anterior) que la apuntó. */
  repeat: { date: string; kcal: number; items: Suggestion[] } | null;
  /** Lo último que ha apuntado, sin repetir. */
  recent: Suggestion[];
}

export interface Recipe {
  id: string;
  name: string;
  servings: number;
  notes: string | null;
  items: { foodId: string; name: string; brand: string | null; amount: number; unit: FoodUnit; per100: Nutrients; nutrients: Nutrients }[];
  total: Nutrients;
  perServing: Nutrients;
  updatedAt: string;
}

/** «por la carrera de hoy», «por los entrenos de hoy» (vacío sin entrenos). */
export function trainingReason(training: NutritionDay["training"], when: string): string {
  const NAMES: Partial<Record<Sport, string>> = { run: "la carrera", bike: "la bici", mtb: "la bici", swim: "la natación", brick: "la transición", strength: "la fuerza", hike: "la marcha", walk: "el paseo", row: "el remo", ski: "el esquí", mobility: "la movilidad" };
  if (!training.items.length) return "";
  const names = new Set(training.items.map((i) => NAMES[i.sport] ?? "el entreno"));
  return `por ${names.size === 1 && training.items.length === 1 ? [...names][0] : "los entrenos"} ${when}`;
}

const n0 = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** De dónde sale el objetivo del día: el plan o la base, y el entreno. */
export function goalReason(d: Pick<NutritionDay, "date" | "today" | "plan" | "targets" | "training" | "goal">): string {
  const why = trainingReason(d.training, d.date === d.today ? "de hoy" : "de ese día");
  if (d.plan) {
    const { maintenanceKcal, adjustKcal, note, carried } = d.plan;
    const parts = [`${n0(maintenanceKcal)} que gastas sin entrenar`, ...(adjustKcal ? [`${adjustKcal < 0 ? "−" : "+"} ${n0(Math.abs(adjustKcal))} del plan`] : []), ...(d.training.kcal > 0 ? [`+ ${n0(d.training.kcal)} ${why}`] : [])];
    return [`Objetivo: ${parts.join(" ")}.`, note && `${note.replace(/\.$/, "")}.`, carried && "Sigue el plan anterior hasta que aceptes el de esta semana."].filter(Boolean).join(" ");
  }
  const base = kcalOfMacros(d.targets);
  const extra = d.goal.kcal - base;
  return extra > 0
    ? `Objetivo: ${n0(base)} de base + ${n0(extra)} ${why}${d.targets.trainingMacro === "carbs" ? ", en hidratos" : ""}.`
    : `Objetivo: ${n0(base)} de base${d.targets.addTraining ? ", sin entreno que sumar" : ""}.`;
}
