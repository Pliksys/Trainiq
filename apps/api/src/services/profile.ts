import { eq } from "drizzle-orm";
import {
  ZONE_KIND_LABELS,
  ageOn,
  today as todayIn,
  ZONE_KINDS,
  computeZones,
  resolveThresholds,
  zoneBandsFor,
  zoneModel,
  type AnyZoneSet,
  type AthleteThresholds,
  type ProfilePatch,
  type ZoneKind,
  type ZoneSport,
  type ZoneUnit,
} from "@trainiq/core";
import { userAvatars, users, weighIns } from "../db/schema.js";
import { notFound } from "../errors.js";
import type { Ctx } from "./context.js";

export type User = typeof users.$inferSelect;

export function publicUser(u: User) {
  // Nunca salen la contraseña, la clave de la IA (ni cifradas) ni lo que da el enlace del calendario.
  const { passwordHash: _, aiKeyEnc: __, calendarFeedNonce: ___, ...rest } = u;
  return rest;
}

/** Foto de perfil (data URL) o null. */
export async function getAvatar(ctx: Ctx): Promise<string | null> {
  const [a] = await ctx.db.select({ dataUrl: userAvatars.dataUrl }).from(userAvatars).where(eq(userAvatars.userId, ctx.userId));
  return a?.dataUrl ?? null;
}

export async function setAvatar(ctx: Ctx, dataUrl: string | null): Promise<string | null> {
  if (dataUrl == null) {
    await ctx.db.delete(userAvatars).where(eq(userAvatars.userId, ctx.userId));
    return null;
  }
  await ctx.db
    .insert(userAvatars)
    .values({ userId: ctx.userId, dataUrl })
    .onConflictDoUpdate({ target: userAvatars.userId, set: { dataUrl, updatedAt: new Date() } });
  return dataUrl;
}

/** Usuario para la web y la app: sin el hash, con la foto y la edad. */
export async function me(ctx: Ctx) {
  const u = await getUser(ctx);
  return { ...publicUser(u), avatar: await getAvatar(ctx), age: ageOn(u.birthDate, todayIn(u.timeZone)) };
}

export async function getUser(ctx: Ctx): Promise<User> {
  const [u] = await ctx.db.select().from(users).where(eq(users.id, ctx.userId));
  if (!u) throw notFound("Usuario");
  return u;
}

export function thresholdsOf(u: User): AthleteThresholds {
  return {
    ftp: u.ftp,
    lthr: u.lthr,
    maxHr: u.maxHr,
    restHr: u.restHr,
    thresholdPace: u.thresholdPace,
    css: u.css,
    weightKg: u.weightKg,
    zones: u.zones,
  };
}

export async function updateProfile(ctx: Ctx, patch: ProfilePatch) {
  // El peso puesto a mano (Métricas, MCP) queda también en la evolución.
  if (patch.weightKg != null) {
    const before = await getUser(ctx);
    if (before.weightKg == null || Math.abs(before.weightKg - patch.weightKg) >= 0.05) {
      await ctx.db.insert(weighIns).values({ userId: ctx.userId, measuredAt: new Date(), weightKg: patch.weightKg, source: "manual", previousKg: before.weightKg }).onConflictDoNothing();
    }
  }
  const [u] = await ctx.db
    .update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, ctx.userId))
    .returning();
  if (!u) throw notFound("Usuario");
  return publicUser(u);
}

/** Unidad de las zonas de cada tipo y deporte. */
export function zoneUnit(kind: ZoneKind, sport: ZoneSport): ZoneUnit {
  if (kind === "hr") return "bpm";
  if (kind === "power") return "W";
  return sport === "swim" ? "s/100m" : "s/km";
}

/**
 * Zonas efectivas del atleta: por defecto y por disciplina, con sus umbrales y los
 * límites absolutos (lpm, W, s/km o s/100 m). Lo usa el MCP para crear entrenos por zonas.
 */
export function zonesSummary(u: User) {
  const base = thresholdsOf(u);
  return ZONE_KINDS.map((kind) => {
    const sports: ZoneSport[] = ["default", ...((u.zones?.[kind] ?? []) as AnyZoneSet[]).map((s) => s.sport).filter((s) => s !== "default")];
    if (kind === "pace" && base.css && !sports.includes("swim")) sports.push("swim");
    return {
      kind,
      label: ZONE_KIND_LABELS[kind],
      sets: sports.map((sport) => {
        const t = sport === "default" ? { ...base, ftp: base.ftp ?? null } : resolveThresholds(base, u.zones, sport);
        const threshold = kind === "power" ? t.ftp : kind === "pace" ? (sport === "swim" ? (t.css ?? null) : (t.thresholdPace ?? null)) : null;
        const { basis, bands, method } = zoneBandsFor(kind, u.zones, sport);
        return {
          sport,
          method,
          model: method === "custom" ? "Personalizado" : zoneModel(method)?.label,
          unit: zoneUnit(kind, sport),
          thresholds: kind === "hr" ? { lthr: t.lthr ?? null, maxHr: t.maxHr ?? null, restHr: t.restHr ?? null } : { threshold },
          zones: computeZones(basis, bands, { threshold, lthr: t.lthr, maxHr: t.maxHr, restHr: t.restHr }),
        };
      }),
    };
  });
}
