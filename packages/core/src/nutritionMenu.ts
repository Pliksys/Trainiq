import { z } from "zod";
import { amountLabel, foldText, kcalOfMacros, Meal, MEALS, nutrientsFor, roundMacros, sumNutrients, type EntryUnit, type Macros, type Nutrients } from "./nutrition.js";

/**
 * Menú de la semana: los platos de casa que pasa el atleta y lo que la IA pone alrededor. Aquí
 * se decide la ración de cada cosa para llegar al objetivo del día. Ver `docs/nutricion.md`.
 */

/** Algo previsto. `amount` es lo que se guardó; lo que toca hoy lo da `fitMenu`. */
export interface MenuItem {
  id: string;
  date: string;
  meal: Meal;
  /** Plato del menú de casa (lo demás lo completa la IA). */
  home: boolean;
  name: string;
  foodId: string | null;
  recipeId: string | null;
  amount: number;
  unit: EntryUnit;
  /** Por 100 g o ml, o por ración. */
  per: Nutrients;
  /** Los valores los ha estimado la IA. */
  estimated: boolean;
  /** Valores corregidos por el atleta: se usan la próxima vez que salga el plato. */
  corrected?: boolean;
  /** La cantidad la ha puesto el atleta: no se ajusta. */
  fixed: boolean;
  /** Apunte del diario, si ya se ha apuntado. */
  entryId: string | null;
}

/** Cuánto se puede mover una ración: la de casa, bastante; lo demás, solo si con la de casa no basta. */
const HOME_RANGE = [0.5, 2] as const;
const REST_RANGE = [0.7, 1.3] as const;

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
const kcalOf = (i: MenuItem) => nutrientsFor(i.per, i.amount, i.unit).kcal;

/** Raciones de décima en décima y gramos de cinco en cinco. */
function roundAmount(amount: number, unit: EntryUnit): number {
  if (unit === "serving") return Math.max(0.1, Math.round(amount * 10) / 10);
  return amount < 20 ? Math.max(1, Math.round(amount)) : Math.round(amount / 5) * 5;
}

/** Ajusta las raciones de lo previsto a las kcal que quedan. Primero las de casa; luego, el resto. */
export function fitMenu(items: MenuItem[], leftKcal: number): MenuItem[] {
  let out = items;
  for (const [home, range] of [[true, HOME_RANGE], [false, REST_RANGE]] as const) {
    const flex = out.filter((i) => i.home === home && !i.fixed);
    const own = flex.reduce((s, i) => s + kcalOf(i), 0);
    if (own <= 0) continue;
    const others = out.reduce((s, i) => s + kcalOf(i), 0) - own;
    const f = (leftKcal - others) / own;
    // Lo que no es de casa se deja como está si ya cuadra.
    if (!home && Math.abs(f - 1) * own < 60) continue;
    out = out.map((i) => {
      if (!flex.includes(i)) return i;
      // La ración de casa parte de una; el resto, de la cantidad propuesta.
      const base = home && i.unit === "serving" ? clamp(i.amount * f, HOME_RANGE) : i.amount * clamp(f, range);
      return { ...i, amount: roundAmount(base, i.unit) };
    });
  }
  return out;
}

/**
 * Lo previsto que sigue en pie un día: sin lo ya apuntado, y sin las comidas en las que se ha
 * apuntado otra cosa.
 */
export function pendingMenu(items: MenuItem[], entries: { id: string; meal: Meal }[]): MenuItem[] {
  const logged = new Set(entries.map((e) => e.id));
  const isLogged = (i: MenuItem) => !!i.entryId && logged.has(i.entryId);
  return items.filter((i) => !isLogged(i) && (!entries.some((e) => e.meal === i.meal) || items.some((x) => x.meal === i.meal && isLogged(x))));
}

/** Kcal de un plato estimado que cuadran con sus macros. */
export function saneEstimate(n: Macros): Nutrients {
  const g = (v: number, max: number) => (Number.isFinite(v) ? Math.round(clamp(v, [0, max]) * 10) / 10 : 0);
  const m = { protein: g(n.protein, 200), carbs: g(n.carbs, 400), fat: g(n.fat, 200) };
  const calc = kcalOfMacros(m);
  return { ...m, kcal: Number.isFinite(n.kcal) && Math.abs(n.kcal - calc) <= Math.max(30, calc * 0.2) ? Math.round(n.kcal) : calc };
}

/** Nombre de un plato para reconocerlo otra semana. */
export const dishKey = (name: string) => foldText(name).replace(/[^\p{L}\d]+/gu, " ").trim();

// ── Entradas ────────────────────────────────────────────────────────────────────────

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const values = z.object({ kcal: z.number().min(0).max(4000), protein: z.number().min(0).max(300), carbs: z.number().min(0).max(600), fat: z.number().min(0).max(300) });

export const MenuInput = z
  .object({
    week: isoDate.optional(),
    text: z.string().trim().max(4000).default(""),
    /** Foto del menú: JPEG, PNG o WebP como data URL. */
    image: z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/, "La foto debe ser JPEG, PNG o WebP").optional(),
    /** Cuántos adultos comen de lo que se cocina. */
    people: z.number().int().min(1).max(12).default(2),
  })
  .refine((m) => m.text || m.image, { message: "Escribe el menú o haz una foto" });
export type MenuInput = z.input<typeof MenuInput>;

export const MenuItemPatch = z
  .object({
    amount: z.number().positive().max(5000).optional(),
    meal: Meal.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    /** Valores de una ración. */
    per: values.optional(),
    /** Usar una receta guardada. */
    recipeId: z.uuid().optional(),
  })
  .refine((p) => Object.values(p).some((v) => v !== undefined), { message: "Nada que cambiar" });
export type MenuItemPatch = z.infer<typeof MenuItemPatch>;

/** Lo previsto escrito desde fuera (Claude con el conector). */
export const MenuItemInput = z.object({
  date: isoDate,
  meal: Meal,
  home: z.boolean().default(true),
  name: z.string().trim().min(1).max(120).optional(),
  foodId: z.uuid().optional(),
  recipeId: z.uuid().optional(),
  /** g o ml de un alimento; raciones de lo demás. */
  amount: z.number().positive().max(5000).default(1),
  per: values.optional(),
});
export type MenuItemInput = z.input<typeof MenuItemInput>;

export const AdjustDayInput = z.object({ date: isoDate.optional(), message: z.string().trim().min(1).max(1000) });
export type AdjustDayInput = z.infer<typeof AdjustDayInput>;

export const LogMenuInput = z.object({ date: isoDate, meal: Meal, id: z.uuid().optional() });
export type LogMenuInput = z.infer<typeof LogMenuInput>;

// ── Respuestas ──────────────────────────────────────────────────────────────────────

/** Algo previsto con la cantidad que toca. */
export interface PlannedItem extends Omit<MenuItem, "entryId"> {
  /** Porción que coincide con la cantidad («1 mediano»), si hay. */
  portion: string | null;
  nutrients: Nutrients;
  logged: boolean;
}

export interface MenuDay {
  date: string;
  goal: Macros;
  /** Lo apuntado más lo que falta por comer. */
  total: Macros;
  meals: { meal: Meal; kcal: number; items: PlannedItem[] }[];
}

export interface MenuWeekView {
  weekStart: string;
  today: string;
  status: "none" | "generating" | "ready";
  error: string | null;
  /** Con IA se puede leer un menú. */
  ai: boolean;
  text: string;
  people: number;
  days: MenuDay[];
  /** Menús anteriores, para usarlos otra vez. */
  previous: { weekStart: string; text: string }[];
}

/** «1,3 raciones», «60 g», «1 mediano · 120 g». */
export const plannedDetail = (i: Pick<PlannedItem, "amount" | "unit" | "portion">) => [i.portion, amountLabel(i.amount, i.unit)].filter(Boolean).join(" · ");

/** Todo lo que hay en una comida, apuntado o solo previsto. `pending`: las kcal que faltan por apuntar. */
export function mealTotal(m: { entries: { nutrients: Nutrients }[]; planned: { nutrients: Nutrients }[] }): Macros & { pending: number } {
  const sum = (items: { nutrients: Nutrients }[]) => roundMacros(sumNutrients(items.map((i) => i.nutrients)));
  return { ...sum([...m.entries, ...m.planned]), pending: sum(m.planned).kcal };
}

/** Comidas de un día con lo suyo. */
export const menuMeals = (items: PlannedItem[]): MenuDay["meals"] =>
  MEALS.flatMap((meal) => {
    const own = items.filter((i) => i.meal === meal);
    return own.length ? [{ meal, kcal: roundMacros(sumNutrients(own.map((i) => i.nutrients))).kcal, items: own }] : [];
  });

// ── Lo que devuelve la IA ───────────────────────────────────────────────────────────

const NUM = { type: "number" };
const AI_ITEM = {
  type: "object",
  properties: {
    date: { type: "string" },
    meal: { type: "string", enum: MEALS },
    home: { type: "boolean" },
    name: { type: "string" },
    ref: { type: ["string", "null"] },
    amount: NUM,
    fixed: { type: "boolean" },
    kcal: NUM,
    protein: NUM,
    carbs: NUM,
    fat: NUM,
  },
  required: ["date", "meal", "home", "name", "ref", "amount", "fixed", "kcal", "protein", "carbs", "fat"],
  additionalProperties: false,
};
export const MENU_AI_SCHEMA = { type: "object", properties: { readable: { type: "boolean" }, text: { type: "string" }, items: { type: "array", items: AI_ITEM } }, required: ["readable", "text", "items"], additionalProperties: false };
export const ADJUST_AI_SCHEMA = { type: "object", properties: { reply: { type: "string" }, items: { type: "array", items: AI_ITEM } }, required: ["reply", "items"], additionalProperties: false };
export interface MenuAiItem extends Macros {
  date: string;
  meal: Meal;
  home: boolean;
  name: string;
  ref: string | null;
  amount: number;
  fixed: boolean;
}
