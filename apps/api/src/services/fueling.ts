import { and, eq } from "drizzle-orm";
import {
  buildFuelingPlan,
  DEFAULT_FUEL_PRODUCTS,
  defaultSegments,
  FuelingSettings,
  FuelProducts,
  suggestFueling,
  suggestFuelingSettings,
  type FuelingPlan,
  type FuelProduct,
  type Sport,
} from "@trainiq/core";
import { events, users } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { getEvent } from "./events.js";
import { getUser } from "./profile.js";
import { eventsWeather } from "./weather.js";
import { getWorkout } from "./workouts.js";

/**
 * Plan de avituallamiento de cada carrera (ajustes guardados en el evento o propuestos) y de
 * los entrenos largos (> 90', propuesto), con los productos del atleta.
 */

/** Entrenos a partir de esta duración llevan plan propuesto. */
export const LONG_WORKOUT_S = 90 * 60;

export async function getFuelProducts(ctx: Ctx): Promise<{ products: FuelProduct[]; custom: boolean }> {
  const u = await getUser(ctx);
  return { products: u.fuelProducts ?? DEFAULT_FUEL_PRODUCTS, custom: !!u.fuelProducts };
}

/** Guarda los productos (null vuelve a los de ejemplo). */
export async function setFuelProducts(ctx: Ctx, list: FuelProduct[] | null) {
  const parsed = list ? FuelProducts.parse(list) : null;
  if (parsed && new Set(parsed.map((p) => p.id)).size !== parsed.length) throw badRequest("Hay productos con el mismo id");
  await ctx.db.update(users).set({ fuelProducts: parsed, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
  return getFuelProducts(ctx);
}

export interface FuelingView {
  settings: FuelingSettings;
  /** true: aún no se ha guardado (son los valores propuestos). */
  suggested: boolean;
  plan: FuelingPlan;
  products: FuelProduct[];
  /** Máxima prevista el día de la carrera (si cae en la previsión). */
  tempC: number | null;
}

export async function eventFueling(ctx: Ctx, eventId: string): Promise<FuelingView> {
  const e = await getEvent(ctx, eventId);
  const u = await getUser(ctx);
  const { products } = await getFuelProducts(ctx);
  const w = (await eventsWeather(ctx).catch(() => [])).find((x) => x.eventId === e.id);
  const tempC = w ? Math.round(w.day.maxC) : null;
  const settings = e.fueling ?? suggestFuelingSettings(e, { thresholdPace: u.thresholdPace, tempC });
  return { settings, suggested: !e.fueling, plan: buildFuelingPlan(settings, products), products, tempC };
}

/** Guarda los ajustes del plan de un evento (null vuelve al propuesto). */
export async function setEventFueling(ctx: Ctx, eventId: string, settings: FuelingSettings | null): Promise<FuelingView> {
  const parsed = settings ? FuelingSettings.parse(settings) : null;
  const r = await ctx.db
    .update(events)
    .set({ fueling: parsed, updatedAt: new Date() })
    .where(and(eq(events.id, eventId), eq(events.userId, ctx.userId)))
    .returning({ id: events.id });
  if (!r.length) throw notFound("Evento");
  return eventFueling(ctx, eventId);
}

/** Plan propuesto para un entreno largo (null si dura menos de 90' o es de fuerza/movilidad/natación). */
export async function workoutFueling(ctx: Ctx, workoutId: string): Promise<FuelingView | null> {
  const w = await getWorkout(ctx, workoutId);
  const dur = w.plannedDurationS ?? 0;
  if (dur < LONG_WORKOUT_S || ["strength", "mobility", "swim"].includes(w.sport)) return null;
  const { products } = await getFuelProducts(ctx);
  const sport = w.sport as Sport;
  const base = suggestFueling(dur, sport);
  const settings: FuelingSettings = { segments: defaultSegments(dur, sport), ...base, productIds: [], intervalMin: 20 };
  return { settings, suggested: true, plan: buildFuelingPlan(settings, products), products, tempC: null };
}
