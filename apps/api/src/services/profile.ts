import { eq } from "drizzle-orm";
import type { AthleteThresholds, ProfilePatch } from "@trainiq/core";
import { users } from "../db/schema.js";
import { notFound } from "../errors.js";
import type { Ctx } from "./context.js";

export type User = typeof users.$inferSelect;

export function publicUser(u: User) {
  const { passwordHash: _, ...rest } = u;
  return rest;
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
  };
}

export async function updateProfile(ctx: Ctx, patch: ProfilePatch) {
  const [u] = await ctx.db
    .update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, ctx.userId))
    .returning();
  if (!u) throw notFound("Usuario");
  return publicUser(u);
}
