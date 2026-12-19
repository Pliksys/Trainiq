import { and, asc, eq, sql } from "drizzle-orm";
import type { TemplateFromWorkout, TemplateInput, TemplatePatch } from "@trainiq/core";
import { workoutTemplates } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { getUser, thresholdsOf } from "./profile.js";
import { createWorkout, getWorkout, planFields, type Workout } from "./workouts.js";

/**
 * Biblioteca de entrenos: plantillas sin fecha que se ponen en el calendario. Se guardan los
 * pasos (relativos al umbral) o los bloques de fuerza; duración, distancia y TSS se calculan
 * con los umbrales de ahora al listarlas y al ponerlas en un día.
 */

type Row = typeof workoutTemplates.$inferSelect;
export type WorkoutTemplate = Omit<Row, "userId"> & { estimate: { durationS: number | null; distanceM: number | null; tss: number | null } };

/** Valores fijados a mano: solo si la plantilla no tiene pasos ni fuerza (si no, se estiman). */
const manual = (t: Pick<Row, "structure" | "strength" | "plannedDurationS" | "plannedDistanceM" | "plannedTss">) =>
  t.structure?.items.length || t.strength?.blocks.length
    ? { plannedDurationS: null, plannedDistanceM: null, plannedTss: null }
    : { plannedDurationS: t.plannedDurationS, plannedDistanceM: t.plannedDistanceM, plannedTss: t.plannedTss };

function withEstimate(row: Row, thresholds: ReturnType<typeof thresholdsOf>): WorkoutTemplate {
  const { userId: _, ...t } = row;
  const p = planFields({ sport: t.sport, structure: t.structure, strength: t.strength, ...manual(t) }, thresholds);
  return { ...t, estimate: { durationS: p.plannedDurationS, distanceM: p.plannedDistanceM, tss: p.plannedTss } };
}

function validate(input: Partial<TemplateInput>) {
  if (input.sport === "strength" && input.structure?.items.length) throw badRequest("Un entreno de fuerza usa `strength`, no `structure`");
}

async function getRow(ctx: Ctx, id: string): Promise<Row> {
  const [t] = await ctx.db.select().from(workoutTemplates).where(and(eq(workoutTemplates.id, id), eq(workoutTemplates.userId, ctx.userId)));
  if (!t) throw notFound("Plantilla");
  return t;
}

export async function listTemplates(ctx: Ctx): Promise<WorkoutTemplate[]> {
  const t = thresholdsOf(await getUser(ctx));
  const rows = await ctx.db
    .select()
    .from(workoutTemplates)
    .where(eq(workoutTemplates.userId, ctx.userId))
    .orderBy(asc(workoutTemplates.folder), asc(workoutTemplates.title));
  return rows.map((r) => withEstimate(r, t));
}

export async function getTemplate(ctx: Ctx, id: string): Promise<WorkoutTemplate> {
  return withEstimate(await getRow(ctx, id), thresholdsOf(await getUser(ctx)));
}

export async function createTemplate(ctx: Ctx, input: TemplateInput): Promise<WorkoutTemplate> {
  validate(input);
  const [row] = await ctx.db
    .insert(workoutTemplates)
    .values({
      userId: ctx.userId,
      folder: input.folder ?? null,
      sport: input.sport,
      title: input.title,
      description: input.description ?? null,
      coachNotes: input.coachNotes ?? null,
      structure: input.structure ?? null,
      strength: input.strength ?? null,
      videoUrl: input.videoUrl ?? null,
      plannedDurationS: input.plannedDurationS ?? null,
      plannedDistanceM: input.plannedDistanceM ?? null,
      plannedTss: input.plannedTss ?? null,
    })
    .returning();
  return withEstimate(row!, thresholdsOf(await getUser(ctx)));
}

/** Guarda en la biblioteca un entreno del calendario (copia: si luego cambia el entreno, la plantilla no). */
export async function templateFromWorkout(ctx: Ctx, input: TemplateFromWorkout): Promise<WorkoutTemplate> {
  const w: Workout = await getWorkout(ctx, input.workoutId);
  return createTemplate(ctx, {
    folder: input.folder ?? null,
    sport: w.sport,
    title: input.title ?? w.title,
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

export async function updateTemplate(ctx: Ctx, id: string, patch: TemplatePatch): Promise<WorkoutTemplate> {
  const cur = await getRow(ctx, id);
  validate({ sport: patch.sport ?? cur.sport, structure: patch.structure === undefined ? cur.structure : patch.structure });
  const [row] = await ctx.db
    .update(workoutTemplates)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(workoutTemplates.id, id), eq(workoutTemplates.userId, ctx.userId)))
    .returning();
  return withEstimate(row!, thresholdsOf(await getUser(ctx)));
}

export async function deleteTemplate(ctx: Ctx, id: string): Promise<void> {
  await getRow(ctx, id);
  await ctx.db.delete(workoutTemplates).where(and(eq(workoutTemplates.id, id), eq(workoutTemplates.userId, ctx.userId)));
}

/** Pone la plantilla en un día: un entreno nuevo con duración y TSS calculados con los umbrales de ahora. */
export async function scheduleTemplate(ctx: Ctx, id: string, date: string): Promise<Workout> {
  const t = await getRow(ctx, id);
  const w = await createWorkout(ctx, {
    date,
    sport: t.sport,
    title: t.title,
    description: t.description ?? undefined,
    coachNotes: t.coachNotes ?? undefined,
    structure: t.structure,
    strength: t.strength,
    videoUrl: t.videoUrl,
    ...manual(t),
  });
  await ctx.db
    .update(workoutTemplates)
    .set({ uses: sql`${workoutTemplates.uses} + 1` })
    .where(eq(workoutTemplates.id, id));
  return w;
}
