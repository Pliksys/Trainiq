import {
  StrengthResult,
  bridgeHr,
  exerciseBests,
  exerciseHistory,
  mergeBests,
  performedStrength,
  muscleDistribution,
  repRangeDistribution,
  strengthDone,
  strengthRecords,
  withSetHr,
  type ExerciseBests,
  type ExerciseHistory,
  type StrengthAnalysis,
} from "@trainiq/core";
import { and, eq, isNotNull, lt } from "drizzle-orm";
import { z } from "zod";
import { workouts } from "../db/schema.js";
import { badRequest } from "../errors.js";
import { createManualActivity } from "./activities.js";
import type { Ctx } from "./context.js";
import { getExercises } from "./exercises.js";
import { getWorkout, updateWorkout } from "./workouts.js";

export const CompleteInput = z.object({
  result: StrengthResult,
  rpe: z.number().min(1).max(10).nullish(),
  feel: z.number().int().min(1).max(5).nullish(),
  athleteNotes: z.string().max(10_000).nullish(),
  /** Pulso del pulsómetro de la app: una muestra por segundo de entreno (sin pausas), null sin señal. */
  hr: z.array(z.number().int().min(0).max(255).nullable()).max(6 * 3600).nullish(),
});
export type CompleteInput = z.infer<typeof CompleteInput>;

/**
 * Fin del modo «Iniciar entrenamiento»: guarda lo hecho y, si el entreno no tenía
 * actividad, crea una manual con la duración real y la vincula (queda «hecho»). Con
 * pulsómetro, la actividad lleva el pulso (gráfica, zonas y TSS por FC) y cada serie su FC
 * máxima; si ya tenía actividad (p. ej. la del reloj), manda el pulso de esa.
 */
export async function completeWorkout(ctx: Ctx, id: string, input: CompleteInput) {
  const w = await getWorkout(ctx, id);
  if (!w.strength?.blocks?.length) throw badRequest("Solo los entrenos de fuerza o movilidad se hacen en modo guiado");
  let activityId = w.activityId;
  const durationS = Math.max(1, Math.round(input.result.durationS));
  const hr = input.hr?.length ? bridgeHr(input.hr).slice(0, durationS) : [];
  const hasHr = hr.some((v) => v != null);
  if (!activityId) {
    const r = await createManualActivity(ctx, {
      sport: w.sport,
      startTime: input.result.startedAt,
      title: w.title,
      durationS,
      rpe: input.rpe ?? undefined,
      notes: input.athleteNotes ?? undefined,
    }, hasHr ? hr : undefined);
    activityId = r.activity.id;
    // La vinculación automática pudo llevársela a otro entreno del mismo día y deporte.
    if (r.matchedWorkoutId && r.matchedWorkoutId !== id) await updateWorkout(ctx, r.matchedWorkoutId, { activityId: null });
  }
  return updateWorkout(ctx, id, {
    strengthResult: hasHr ? withSetHr(input.result, hr) : input.result,
    activityId,
    ...(input.rpe !== undefined ? { rpe: input.rpe } : {}),
    ...(input.feel !== undefined ? { feel: input.feel } : {}),
    ...(input.athleteNotes !== undefined ? { athleteNotes: input.athleteNotes } : {}),
  });
}

/**
 * Análisis de una sesión de fuerza: lo hecho (o lo planificado si no hay datos), reparto por
 * músculo y por rangos de repeticiones, y récords frente a las sesiones anteriores.
 */
export async function strengthAnalysis(ctx: Ctx, id: string): Promise<StrengthAnalysis> {
  const w = await getWorkout(ctx, id);
  if (!w.strength?.blocks?.length) throw badRequest("El entreno no es de fuerza");
  const done = strengthDone(w.strength, w.strengthResult);
  const ids = [...new Set(done.exercises.map((e) => e.exerciseId))];
  const catalog = new Map((await getExercises(ctx, ids)).map((e) => [e.id, e]));
  // Lo mejor de cada ejercicio en las sesiones hechas antes de esta.
  const prev = ids.length
    ? await ctx.db
        .select({ id: workouts.id, strength: workouts.strength, strengthResult: workouts.strengthResult })
        .from(workouts)
        .where(and(eq(workouts.userId, ctx.userId), lt(workouts.date, w.date), isNotNull(workouts.activityId), isNotNull(workouts.strength)))
    : [];
  const bests = new Map<string, ExerciseBests>();
  for (const p of prev) {
    if (!p.strength?.blocks?.length) continue;
    if (!performedStrength(p.strength, p.strengthResult).blocks.some((b) => b.exercises.some((e) => ids.includes(e.exerciseId)))) continue;
    for (const ex of strengthDone(p.strength, p.strengthResult).exercises) {
      if (ids.includes(ex.exerciseId)) bests.set(ex.exerciseId, mergeBests(bests.get(ex.exerciseId), exerciseBests(ex)));
    }
  }
  return {
    ...done,
    exercises: done.exercises.map((e) => ({ ...e, records: strengthRecords(exerciseBests(e), bests.get(e.exerciseId)) })),
    muscles: muscleDistribution(done.exercises, catalog),
    repRanges: repRangeDistribution(done.exercises),
    durationS: w.strengthResult?.durationS ?? null,
    rpe: w.rpe ?? null,
    feel: w.feel ?? null,
  };
}

/** Historial de un ejercicio: cada sesión hecha con sus series, y sus récords. */
export async function exerciseHistoryOf(ctx: Ctx, exerciseId: string): Promise<ExerciseHistory> {
  const rows = await ctx.db
    .select({ id: workouts.id, date: workouts.date, title: workouts.title, strength: workouts.strength, strengthResult: workouts.strengthResult })
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), isNotNull(workouts.activityId), isNotNull(workouts.strength)));
  return exerciseHistory(exerciseId, rows);
}
