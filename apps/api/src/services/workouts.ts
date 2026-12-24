import { and, asc, eq, gte, inArray, lte, ne, or } from "drizzle-orm";
import {
  estimateStructure,
  isEndurance,
  summarizeStrength,
  type AthleteThresholds,
  type StrengthResult,
  type WorkoutInput,
  type WorkoutPatch,
} from "@trainiq/core";
import { activities, workouts } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import { createManualActivity } from "./activities.js";
import type { Ctx } from "./context.js";
import { FIT_VERSION } from "./fit.js";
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

// ── Actividades vinculadas (un entreno puede hacerse en varias partes) ───────────────
// La principal va en workouts.activity_id; las demás partes, en activities.workout_id.

/** Ids de las actividades de un entreno: la principal y las partes extra por hora de inicio. */
export async function workoutActivityIds(ctx: Ctx, w: Pick<Workout, "id" | "activityId">): Promise<string[]> {
  // La principal y las partes extra, todas por hora de inicio (parte 1 = la primera).
  const rows = await ctx.db
    .select({ id: activities.id })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), or(eq(activities.workoutId, w.id), ...(w.activityId ? [eq(activities.id, w.activityId)] : []))))
    .orderBy(asc(activities.startTime));
  return rows.map((r) => r.id);
}

/** Partes extra de varios entrenos (para el calendario): workoutId → ids por hora de inicio. */
export async function extraActivityIds(ctx: Ctx, workoutIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!workoutIds.length) return out;
  const rows = await ctx.db
    .select({ id: activities.id, workoutId: activities.workoutId })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), inArray(activities.workoutId, workoutIds)))
    .orderBy(asc(activities.startTime));
  for (const r of rows) out.set(r.workoutId!, [...(out.get(r.workoutId!) ?? []), r.id]);
  return out;
}

export async function withActivityIds(ctx: Ctx, w: Workout): Promise<Workout & { activityIds: string[] }> {
  return { ...w, activityIds: await workoutActivityIds(ctx, w) };
}

async function ownActivity(ctx: Ctx, activityId: string) {
  const [a] = await ctx.db
    .select({ id: activities.id, workoutId: activities.workoutId })
    .from(activities)
    .where(and(eq(activities.id, activityId), eq(activities.userId, ctx.userId)));
  if (!a) throw notFound("Actividad");
  return a;
}

/** Quita una actividad de un entreno; si era la principal, la siguiente parte pasa a serlo. */
async function unlinkActivity(ctx: Ctx, w: Pick<Workout, "id" | "activityId">, activityId: string): Promise<void> {
  if (w.activityId === activityId) {
    const [next] = (await workoutActivityIds(ctx, w)).filter((x) => x !== activityId);
    await ctx.db.update(workouts).set({ activityId: next ?? null, updatedAt: new Date() }).where(eq(workouts.id, w.id));
    if (next) await ctx.db.update(activities).set({ workoutId: null }).where(eq(activities.id, next));
    return;
  }
  await ctx.db.update(activities).set({ workoutId: null }).where(and(eq(activities.id, activityId), eq(activities.workoutId, w.id)));
}

/** ¿Coinciden en algún momento la sesión hecha en la app y la actividad? */
export function overlaps(r: Pick<StrengthResult, "startedAt" | "finishedAt">, a: { startTime: Date; durationS: number }): boolean {
  const begin = a.startTime.getTime();
  return Date.parse(r.startedAt) < begin + a.durationS * 1000 && Date.parse(r.finishedAt) > begin;
}

/** ¿Son las series que apuntó esa actividad del reloj (`fillStrengthFromWatch`) y no la app? */
export function filledFrom(r: Pick<StrengthResult, "startedAt">, a: { startTime: Date }): boolean {
  return Date.parse(r.startedAt) === a.startTime.getTime();
}

/**
 * A un entreno se le ha quitado una actividad que era de otro. Si se hizo en el modo entreno de
 * la app, se crea la suya con lo que se guardó, para que siga hecho; si sus series las había
 * apuntado esa actividad, se quitan, que son del otro.
 */
async function restoreSession(ctx: Ctx, workoutId: string, moved: { startTime: Date; durationS: number }): Promise<void> {
  const w = await getWorkout(ctx, workoutId);
  if (w.activityId || !w.strengthResult) return;
  if (filledFrom(w.strengthResult, moved)) {
    await ctx.db.update(workouts).set({ strengthResult: null, updatedAt: new Date() }).where(eq(workouts.id, w.id));
    return;
  }
  if (overlaps(w.strengthResult, moved)) return;
  const { activity } = await createManualActivity(
    ctx,
    {
      sport: w.sport,
      startTime: w.strengthResult.startedAt,
      title: w.title,
      durationS: Math.max(1, Math.round(w.strengthResult.durationS)),
      rpe: w.rpe ?? undefined,
      notes: w.athleteNotes ?? undefined,
    },
    { autoLink: false },
  );
  await ctx.db.update(workouts).set({ activityId: activity.id, updatedAt: new Date() }).where(eq(workouts.id, w.id));
}

/** Suelta la actividad de cualquier otro entreno al que estuviera vinculada. */
async function detachElsewhere(ctx: Ctx, activityId: string, exceptWorkoutId: string): Promise<void> {
  const others = await ctx.db
    .select({ id: workouts.id, activityId: workouts.activityId })
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), eq(workouts.activityId, activityId), ne(workouts.id, exceptWorkoutId)));
  const [moved] = others.length
    ? await ctx.db.select({ startTime: activities.startTime, durationS: activities.durationS }).from(activities).where(eq(activities.id, activityId))
    : [];
  for (const o of others) {
    await unlinkActivity(ctx, o, activityId);
    if (moved) await restoreSession(ctx, o.id, moved);
  }
  await ctx.db.update(activities).set({ workoutId: null }).where(eq(activities.id, activityId));
}

/**
 * Al vincular a mano la del reloj a un entreno de fuerza sin nada apuntado, la próxima
 * sincronización con Garmin la relee y apunta sus series (`fillStrengthFromWatch`).
 */
async function rereadSets(ctx: Ctx, w: Pick<Workout, "strength" | "strengthResult">, activityId: string): Promise<void> {
  if (!w.strength?.blocks.length || w.strengthResult) return;
  await ctx.db
    .update(activities)
    .set({ fitVersion: FIT_VERSION - 1 })
    .where(and(eq(activities.id, activityId), eq(activities.userId, ctx.userId), eq(activities.source, "garmin"), inArray(activities.sport, ["strength", "mobility"])));
}

/** Vincula una actividad más: principal si no hay ninguna, si no, parte extra. */
async function linkActivity(ctx: Ctx, w: Pick<Workout, "id" | "activityId">, activityId: string): Promise<void> {
  await ownActivity(ctx, activityId);
  if (w.activityId === activityId) return;
  await detachElsewhere(ctx, activityId, w.id);
  if (!w.activityId) {
    await ctx.db.update(workouts).set({ activityId, updatedAt: new Date() }).where(eq(workouts.id, w.id));
  } else {
    await ctx.db.update(activities).set({ workoutId: w.id }).where(eq(activities.id, activityId));
  }
}

export async function updateWorkout(ctx: Ctx, id: string, patch: WorkoutPatch): Promise<Workout> {
  const { addActivityId, removeActivityId, ...rest0 } = patch;
  let current = await getWorkout(ctx, id);
  validateKind({ ...current, ...rest0 } as Partial<WorkoutInput>);

  if (patch.activityId !== undefined) {
    // Fijar la principal (o null: desvincular todas las partes).
    await ctx.db.update(activities).set({ workoutId: null }).where(and(eq(activities.userId, ctx.userId), eq(activities.workoutId, id)));
    if (patch.activityId) {
      await ownActivity(ctx, patch.activityId);
      await detachElsewhere(ctx, patch.activityId, id);
      if (patch.activityId !== current.activityId && !patch.strengthResult) await rereadSets(ctx, current, patch.activityId);
    }
  }
  if (addActivityId || removeActivityId) {
    if (removeActivityId) await unlinkActivity(ctx, current, removeActivityId);
    current = await getWorkout(ctx, id);
    if (addActivityId) await linkActivity(ctx, current, addActivityId);
    current = await getWorkout(ctx, id);
  }
  patch = rest0;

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
