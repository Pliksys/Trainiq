import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { Equipment, ExerciseCategory, MuscleGroup } from "@trainiq/core";
import type { Db } from "../db/client.js";
import { exercises } from "../db/schema.js";
import { SEED_EXERCISES } from "../data/exercises.js";
import { notFound } from "../errors.js";
import type { Ctx } from "./context.js";

export type ExerciseRow = typeof exercises.$inferSelect;

export const ExerciseInput = z.object({
  name: z.string().min(1).max(200),
  category: ExerciseCategory,
  primaryMuscles: z.array(MuscleGroup).min(1),
  secondaryMuscles: z.array(MuscleGroup).default([]),
  equipment: z.array(Equipment).min(1),
  unilateral: z.boolean().default(false),
  defaultMeasure: z.enum(["reps", "time", "distance"]).default("reps"),
  instructions: z.string().max(5000).nullish(),
  videoUrl: z.string().url().nullish(),
});
export type ExerciseInput = z.infer<typeof ExerciseInput>;

export const ExerciseQuery = z.object({
  q: z.string().optional(),
  category: ExerciseCategory.optional(),
  muscle: MuscleGroup.optional(),
  equipment: Equipment.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type ExerciseQuery = z.infer<typeof ExerciseQuery>;

/** Inserta o actualiza el catálogo global (idempotente). */
export async function seedExercises(db: Db): Promise<void> {
  for (const e of SEED_EXERCISES) {
    const row = {
      id: e.id,
      ownerId: null,
      name: e.name,
      category: e.category,
      primaryMuscles: e.primaryMuscles,
      secondaryMuscles: e.secondaryMuscles ?? [],
      equipment: e.equipment,
      unilateral: e.unilateral ?? false,
      defaultMeasure: e.defaultMeasure ?? "reps",
      instructions: e.instructions ?? null,
    };
    await db.insert(exercises).values(row).onConflictDoUpdate({ target: exercises.id, set: row });
  }
}

const visible = (ctx: Ctx) => or(isNull(exercises.ownerId), eq(exercises.ownerId, ctx.userId));

/** Quita tildes y pasa a minúsculas para buscar "biceps" y encontrar "bíceps". */
const unaccent = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export async function searchExercises(ctx: Ctx, query: ExerciseQuery): Promise<ExerciseRow[]> {
  const conds = [visible(ctx)];
  if (query.category) conds.push(eq(exercises.category, query.category));
  if (query.muscle) {
    conds.push(
      sql`(${exercises.primaryMuscles} ? ${query.muscle} or ${exercises.secondaryMuscles} ? ${query.muscle})`,
    );
  }
  if (query.equipment) conds.push(sql`${exercises.equipment} ? ${query.equipment}`);
  const rows = await ctx.db
    .select()
    .from(exercises)
    .where(and(...conds))
    .orderBy(asc(exercises.name));
  // Búsqueda de texto sin depender de la extensión unaccent de PostgreSQL.
  const terms = query.q ? unaccent(query.q).split(/\s+/).filter(Boolean) : [];
  const filtered = terms.length
    ? rows.filter((r) => {
        const hay = unaccent(`${r.name} ${r.id} ${r.category} ${r.primaryMuscles.join(" ")}`);
        return terms.every((t) => hay.includes(t));
      })
    : rows;
  return filtered.slice(0, query.limit);
}

export async function getExercises(ctx: Ctx, ids: string[]): Promise<ExerciseRow[]> {
  if (ids.length === 0) return [];
  const rows = await ctx.db.select().from(exercises).where(visible(ctx));
  const wanted = new Set(ids);
  return rows.filter((r) => wanted.has(r.id));
}

export async function createExercise(ctx: Ctx, input: ExerciseInput): Promise<ExerciseRow> {
  const [row] = await ctx.db
    .insert(exercises)
    .values({ ...input, id: `u-${randomUUID()}`, ownerId: ctx.userId })
    .returning();
  return row!;
}

export async function deleteExercise(ctx: Ctx, id: string): Promise<void> {
  const r = await ctx.db
    .delete(exercises)
    .where(and(eq(exercises.id, id), eq(exercises.ownerId, ctx.userId)))
    .returning({ id: exercises.id });
  if (r.length === 0) throw notFound("Ejercicio propio");
}
