import { and, asc, eq, gte, lte } from "drizzle-orm";
import {
  estimateStructure,
  isEndurance,
  summarizeStrength,
  type AthleteThresholds,
  type WorkoutInput,
  type WorkoutPatch,
} from "@trainiq/core";
import { activities, workouts } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { getUser, thresholdsOf } from "./profile.js";

export type Workout = typeof workouts.$inferSelect;

/**
 * Rellena duración/distancia/TSS planificados a partir de la estructura o del entreno
 * de fuerza cuando el usuario no los ha fijado a mano.
 */
export function planFields(
  input: Pick<WorkoutInput, "sport" | "structure" | "strength" | "plannedDurationS" | "plannedDistanceM" | "plannedTss">,
  t: AthleteThresholds,
) {
  let durationS = input.plannedDurationS ?? null;
  let distanceM = input.plannedDistanceM ?? null;
  let tss = input.plannedTss ?? null;
  let intensity: number | null = null;

  if (input.structure && input.structure.items.length > 0 && isEndurance(input.sport)) {
    const e = estimateStructure(input.structure, input.sport, t);
    durationS ??= e.durationS;
    distanceM ??= e.distanceM || null;
    tss ??= e.tss;
    intensity = e.intensityFactor;
  } else if (input.strength && input.strength.blocks.length > 0) {
    const s = summarizeStrength(input.strength);
    durationS ??= s.durationS;
    // Fuerza: ~40 TSS/h a intensidad moderada (sesión RPE 6-7).
    tss ??= Math.round((s.durationS / 3600) * 40 * 10) / 10;
  } else if (durationS && tss == null) {
    tss = Math.round((durationS / 3600) * 50 * 10) / 10;
  }
  return { plannedDurationS: durationS, plannedDistanceM: distanceM, plannedTss: tss, plannedIf: intensity };
}

function validateKind(input: Partial<WorkoutInput>) {
  if (input.sport === "strength" && input.structure?.items.length) {
    throw badRequest("Un entreno de fuerza usa `strength`, no `structure`");
  }
}

export async function listWorkouts(ctx: Ctx, from: string, to: string): Promise<Workout[]> {
  return ctx.db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), gte(workouts.date, from), lte(workouts.date, to)))
    .orderBy(asc(workouts.date), asc(workouts.position));
}

export async function getWorkout(ctx: Ctx, id: string): Promise<Workout> {
  const [w] = await ctx.db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.userId, ctx.userId)));
  if (!w) throw notFound("Entreno");
  return w;
}

export async function createWorkout(ctx: Ctx, input: WorkoutInput): Promise<Workout> {
  validateKind(input);
  const t = thresholdsOf(await getUser(ctx));
  const [w] = await ctx.db
    .insert(workouts)
    .values({
      userId: ctx.userId,
      date: input.date,
      position: input.position ?? 0,
      sport: input.sport,
      title: input.title,
      description: input.description,
      coachNotes: input.coachNotes,
      structure: input.structure ?? null,
      strength: input.strength ?? null,
      videoUrl: input.videoUrl ?? null,
      ...planFields(input, t),
    })
    .returning();
  return w!;
}

export async function updateWorkout(ctx: Ctx, id: string, patch: WorkoutPatch): Promise<Workout> {
  const current = await getWorkout(ctx, id);
  validateKind({ ...current, ...patch } as Partial<WorkoutInput>);

  if (patch.activityId) {
    const [a] = await ctx.db
      .select({ id: activities.id })
      .from(activities)
      .where(and(eq(activities.id, patch.activityId), eq(activities.userId, ctx.userId)));
    if (!a) throw notFound("Actividad");
  }

  const merged = {
    sport: patch.sport ?? current.sport,
    structure: patch.structure !== undefined ? patch.structure : current.structure,
    strength: patch.strength !== undefined ? patch.strength : current.strength,
    // Si cambia la estructura y no se fijan valores a mano, se recalculan.
    plannedDurationS: patch.plannedDurationS,
    plannedDistanceM: patch.plannedDistanceM,
    plannedTss: patch.plannedTss,
  };
  const planChanged =
    patch.structure !== undefined ||
    patch.strength !== undefined ||
    patch.sport !== undefined ||
    patch.plannedDurationS !== undefined ||
    patch.plannedDistanceM !== undefined ||
    patch.plannedTss !== undefined;

  const t = thresholdsOf(await getUser(ctx));
  const { structure, strength, ...rest } = patch;
  const [w] = await ctx.db
    .update(workouts)
    .set({
      ...rest,
      ...(structure !== undefined ? { structure: structure ?? null } : {}),
      ...(strength !== undefined ? { strength: strength ?? null } : {}),
      ...(planChanged ? planFields(merged, t) : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(workouts.id, id), eq(workouts.userId, ctx.userId)))
    .returning();
  return w!;
}

export async function deleteWorkout(ctx: Ctx, id: string): Promise<void> {
  const r = await ctx.db
    .delete(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.userId, ctx.userId)))
    .returning({ id: workouts.id });
  if (r.length === 0) throw notFound("Entreno");
}

/** Copia un entreno a otra fecha (sin la actividad ni el feedback). */
export async function copyWorkout(ctx: Ctx, id: string, date: string): Promise<Workout> {
  const w = await getWorkout(ctx, id);
  return createWorkout(ctx, {
    date,
    sport: w.sport,
    title: w.title,
    description: w.description ?? undefined,
    coachNotes: w.coachNotes ?? undefined,
    structure: w.structure,
    strength: w.strength,
    videoUrl: w.videoUrl,
    plannedDurationS: w.plannedDurationS,
    plannedDistanceM: w.plannedDistanceM,
    plannedTss: w.plannedTss,
  });
}
