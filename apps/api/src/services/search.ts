import { and, desc, eq, ilike, or } from "drizzle-orm";
import { activities, workouts } from "../db/schema.js";
import type { Ctx } from "./context.js";

/** Escapa los comodines de LIKE para buscar el texto tal cual. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Buscador del calendario: entrenos (título, descripción, notas del entrenador) y
 * actividades (título, notas), de la más reciente a la más antigua.
 */
export async function search(ctx: Ctx, q: string, limit = 40) {
  const pattern = like(q.trim());
  const ws = await ctx.db
    .select({ id: workouts.id, date: workouts.date, sport: workouts.sport, title: workouts.title, description: workouts.description, activityId: workouts.activityId })
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), or(ilike(workouts.title, pattern), ilike(workouts.description, pattern), ilike(workouts.coachNotes, pattern))))
    .orderBy(desc(workouts.date))
    .limit(limit);
  const acts = await ctx.db
    .select({ id: activities.id, date: activities.date, sport: activities.sport, title: activities.title, durationS: activities.durationS, distanceM: activities.distanceM })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), or(ilike(activities.title, pattern), ilike(activities.notes, pattern))))
    .orderBy(desc(activities.date))
    .limit(limit);
  return { workouts: ws, activities: acts };
}
