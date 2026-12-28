import { and, asc, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import {
  FoodInput,
  FoodPatch,
  foldText,
  normalizeBarcode,
  searchRank,
  searchTerms,
  type BarcodeResult,
  type Food,
  type FoodPortion,
  type FoodUnit,
  type Nutrients,
} from "@trainiq/core";
import { SEED_FOODS } from "../data/foods.js";
import type { Db } from "../db/client.js";
import { foodEntries, foods } from "../db/schema.js";
import { badRequest, conflict, HttpError, notFound } from "../errors.js";
import type { Ctx } from "./context.js";

/**
 * Alimentos: genéricos de Ciqual (vienen con Trainiq), productos de Open Food Facts (se piden
 * por su código de barras y quedan guardados para todos) y los propios de cada atleta.
 */

export type FoodRow = typeof foods.$inferSelect;

/** Id fijo de un genérico a partir de su código de Ciqual. */
export const ciqualId = (code: string | number) => `00000000-0000-4000-8000-${String(code).padStart(12, "0")}`;

const searchTextOf = (...parts: (string | null | undefined)[]) => foldText(parts.filter(Boolean).join(" "));

export async function seedFoods(db: Db): Promise<void> {
  const rows = SEED_FOODS.map((f) => ({
    id: ciqualId(f.code),
    ownerId: null,
    source: "ciqual" as const,
    name: f.name,
    unit: f.unit,
    per100: f.per100,
    portions: f.portions,
    searchText: searchTextOf(f.name, f.aliases),
  }));
  await db
    .insert(foods)
    .values(rows)
    .onConflictDoUpdate({
      target: foods.id,
      set: { name: sql`excluded.name`, unit: sql`excluded.unit`, per100: sql`excluded.per_100`, portions: sql`excluded.portions`, searchText: sql`excluded.search_text` },
    });
}

const visible = (ctx: Ctx) => or(isNull(foods.ownerId), eq(foods.ownerId, ctx.userId));

/** Última cantidad apuntada de cada alimento. */
async function lastAmounts(ctx: Ctx, ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await ctx.db
    .selectDistinctOn([foodEntries.foodId], { foodId: foodEntries.foodId, amount: foodEntries.amount })
    .from(foodEntries)
    .where(and(eq(foodEntries.userId, ctx.userId), inArray(foodEntries.foodId, ids)))
    .orderBy(foodEntries.foodId, desc(foodEntries.createdAt));
  return new Map(rows.map((r) => [r.foodId!, r.amount]));
}

async function toFoods(ctx: Ctx, rows: FoodRow[]): Promise<Food[]> {
  const last = await lastAmounts(ctx, rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    name: r.name,
    brand: r.brand,
    barcode: r.barcode,
    unit: r.unit,
    per100: r.per100,
    portions: r.portions,
    own: r.ownerId === ctx.userId,
    lastAmount: last.get(r.id) ?? null,
  }));
}

const one = async (ctx: Ctx, r: FoodRow) => (await toFoods(ctx, [r]))[0]!;

export async function searchFoods(ctx: Ctx, q: string, limit = 40): Promise<Food[]> {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const rows = await ctx.db
    .select()
    .from(foods)
    .where(and(visible(ctx), ...terms.map((t) => like(foods.searchText, `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`))))
    .limit(400);
  // El propio sustituye al compartido con el mismo código (es su corrección).
  const mine = new Set(rows.filter((r) => r.ownerId && r.barcode).map((r) => r.barcode));
  const found = await toFoods(ctx, rows.filter((r) => r.ownerId || !r.barcode || !mine.has(r.barcode)));
  // Lo que ya ha usado o es suyo, antes; después, por parecido.
  const rank = (f: Food) => searchRank(f.name, terms) - (f.own ? 150 : 0) - (f.lastAmount != null ? 150 : 0);
  return found.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "es")).slice(0, limit);
}

export async function myFoods(ctx: Ctx): Promise<Food[]> {
  return toFoods(ctx, await ctx.db.select().from(foods).where(eq(foods.ownerId, ctx.userId)).orderBy(asc(foods.name)));
}

/** Los alimentos con esos ids que puede ver (falla si falta alguno). */
export async function foodRows(ctx: Ctx, ids: string[]): Promise<Map<string, FoodRow>> {
  const wanted = [...new Set(ids)];
  const rows = wanted.length ? await ctx.db.select().from(foods).where(and(visible(ctx), inArray(foods.id, wanted))) : [];
  if (rows.length !== wanted.length) throw notFound("Alimento");
  return new Map(rows.map((r) => [r.id, r]));
}

export async function getFood(ctx: Ctx, id: string): Promise<Food> {
  return one(ctx, (await foodRows(ctx, [id])).get(id)!);
}

async function checkBarcode(ctx: Ctx, barcode: string | null | undefined, except?: string) {
  if (!barcode) return;
  const [other] = await ctx.db.select({ id: foods.id, name: foods.name }).from(foods).where(and(eq(foods.ownerId, ctx.userId), eq(foods.barcode, barcode)));
  if (other && other.id !== except) throw conflict(`Ya tienes «${other.name}» con ese código de barras`);
}

export async function createFood(ctx: Ctx, input: FoodInput): Promise<Food> {
  const f = FoodInput.parse(input);
  await checkBarcode(ctx, f.barcode);
  const [row] = await ctx.db
    .insert(foods)
    .values({ ownerId: ctx.userId, source: "own", barcode: f.barcode ?? null, name: f.name, brand: f.brand || null, unit: f.unit, per100: f.per100, portions: f.portions, searchText: searchTextOf(f.name, f.brand) })
    .returning();
  return one(ctx, row!);
}

export async function updateFood(ctx: Ctx, id: string, patch: FoodPatch): Promise<Food> {
  const p = FoodPatch.parse(patch);
  const [cur] = await ctx.db.select().from(foods).where(and(eq(foods.id, id), eq(foods.ownerId, ctx.userId)));
  if (!cur) throw notFound("Alimento");
  await checkBarcode(ctx, p.barcode, id);
  const next = { ...cur, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as FoodRow;
  const [row] = await ctx.db
    .update(foods)
    .set({ barcode: next.barcode, name: next.name, brand: next.brand || null, unit: next.unit, per100: next.per100, portions: next.portions, searchText: searchTextOf(next.name, next.brand), updatedAt: new Date() })
    .where(and(eq(foods.id, id), eq(foods.ownerId, ctx.userId)))
    .returning();
  return one(ctx, row!);
}

/** Lo ya apuntado y las recetas conservan sus valores. */
export async function deleteFood(ctx: Ctx, id: string): Promise<void> {
  const r = await ctx.db.delete(foods).where(and(eq(foods.id, id), eq(foods.ownerId, ctx.userId))).returning({ id: foods.id });
  if (!r.length) throw notFound("Alimento");
}

// ── Open Food Facts ─────────────────────────────────────────────────────────────────

const OFF_FIELDS = "code,product_name,product_name_es,brands,quantity,product_quantity,product_quantity_unit,serving_quantity,serving_quantity_unit,nutriments";
/** Los productos cambian de receta: a los 90 días se vuelve a preguntar. */
const OFF_MAX_AGE_MS = 90 * 86_400_000;

export interface OffProduct {
  name: string | null;
  brand: string | null;
  unit: FoodUnit;
  /** Null si la ficha no tiene las kcal y los tres macros. */
  per100: Nutrients | null;
  portions: FoodPortion[];
}

/** Lee la ficha de Open Food Facts (null si no tiene ese producto). */
export function parseOffProduct(body: unknown): OffProduct | null {
  const p = (body as { status?: number; product?: Record<string, unknown> } | null)?.product;
  if (!p) return null;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const n = (p.nutriments ?? {}) as Record<string, unknown>;
  const val = (v: unknown, max: number) => {
    const x = typeof v === "string" ? Number(v) : v;
    return typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max ? Math.round(x * 100) / 100 : null;
  };
  const g = (k: string) => val(n[`${k}_100g`], 100);
  const protein = g("proteins");
  const carbs = g("carbohydrates");
  const fat = g("fat");
  const kj = val(n["energy_100g"], 4000) ?? val(n["energy-kj_100g"], 4000);
  const kcal = val(n["energy-kcal_100g"], 950) ?? (kj != null ? Math.round(kj / 4.184) : null);
  const complete = protein != null && carbs != null && fat != null && kcal != null && protein + carbs + fat <= 105;
  const quantityUnit = text(p.product_quantity_unit, 5) ?? /\d\s*(ml|cl|l)\b/i.exec(text(p.quantity, 60) ?? "")?.[1] ?? "g";
  const unit: FoodUnit = /^(ml|cl|l)$/i.test(quantityUnit) ? "ml" : "g";
  const serving = val(p.serving_quantity, 2000);
  const pack = val(p.product_quantity, 2000);
  return {
    name: text(p.product_name_es, 120) ?? text(p.product_name, 120),
    brand: text(p.brands, 200)?.split(",")[0]?.trim().slice(0, 80) || null,
    unit,
    per100: complete ? { kcal, protein, carbs, fat, fiber: g("fiber"), sugars: g("sugars"), satFat: g("saturated-fat"), salt: g("salt") } : null,
    portions: [...(serving ? [{ label: "1 ración", amount: serving }] : []), ...(pack && pack !== serving ? [{ label: "1 envase", amount: pack }] : [])],
  };
}

export interface OffOptions {
  /** Para los tests: sustituye a la red. */
  fetch?: typeof fetch;
}

export class FoodLookup {
  constructor(private readonly opts: OffOptions = {}) {}

  private async fetchOff(code: string): Promise<OffProduct | null> {
    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS}`, {
        headers: { "user-agent": "Trainiq/1.0", accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new HttpError(503, "No se pudo consultar Open Food Facts; prueba otra vez o créalo a mano");
    }
    if (res.status === 404) return null;
    if (res.status === 429) throw new HttpError(429, "Demasiadas consultas seguidas a Open Food Facts; espera un minuto");
    const body = res.ok ? await res.json().catch(() => undefined) : undefined;
    if (body === undefined) throw new HttpError(503, "Open Food Facts no responde bien ahora; prueba otra vez o créalo a mano");
    return parseOffProduct(body);
  }

  /** Busca un código: primero lo propio, luego lo ya guardado y, si no, Open Food Facts. */
  async byBarcode(ctx: Ctx, raw: string): Promise<BarcodeResult> {
    const barcode = normalizeBarcode(raw);
    if (!barcode) throw badRequest("El código de barras no es válido: revisa los números");
    const rows = await ctx.db.select().from(foods).where(and(visible(ctx), eq(foods.barcode, barcode)));
    const own = rows.find((r) => r.ownerId);
    if (own) return { food: await one(ctx, own), draft: null, barcode };
    const cached = rows[0];
    if (cached && Date.now() - cached.updatedAt.getTime() < OFF_MAX_AGE_MS) return { food: await one(ctx, cached), draft: null, barcode };
    let p: OffProduct | null;
    try {
      p = await this.fetchOff(barcode);
    } catch (e) {
      if (cached) return { food: await one(ctx, cached), draft: null, barcode };
      throw e;
    }
    if (!p?.per100 || !p.name) {
      if (cached) return { food: await one(ctx, cached), draft: null, barcode };
      return { food: null, draft: { name: p?.name ?? null, brand: p?.brand ?? null }, barcode };
    }
    const values = { source: "off" as const, barcode, name: p.name, brand: p.brand, unit: p.unit, per100: p.per100, portions: p.portions, searchText: searchTextOf(p.name, p.brand), updatedAt: new Date() };
    const [row] = await ctx.db
      .insert(foods)
      .values({ ownerId: null, ...values })
      .onConflictDoUpdate({ target: foods.barcode, targetWhere: isNull(foods.ownerId), set: values })
      .returning();
    return { food: await one(ctx, row!), draft: null, barcode };
  }
}
