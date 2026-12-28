import { and, asc, desc, eq, gte } from "drizzle-orm";
import { addDays, ageOn, average7, bodyComposition, today as todayIn, type BodyComposition, type WeighInInput, type WeighInPatch } from "@trainiq/core";
import { users, weighIns } from "../db/schema.js";
import { HttpError, notFound } from "../errors.js";
import { localDate } from "./activities.js";
import type { Ctx } from "./context.js";
import { getUser, type User } from "./profile.js";

/**
 * Peso y composición: los pesajes de la báscula (los manda la app) o puestos a mano. El
 * último es el peso del perfil. La composición se calcula al leer: si cambia la altura,
 * cambia todo el histórico.
 */

type Row = typeof weighIns.$inferSelect;
type Entry = Pick<Row, "id" | "weightKg" | "impedance" | "source"> & BodyComposition & { measuredAt: string; date: string };
export type WeighIn = Entry & { avg7: { weightKg: number; fatPct: number | null; muscleKg: number | null } };

const r2 = (v: number) => Math.round(v * 100) / 100;

function toEntry(r: Row, u: User): Entry {
  const date = localDate(r.measuredAt, u.timeZone);
  const weightKg = r2(r.weightKg);
  return {
    id: r.id,
    measuredAt: r.measuredAt.toISOString(),
    date,
    weightKg,
    impedance: r.impedance,
    source: r.source,
    ...bodyComposition({ weightKg, impedance: r.impedance, heightCm: u.heightCm, age: ageOn(u.birthDate, date), gender: u.gender }),
  };
}

/** Pesajes desde `from` (todos si falta), del más antiguo al más reciente, con sus medias de 7 días. */
async function entriesFrom(ctx: Ctx, u: User, from?: string): Promise<WeighIn[]> {
  // La media del primer día necesita los seis anteriores (y un día de margen por la zona horaria).
  const since = from ? new Date(`${addDays(from, -7)}T00:00:00Z`) : null;
  const rows = await ctx.db
    .select()
    .from(weighIns)
    .where(and(eq(weighIns.userId, ctx.userId), since ? gte(weighIns.measuredAt, since) : undefined))
    .orderBy(asc(weighIns.measuredAt));
  const all = rows.map((r) => toEntry(r, u));
  return all.flatMap((e, i) => {
    if (from && e.date < from) return [];
    // Solo hasta este pesaje, y sin recorrer todo el histórico en cada uno.
    let first = i;
    while (first > 0 && all[first - 1]!.date >= addDays(e.date, -6)) first--;
    const near = all.slice(first, i + 1);
    const avg = (k: "weightKg" | "fatPct" | "muscleKg") => average7(near.map((x) => ({ date: x.date, value: x[k] })), e.date);
    return [{ ...e, avg7: { weightKg: avg("weightKg")!, fatPct: avg("fatPct"), muscleKg: avg("muscleKg") } }];
  });
}

async function latestRow(ctx: Ctx): Promise<Row | undefined> {
  const [r] = await ctx.db.select().from(weighIns).where(eq(weighIns.userId, ctx.userId)).orderBy(desc(weighIns.measuredAt)).limit(1);
  return r;
}

const one = async (ctx: Ctx, u: User, r: Row) => (await entriesFrom(ctx, u, localDate(r.measuredAt, u.timeZone))).find((e) => e.id === r.id)!;

export async function weightReport(ctx: Ctx, from?: string) {
  const u = await getUser(ctx);
  const entries = await entriesFrom(ctx, u, from);
  const last = entries.length ? undefined : await latestRow(ctx);
  return {
    today: todayIn(u.timeZone),
    entries,
    latest: entries.at(-1) ?? (last ? await one(ctx, u, last) : null),
    ftp: u.ftp,
    heightCm: u.heightCm,
    missing: [
      ...(u.heightCm == null ? ["heightCm" as const] : []),
      ...(u.birthDate == null ? ["birthDate" as const] : []),
      ...(u.gender !== "male" && u.gender !== "female" ? ["gender" as const] : []),
    ],
  };
}

/** Resumen para Inicio: último peso, cambio en 30 días y tendencia de 90. Null si nunca se ha pesado. */
export async function weightHome(ctx: Ctx, today: string) {
  const r = await weightReport(ctx, addDays(today, -89));
  if (!r.latest) return null;
  // La media de hace un mes: el último pesaje de entre hace 30 y 44 días.
  const before = r.entries.filter((e) => e.date <= addDays(today, -30) && e.date >= addDays(today, -44)).at(-1);
  return {
    latest: r.latest,
    change30: before ? r2(r.latest.avg7.weightKg - before.avg7.weightKg) : null,
    trend: r.entries.map((e) => ({ date: e.date, weightKg: e.weightKg, avg: e.avg7.weightKg })),
  };
}

/** El peso del perfil es el del último pesaje; sin ninguno, vuelve a `fallback`. */
async function syncProfile(ctx: Ctx, fallback?: number | null) {
  const last = await latestRow(ctx);
  const weightKg = last ? r2(last.weightKg) : fallback;
  if (weightKg === undefined) return;
  await ctx.db.update(users).set({ weightKg, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
}

const notFuture = (d: Date) => {
  if (d.getTime() > Date.now() + 10 * 60_000) throw new HttpError(400, "La fecha del pesaje no puede ser futura");
  return d;
};

export async function addWeighIn(ctx: Ctx, input: WeighInInput): Promise<WeighIn> {
  const u = await getUser(ctx);
  const measuredAt = notFuture(input.measuredAt ? new Date(input.measuredAt) : new Date());
  // Reenviar el mismo pesaje (la app sin conexión) no lo duplica.
  await ctx.db
    .insert(weighIns)
    .values({ userId: ctx.userId, measuredAt, weightKg: input.weightKg, impedance: input.impedance ?? null, source: input.source ?? "manual", previousKg: u.weightKg })
    .onConflictDoNothing();
  await syncProfile(ctx);
  const [row] = await ctx.db.select().from(weighIns).where(and(eq(weighIns.userId, ctx.userId), eq(weighIns.measuredAt, measuredAt)));
  return one(ctx, u, row!);
}

export async function updateWeighIn(ctx: Ctx, id: string, patch: WeighInPatch): Promise<WeighIn> {
  const measuredAt = patch.measuredAt ? notFuture(new Date(patch.measuredAt)) : undefined;
  if (measuredAt) {
    const [other] = await ctx.db.select({ id: weighIns.id }).from(weighIns).where(and(eq(weighIns.userId, ctx.userId), eq(weighIns.measuredAt, measuredAt)));
    if (other && other.id !== id) throw new HttpError(409, "Ya hay un pesaje a esa hora");
  }
  const set = { ...(patch.weightKg != null ? { weightKg: patch.weightKg } : {}), ...(measuredAt ? { measuredAt } : {}) };
  if (!Object.keys(set).length) throw new HttpError(400, "Nada que cambiar");
  const [r] = await ctx.db.update(weighIns).set(set).where(and(eq(weighIns.id, id), eq(weighIns.userId, ctx.userId))).returning();
  if (!r) throw notFound("Pesaje");
  await syncProfile(ctx);
  return one(ctx, await getUser(ctx), r);
}

export async function deleteWeighIn(ctx: Ctx, id: string): Promise<void> {
  const [r] = await ctx.db.delete(weighIns).where(and(eq(weighIns.id, id), eq(weighIns.userId, ctx.userId))).returning();
  if (!r) throw notFound("Pesaje");
  await syncProfile(ctx, r.previousKg);
}
