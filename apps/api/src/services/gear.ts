import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { GEAR_SPORTS, gearKindFor, gearLabel, gearProgress, isVirtualRide, type GearInput, type GearKind, type GearPatch, type Sport } from "@trainiq/core";
import { activities, activityGear, gear } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import type { Ctx } from "./context.js";

/**
 * Material (zapatillas y neumáticos): km de cada pieza = los de inicio + la distancia de las
 * actividades en que se usa. Las actividades nuevas llevan el material predeterminado de su
 * deporte (el ciclismo virtual, ninguno), y se avisa (push) al llegar a los km elegidos.
 */

export type GearRow = typeof gear.$inferSelect;

export interface GearView extends GearRow {
  label: string;
  /** Km totales: inicio + actividades. */
  totalKm: number;
  activityCount: number;
  lastUsed: string | null;
  /** Barra hacia el máximo (null sin máximo). */
  progress: { pct: number; over: boolean } | null;
  /** Ha llegado a los km del aviso. */
  alert: boolean;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

async function withTotals(ctx: Ctx, rows: GearRow[]): Promise<GearView[]> {
  if (!rows.length) return [];
  const sums = await ctx.db
    .select({
      gearId: activityGear.gearId,
      meters: sql<number>`coalesce(sum(${activities.distanceM}), 0)::float`,
      n: sql<number>`count(*)::int`,
      last: sql<string | null>`max(${activities.date})`,
    })
    .from(activityGear)
    .innerJoin(activities, eq(activities.id, activityGear.activityId))
    .where(inArray(activityGear.gearId, rows.map((g) => g.id)))
    .groupBy(activityGear.gearId);
  const by = new Map(sums.map((s) => [s.gearId, s]));
  return rows.map((g) => {
    const s = by.get(g.id);
    const totalKm = r1(g.startKm + (s?.meters ?? 0) / 1000);
    return {
      ...g,
      label: gearLabel(g),
      totalKm,
      activityCount: s?.n ?? 0,
      lastUsed: s?.last ?? null,
      progress: gearProgress(totalKm, g.maxKm),
      alert: g.notifyKm != null && totalKm >= g.notifyKm,
    };
  });
}

export async function listGear(ctx: Ctx): Promise<GearView[]> {
  const rows = await ctx.db.select().from(gear).where(eq(gear.userId, ctx.userId)).orderBy(asc(gear.kind), asc(gear.createdAt));
  return withTotals(ctx, rows);
}

async function own(ctx: Ctx, id: string): Promise<GearRow> {
  const [g] = await ctx.db.select().from(gear).where(and(eq(gear.id, id), eq(gear.userId, ctx.userId)));
  if (!g) throw notFound("Material");
  return g;
}

export async function getGear(ctx: Ctx, id: string): Promise<GearView> {
  return (await withTotals(ctx, [await own(ctx, id)]))[0]!;
}

function checkSport(kind: GearKind, sport: string | null | undefined) {
  if (sport && gearKindFor(sport as Sport) !== kind) throw badRequest(kind === "shoes" ? "Unas zapatillas van con carrera, caminar o senderismo" : "Los neumáticos van con ciclismo o BTT");
}

/** Unas zapatillas por deporte: al marcar unas como predeterminadas, las demás dejan de serlo. */
async function oneDefaultShoe(ctx: Ctx, kind: GearKind, sport: string | null | undefined, except?: string) {
  if (kind !== "shoes" || !sport) return;
  const others = await ctx.db
    .select({ id: gear.id })
    .from(gear)
    .where(and(eq(gear.userId, ctx.userId), eq(gear.kind, "shoes"), eq(gear.defaultSport, sport as "run")));
  for (const o of others) if (o.id !== except) await ctx.db.update(gear).set({ defaultSport: null, updatedAt: new Date() }).where(eq(gear.id, o.id));
}

export async function createGear(ctx: Ctx, input: GearInput): Promise<GearView> {
  checkSport(input.kind, input.defaultSport);
  await oneDefaultShoe(ctx, input.kind, input.defaultSport);
  const [g] = await ctx.db
    .insert(gear)
    .values({
      userId: ctx.userId,
      kind: input.kind,
      defaultSport: input.defaultSport ?? null,
      brand: input.brand || null,
      model: input.model || null,
      name: input.name || null,
      purchasedOn: input.purchasedOn ?? null,
      startKm: input.startKm ?? 0,
      maxKm: input.maxKm ?? null,
      notifyKm: input.notifyKm ?? null,
    })
    .returning();
  return getGear(ctx, g!.id);
}

export async function updateGear(ctx: Ctx, id: string, patch: GearPatch): Promise<GearView> {
  const cur = await own(ctx, id);
  const { retired, ...rest } = patch;
  if (rest.defaultSport !== undefined) checkSport(cur.kind, rest.defaultSport);
  const set: Partial<typeof gear.$inferInsert> = { updatedAt: new Date() };
  for (const [k, v] of Object.entries(rest)) if (v !== undefined) (set as Record<string, unknown>)[k] = typeof v === "string" && !v ? null : v;
  // Al cambiar el aviso (o los km de inicio), se puede volver a avisar.
  if (rest.notifyKm !== undefined || rest.startKm !== undefined) set.notifiedAt = null;
  if (retired !== undefined) {
    set.retiredAt = retired ? new Date() : null;
    if (retired) set.defaultSport = null; // una pieza retirada no se pone sola en actividades nuevas
  }
  if (set.defaultSport) await oneDefaultShoe(ctx, cur.kind, set.defaultSport, id);
  await ctx.db.update(gear).set(set).where(and(eq(gear.id, id), eq(gear.userId, ctx.userId)));
  return getGear(ctx, id);
}

/** Borra la pieza (y su uso en las actividades). Para conservarla, retirarla. */
export async function deleteGear(ctx: Ctx, id: string): Promise<void> {
  await own(ctx, id);
  await ctx.db.delete(gear).where(and(eq(gear.id, id), eq(gear.userId, ctx.userId)));
}

/** Material de una actividad. */
export async function activityGearOf(ctx: Ctx, activityId: string): Promise<GearView[]> {
  const rows = await ctx.db
    .select({ g: gear })
    .from(activityGear)
    .innerJoin(gear, eq(gear.id, activityGear.gearId))
    .where(and(eq(activityGear.activityId, activityId), eq(gear.userId, ctx.userId)));
  return withTotals(ctx, rows.map((r) => r.g));
}

/** Cambia el material de una actividad (unas zapatillas; hasta dos neumáticos). */
export async function setActivityGear(ctx: Ctx, activityId: string, gearIds: string[]): Promise<GearView[]> {
  const [a] = await ctx.db.select({ sport: activities.sport, virtual: activities.virtual }).from(activities).where(and(eq(activities.id, activityId), eq(activities.userId, ctx.userId)));
  if (!a) throw notFound("Actividad");
  const ids = [...new Set(gearIds)];
  const kind = gearKindFor(a.sport);
  if (ids.length) {
    if (isVirtualRide(a)) throw badRequest("El ciclismo virtual no lleva neumáticos");
    if (!kind) throw badRequest("Esta actividad no lleva material (solo carrera, caminar, senderismo, bici y BTT)");
    const rows = await ctx.db.select().from(gear).where(and(eq(gear.userId, ctx.userId), inArray(gear.id, ids)));
    if (rows.length !== ids.length) throw notFound("Material");
    if (rows.some((g) => g.kind !== kind)) throw badRequest(kind === "shoes" ? "En carrera, caminar y senderismo van zapatillas" : "En bici van neumáticos");
    if (kind === "shoes" && ids.length > 1) throw badRequest("Elige unas zapatillas");
    if (kind === "tyres" && ids.length > 2) throw badRequest("Como mucho dos neumáticos (delantero y trasero)");
  }
  await ctx.db.delete(activityGear).where(eq(activityGear.activityId, activityId));
  if (ids.length) await ctx.db.insert(activityGear).values(ids.map((gearId) => ({ activityId, gearId })));
  return activityGearOf(ctx, activityId);
}

/**
 * Pone una pieza en las actividades ya hechas de su deporte desde una fecha que aún no
 * llevan material de su tipo (neumáticos: con menos de dos). Con dryRun solo cuenta.
 */
export async function backfillGear(ctx: Ctx, id: string, opts: { from: string; to?: string; dryRun?: boolean }) {
  const g = await own(ctx, id);
  const sports = (g.defaultSport ? [g.defaultSport] : GEAR_SPORTS[g.kind]) as Sport[];
  const conds = [eq(activities.userId, ctx.userId), inArray(activities.sport, sports), gte(activities.date, opts.from)];
  if (g.kind === "tyres") conds.push(eq(activities.virtual, false)); // el rodillo no gasta neumáticos
  if (opts.to) conds.push(lte(activities.date, opts.to));
  const rows = await ctx.db
    .select({
      id: activities.id,
      distanceM: activities.distanceM,
      // Material de su tipo que ya lleva y si ya lleva esta pieza.
      same: sql<number>`(select count(*)::int from ${activityGear} ag join ${gear} g2 on g2.id = ag.gear_id where ag.activity_id = "activities"."id" and g2.kind = ${g.kind})`,
      mine: sql<boolean>`exists(select 1 from ${activityGear} ag where ag.activity_id = "activities"."id" and ag.gear_id = ${g.id})`,
    })
    .from(activities)
    .where(and(...conds));
  const limit = g.kind === "shoes" ? 1 : 2;
  const todo = rows.filter((r) => !r.mine && r.same < limit);
  const km = Math.round(todo.reduce((s, r) => s + (r.distanceM ?? 0), 0) / 100) / 10;
  if (!opts.dryRun && todo.length) {
    await ctx.db.insert(activityGear).values(todo.map((r) => ({ activityId: r.id, gearId: g.id }))).onConflictDoNothing();
  }
  return { activities: todo.length, km, sports, gear: await getGear(ctx, id) };
}

/** Quita los neumáticos de una actividad (al marcarla como ciclismo virtual). */
export async function removeTyres(ctx: Ctx, activityId: string): Promise<void> {
  const tyres = ctx.db.select({ id: gear.id }).from(gear).where(and(eq(gear.userId, ctx.userId), eq(gear.kind, "tyres")));
  await ctx.db.delete(activityGear).where(and(eq(activityGear.activityId, activityId), inArray(activityGear.gearId, tyres)));
}

/** Pone el material predeterminado de su deporte a una actividad nueva (si no tiene ya). */
export async function assignDefaultGear(ctx: Ctx, a: { id: string; sport: Sport; virtual: boolean }): Promise<void> {
  if (!gearKindFor(a.sport) || isVirtualRide(a)) return;
  const defaults = await ctx.db
    .select({ id: gear.id })
    .from(gear)
    .where(and(eq(gear.userId, ctx.userId), eq(gear.defaultSport, a.sport as "run"), isNull(gear.retiredAt)));
  if (!defaults.length) return;
  const [has] = await ctx.db.select({ id: activityGear.gearId }).from(activityGear).where(eq(activityGear.activityId, a.id)).limit(1);
  if (has) return;
  await ctx.db.insert(activityGear).values(defaults.slice(0, 2).map((d) => ({ activityId: a.id, gearId: d.id }))).onConflictDoNothing();
}

/**
 * Piezas que acaban de llegar a los km del aviso (una vez: se marca notifiedAt). Para el
 * aviso push tras importar o cambiar el material de una actividad.
 */
export async function gearAlerts(ctx: Ctx): Promise<{ title: string; body: string; gearId: string }[]> {
  const rows = await ctx.db
    .select()
    .from(gear)
    .where(and(eq(gear.userId, ctx.userId), isNull(gear.retiredAt), isNull(gear.notifiedAt), sql`${gear.notifyKm} is not null`));
  const out = [];
  for (const g of await withTotals(ctx, rows)) {
    if (!g.alert) continue;
    await ctx.db.update(gear).set({ notifiedAt: new Date() }).where(eq(gear.id, g.id));
    const what = g.kind === "shoes" ? "Tus zapatillas" : "Tus neumáticos";
    out.push({
      gearId: g.id,
      title: `${what}: ${Math.round(g.totalKm)} km`,
      body: `${g.label} han llegado a ${Math.round(g.notifyKm!)} km${g.maxKm ? ` (máximo ${Math.round(g.maxKm)} km)` : ""}. Revisa si toca ${g.kind === "shoes" ? "cambiarlas" : "cambiarlos"}.`,
    });
  }
  return out;
}
