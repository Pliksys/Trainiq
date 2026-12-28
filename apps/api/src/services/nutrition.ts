import { and, asc, desc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import {
  addDays,
  dayGoal,
  eachDay,
  EntriesInput,
  macrosLeft,
  MEALS,
  NutritionTargets,
  nutrientsFor,
  portionLabel,
  RecipeInput,
  RecipePatch,
  roundMacros,
  scaleNutrients,
  SPORT_LABELS,
  suggestTargets,
  sumNutrients,
  today as todayIn,
  type CopyMeals,
  type DiaryEntry,
  type EntryPatch,
  type FoodPortion,
  type Meal,
  type Nutrients,
  type NutritionDay,
  type NutritionDaySummary,
  type NutritionSuggestions,
  type Recipe,
  type Suggestion,
} from "@trainiq/core";
import { activities, dailyMetrics, foodEntries, foods, recipes, users, type RecipeItem } from "../db/schema.js";
import { badRequest, HttpError, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { foodRows } from "./foods.js";
import { activityKcal, garminHome, HISTORY_DAYS, plannedKcal, restDayOf } from "./garminHome.js";
import { getUser, type User } from "./profile.js";
import { listWorkouts } from "./workouts.js";

/**
 * Diario de comidas, objetivo del día (base + lo que se gasta entrenando), sugerencias y
 * recetas. Lo apuntado guarda sus propios valores: no cambia si luego cambia el alimento.
 */

type EntryRow = typeof foodEntries.$inferSelect;
export type EntriesItems = EntriesInput["items"];
type NewEntry = typeof foodEntries.$inferInsert;

const r2 = (v: number) => Math.round(v * 100) / 100;
/** kcal enteras, gramos con un decimal y sal con dos. */
const round = (n: Nutrients): Nutrients => ({
  ...roundMacros(n),
  ...(n.fiber != null ? { fiber: Math.round(n.fiber * 10) / 10 } : {}),
  ...(n.sugars != null ? { sugars: Math.round(n.sugars * 10) / 10 } : {}),
  ...(n.satFat != null ? { satFat: Math.round(n.satFat * 10) / 10 } : {}),
  ...(n.salt != null ? { salt: r2(n.salt) } : {}),
});

const toEntry = (r: EntryRow, portions?: Portions): DiaryEntry => ({
  id: r.id,
  date: r.date,
  meal: r.meal,
  foodId: r.foodId,
  recipeId: r.recipeId,
  name: r.name,
  brand: r.brand,
  amount: r.amount,
  unit: r.unit,
  portion: portionLabel(r.foodId ? portions?.get(r.foodId) : undefined, r.amount),
  nutrients: round(nutrientsFor(r.per, r.amount, r.unit)),
});

type Portions = Map<string, FoodPortion[]>;

/** Porciones de los alimentos apuntados, para decir «1 mediano» y no solo los gramos. */
async function portionsOf(ctx: Ctx, rows: EntryRow[]): Promise<Portions> {
  const ids = [...new Set(rows.flatMap((r) => r.foodId ?? []))];
  if (!ids.length) return new Map();
  return new Map((await ctx.db.select({ id: foods.id, portions: foods.portions }).from(foods).where(inArray(foods.id, ids))).map((f) => [f.id, f.portions]));
}

const toEntries = async (ctx: Ctx, rows: EntryRow[]) => {
  const portions = await portionsOf(ctx, rows);
  return rows.map((r) => toEntry(r, portions));
};

const targetsOf = (u: User): NutritionTargets & { suggested: boolean } => ({ ...(u.nutritionTargets ?? suggestTargets(u.weightKg)), suggested: !u.nutritionTargets });

export async function getTargets(ctx: Ctx) {
  return targetsOf(await getUser(ctx));
}

/** Guarda los objetivos (null vuelve a los propuestos con el peso). */
export async function setTargets(ctx: Ctx, input: NutritionTargets | null) {
  const nutritionTargets = input ? NutritionTargets.parse(input) : null;
  await ctx.db.update(users).set({ nutritionTargets, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
  return getTargets(ctx);
}

/**
 * kcal de entrenar de cada día: las activas de sus actividades y, para lo que aún no tiene
 * actividad, lo que suele gastar en ese deporte. Un día pasado solo cuenta lo hecho.
 */
async function trainingByDay(ctx: Ctx, u: User, from: string, to: string, today: string) {
  const since = addDays(today, -HISTORY_DAYS);
  const metrics = await ctx.db
    .select({ date: dailyMetrics.date, details: dailyMetrics.details })
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), gte(dailyMetrics.date, since), lte(dailyMetrics.date, today)))
    .orderBy(dailyMetrics.date);
  // Sin Garmin, el reposo se aproxima a 1 kcal por kg y hora.
  const restDay = restDayOf(metrics, today) ?? (u.weightKg ?? 70) * 24;
  const { acts, bySport } = await activityKcal(ctx, from < since ? from : since, to > today ? to : today, restDay);
  const out = new Map<string, NutritionDay["training"]["items"]>(eachDay(from, to).map((d) => [d, []]));
  for (const a of acts) out.get(a.date)?.push({ title: a.title ?? SPORT_LABELS[a.sport], sport: a.sport, kcal: Math.round(a.kcal), done: true });
  // Sin kcal del reloj (a mano o de otra app), lo que suele gastar en ese deporte.
  const noKcal = await ctx.db
    .select({ date: activities.date, sport: activities.sport, title: activities.title, durationS: activities.durationS })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), gte(activities.date, from), lte(activities.date, to), isNull(activities.calories)));
  for (const a of noKcal) out.get(a.date)?.push({ title: a.title ?? SPORT_LABELS[a.sport], sport: a.sport, kcal: Math.round(plannedKcal(a.sport, a.durationS, bySport, u.weightKg)), done: true });
  for (const w of await listWorkouts(ctx, from, to)) {
    // Una sesión de fuerza hecha en Trainiq puede no tener actividad.
    const done = !!w.strengthResult;
    if (w.activityId || !w.plannedDurationS || (!done && w.date < today)) continue;
    out.get(w.date)?.push({ title: w.title, sport: w.sport, kcal: Math.round(plannedKcal(w.sport, w.plannedDurationS, bySport, u.weightKg)), done });
  }
  return out;
}

const kcalOfTraining = (items: { kcal: number }[]) => items.reduce((s, i) => s + i.kcal, 0);

async function burnedOn(ctx: Ctx, date: string, today: string): Promise<NutritionDay["burned"]> {
  if (date > today) return null;
  if (date === today) {
    const day = (await garminHome(ctx, today))?.day;
    const k = day?.kcal;
    return k ? { total: Math.round(k.total), active: Math.round(k.active), resting: Math.round(k.resting), forecast: k.forecast ?? null, dataUntil: day.dataUntil } : null;
  }
  const [r] = await ctx.db.select({ details: dailyMetrics.details }).from(dailyMetrics).where(and(eq(dailyMetrics.userId, ctx.userId), eq(dailyMetrics.date, date)));
  const d = r?.details?.day;
  if (d?.totalKcal == null || d.activeKcal == null) return null;
  return { total: Math.round(d.totalKcal), active: Math.round(d.activeKcal), resting: Math.round(Math.max(0, d.totalKcal - d.activeKcal)), forecast: null, dataUntil: null };
}

const entriesBetween = (ctx: Ctx, from: string, to: string) =>
  ctx.db
    .select()
    .from(foodEntries)
    .where(and(eq(foodEntries.userId, ctx.userId), gte(foodEntries.date, from), lte(foodEntries.date, to)))
    .orderBy(asc(foodEntries.date), asc(foodEntries.createdAt));

export async function nutritionDay(ctx: Ctx, date?: string): Promise<NutritionDay> {
  const u = await getUser(ctx);
  const today = todayIn(u.timeZone);
  const day = date ?? today;
  const targets = targetsOf(u);
  const items = (await trainingByDay(ctx, u, day, day, today)).get(day)!;
  const training = { kcal: kcalOfTraining(items), items };
  const rows = await entriesBetween(ctx, day, day);
  const portions = await portionsOf(ctx, rows);
  // Se suma sin redondear cada alimento.
  const eaten = sumNutrients(rows.map((r) => nutrientsFor(r.per, r.amount, r.unit)));
  const goal = dayGoal(targets, training.kcal);
  return {
    date: day,
    today,
    targets,
    training,
    goal,
    eaten: round(eaten),
    left: macrosLeft(goal, eaten),
    meals: MEALS.map((meal) => {
      const own = rows.filter((r) => r.meal === meal);
      return { meal, ...roundMacros(sumNutrients(own.map((r) => nutrientsFor(r.per, r.amount, r.unit)))), entries: own.map((r) => toEntry(r, portions)) };
    }),
    burned: await burnedOn(ctx, day, today),
  };
}

export async function nutritionRange(ctx: Ctx, from: string, to: string): Promise<NutritionDaySummary[]> {
  const u = await getUser(ctx);
  const targets = targetsOf(u);
  const training = await trainingByDay(ctx, u, from, to, todayIn(u.timeZone));
  const rows = await entriesBetween(ctx, from, to);
  return eachDay(from, to).map((date) => {
    const own = rows.filter((r) => r.date === date);
    return { date, eaten: roundMacros(sumNutrients(own.map((r) => nutrientsFor(r.per, r.amount, r.unit)))), goal: dayGoal(targets, kcalOfTraining(training.get(date)!)), logged: own.length > 0 };
  });
}

/** Resumen para Inicio. */
export async function nutritionHome(ctx: Ctx) {
  const { goal, eaten, left, targets } = await nutritionDay(ctx);
  return { goal, eaten: roundMacros(eaten), left, suggested: targets.suggested };
}

// ── Apuntar ─────────────────────────────────────────────────────────────────────────

export async function addEntries(ctx: Ctx, input: EntriesInput): Promise<DiaryEntry[]> {
  const p = EntriesInput.parse(input);
  const chosen = await foodRows(ctx, p.items.flatMap((i) => ("foodId" in i ? [i.foodId] : [])));
  const own = new Map((p.items.some((i) => "recipeId" in i) ? await listRecipes(ctx) : []).map((r) => [r.id, r]));
  const rows = p.items.map((i): NewEntry => {
    const base = { userId: ctx.userId, date: p.date, meal: p.meal };
    if ("foodId" in i) {
      const f = chosen.get(i.foodId)!;
      return { ...base, foodId: f.id, name: f.name, brand: f.brand, amount: i.amount, unit: f.unit, per: f.per100 };
    }
    if ("recipeId" in i) {
      const r = own.get(i.recipeId);
      if (!r) throw notFound("Receta");
      return { ...base, recipeId: r.id, name: r.name, amount: i.servings, unit: "serving", per: perServing(r.items, r.servings) };
    }
    return { ...base, name: i.name, amount: 1, unit: "serving", per: { kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat } };
  });
  return toEntries(ctx, await ctx.db.insert(foodEntries).values(rows).returning());
}

export async function updateEntry(ctx: Ctx, id: string, patch: EntryPatch): Promise<DiaryEntry> {
  const [r] = await ctx.db
    .update(foodEntries)
    .set({ ...(patch.amount !== undefined ? { amount: patch.amount } : {}), ...(patch.meal ? { meal: patch.meal } : {}), ...(patch.date ? { date: patch.date } : {}) })
    .where(and(eq(foodEntries.id, id), eq(foodEntries.userId, ctx.userId)))
    .returning();
  if (!r) throw notFound("Apunte");
  return (await toEntries(ctx, [r]))[0]!;
}

export async function deleteEntry(ctx: Ctx, id: string): Promise<void> {
  const r = await ctx.db.delete(foodEntries).where(and(eq(foodEntries.id, id), eq(foodEntries.userId, ctx.userId))).returning({ id: foodEntries.id });
  if (!r.length) throw notFound("Apunte");
}

/** Copia lo apuntado otro día (una comida o todas) con sus mismas cantidades. */
export async function copyMeals(ctx: Ctx, { from, to, meal }: CopyMeals): Promise<DiaryEntry[]> {
  if (from === to) throw badRequest("Elige otro día para copiar");
  const rows = (await entriesBetween(ctx, from, from)).filter((r) => !meal || r.meal === meal);
  if (!rows.length) throw new HttpError(404, "No hay nada apuntado ese día");
  return toEntries(ctx, await ctx.db.insert(foodEntries).values(rows.map(({ id: _i, createdAt: _c, ...r }) => ({ ...r, date: to }))).returning());
}

/** Días hacia atrás de los que salen los habituales. */
const USUAL_DAYS = 60;

export async function suggestions(ctx: Ctx, meal: Meal, date: string): Promise<NutritionSuggestions> {
  const rows = await ctx.db
    .select()
    .from(foodEntries)
    .where(and(eq(foodEntries.userId, ctx.userId), gte(foodEntries.date, addDays(date, -USUAL_DAYS)), lte(foodEntries.date, date)))
    .orderBy(desc(foodEntries.createdAt));
  const portions = await portionsOf(ctx, rows);
  const key = (r: EntryRow) => r.foodId ?? r.recipeId ?? `${r.name}|${r.brand ?? ""}`;
  const suggest = (r: EntryRow): Suggestion => {
    const { id: _i, date: _d, meal: _m, ...rest } = toEntry(r, portions);
    return rest;
  };
  // El primero de cada clave es el más reciente: su cantidad es la que se ofrece.
  const last = new Map<string, EntryRow>();
  const days = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.meal !== meal) continue;
    if (!last.has(key(r))) last.set(key(r), r);
    days.set(key(r), (days.get(key(r)) ?? new Set()).add(r.date));
  }
  const usual = [...days].filter(([, d]) => d.size >= 2).sort((a, b) => b[1].size - a[1].size).slice(0, 8).map(([k]) => last.get(k)!);
  const shown = new Set(usual.map(key));
  const recent: EntryRow[] = [];
  for (const r of rows) {
    if (recent.length >= 12) break;
    if (shown.has(key(r))) continue;
    shown.add(key(r));
    recent.push(r);
  }
  const prev = rows.filter((r) => r.meal === meal && r.date < date && r.date >= addDays(date, -7));
  const prevDate = prev.reduce<string | null>((m, r) => (m && m >= r.date ? m : r.date), null);
  const again = prev.filter((r) => r.date === prevDate).reverse();
  return {
    usual: usual.map(suggest),
    repeat: prevDate ? { date: prevDate, kcal: Math.round(sumNutrients(again.map((r) => nutrientsFor(r.per, r.amount, r.unit))).kcal), items: again.map(suggest) } : null,
    recent: recent.map(suggest),
  };
}

// ── Recetas ─────────────────────────────────────────────────────────────────────────

const totalOf = (items: Pick<RecipeItem, "amount" | "unit" | "per100">[]) => sumNutrients(items.map((i) => nutrientsFor(i.per100, i.amount, i.unit)));
const perServing = (items: Pick<RecipeItem, "amount" | "unit" | "per100">[], servings: number) => scaleNutrients(totalOf(items), 1 / servings);

const toRecipe = (r: typeof recipes.$inferSelect): Recipe => ({
  id: r.id,
  name: r.name,
  servings: r.servings,
  notes: r.notes,
  items: r.items.map((i) => ({ ...i, nutrients: round(nutrientsFor(i.per100, i.amount, i.unit)) })),
  total: round(totalOf(r.items)),
  perServing: round(perServing(r.items, r.servings)),
  updatedAt: r.updatedAt.toISOString(),
});

export async function listRecipes(ctx: Ctx): Promise<Recipe[]> {
  return (await ctx.db.select().from(recipes).where(eq(recipes.userId, ctx.userId)).orderBy(asc(recipes.name))).map(toRecipe);
}

export async function getRecipe(ctx: Ctx, id: string): Promise<Recipe> {
  const [r] = await ctx.db.select().from(recipes).where(and(eq(recipes.id, id), eq(recipes.userId, ctx.userId)));
  if (!r) throw notFound("Receta");
  return toRecipe(r);
}

/** Ingredientes con los datos de ahora; los de un alimento ya borrado conservan los que tenían. */
async function recipeItems(ctx: Ctx, items: RecipeInput["items"], before: RecipeItem[] = []): Promise<RecipeItem[]> {
  const old = new Map(before.map((i) => [i.foodId, i]));
  const fresh = await foodRows(ctx, items.filter((i) => !old.has(i.foodId)).map((i) => i.foodId));
  return items.map(({ foodId, amount }) => {
    const f = fresh.get(foodId);
    return f ? { foodId, name: f.name, brand: f.brand, amount, unit: f.unit, per100: f.per100 } : { ...old.get(foodId)!, amount };
  });
}

export async function createRecipe(ctx: Ctx, input: RecipeInput): Promise<Recipe> {
  const p = RecipeInput.parse(input);
  const [r] = await ctx.db.insert(recipes).values({ userId: ctx.userId, name: p.name, servings: p.servings, notes: p.notes || null, items: await recipeItems(ctx, p.items) }).returning();
  return toRecipe(r!);
}

export async function updateRecipe(ctx: Ctx, id: string, patch: RecipePatch): Promise<Recipe> {
  const p = RecipePatch.parse(patch);
  const cur = await getRecipe(ctx, id);
  const [r] = await ctx.db
    .update(recipes)
    .set({
      ...(p.name !== undefined ? { name: p.name } : {}),
      ...(p.servings !== undefined ? { servings: p.servings } : {}),
      ...(p.notes !== undefined ? { notes: p.notes || null } : {}),
      ...(p.items ? { items: await recipeItems(ctx, p.items, cur.items.map(({ nutrients: _n, ...i }) => i)) } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(recipes.id, id), eq(recipes.userId, ctx.userId)))
    .returning();
  return toRecipe(r!);
}

export async function deleteRecipe(ctx: Ctx, id: string): Promise<void> {
  const r = await ctx.db.delete(recipes).where(and(eq(recipes.id, id), eq(recipes.userId, ctx.userId))).returning({ id: recipes.id });
  if (!r.length) throw notFound("Receta");
}
