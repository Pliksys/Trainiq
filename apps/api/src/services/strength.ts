import { StrengthResult } from "@trainiq/core";
import { z } from "zod";
import { badRequest } from "../errors.js";
import { createManualActivity } from "./activities.js";
import type { Ctx } from "./context.js";
import { getWorkout, updateWorkout } from "./workouts.js";

export const CompleteInput = z.object({
  result: StrengthResult,
  rpe: z.number().min(1).max(10).nullish(),
  feel: z.number().int().min(1).max(5).nullish(),
  athleteNotes: z.string().max(10_000).nullish(),
});
export type CompleteInput = z.infer<typeof CompleteInput>;

/**
 * Fin del modo «Iniciar entrenamiento»: guarda lo hecho y, si el entreno no tenía
 * actividad, crea una manual con la duración real y la vincula (queda «hecho»).
 */
export async function completeWorkout(ctx: Ctx, id: string, input: CompleteInput) {
  const w = await getWorkout(ctx, id);
  if (!w.strength?.blocks?.length) throw badRequest("Solo los entrenos de fuerza o movilidad se hacen en modo guiado");
  let activityId = w.activityId;
  if (!activityId) {
    const r = await createManualActivity(ctx, {
      sport: w.sport,
      startTime: input.result.startedAt,
      title: w.title,
      durationS: Math.max(1, Math.round(input.result.durationS)),
      rpe: input.rpe ?? undefined,
      notes: input.athleteNotes ?? undefined,
    });
    activityId = r.activity.id;
    // La vinculación automática pudo llevársela a otro entreno del mismo día y deporte.
    if (r.matchedWorkoutId && r.matchedWorkoutId !== id) await updateWorkout(ctx, r.matchedWorkoutId, { activityId: null });
  }
  return updateWorkout(ctx, id, {
    strengthResult: input.result,
    activityId,
    ...(input.rpe !== undefined ? { rpe: input.rpe } : {}),
    ...(input.feel !== undefined ? { feel: input.feel } : {}),
    ...(input.athleteNotes !== undefined ? { athleteNotes: input.athleteNotes } : {}),
  });
}
