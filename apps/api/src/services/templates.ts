import { and, asc, eq, sql } from "drizzle-orm";
import { TemplateFolderDelete, type Sport, type TemplateFromWorkout, type TemplateInput, type TemplatePatch } from "@trainiq/core";
import { templateFolders, workoutTemplates } from "../db/schema.js";
import { badRequest, conflict, notFound } from "../errors.js";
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

/** Filtros (para el MCP): texto en título o descripción, carpeta (null = sin carpeta) y deporte. */
export interface TemplateFilter {
  search?: string;
  folder?: string | null;
  sport?: Sport;
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export async function listTemplates(ctx: Ctx, filter: TemplateFilter = {}): Promise<WorkoutTemplate[]> {
  const t = thresholdsOf(await getUser(ctx));
  const rows = await ctx.db
    .select()
    .from(workoutTemplates)
    .where(eq(workoutTemplates.userId, ctx.userId))
    .orderBy(asc(workoutTemplates.folder), asc(workoutTemplates.title));
  const words = filter.search ? norm(filter.search).split(/\s+/).filter(Boolean) : [];
  return rows
    .filter((r) => (filter.folder === undefined || r.folder === filter.folder) && (!filter.sport || r.sport === filter.sport))
    .filter((r) => {
      if (!words.length) return true;
      const hay = norm(`${r.title} ${r.description ?? ""} ${r.folder ?? ""}`);
      return words.every((w) => hay.includes(w));
    })
    .map((r) => withEstimate(r, t));
}

/** Da de alta la carpeta (si no existía) para que siga ahí aunque se quede vacía. */
async function ensureFolder(ctx: Ctx, name: string | null | undefined) {
  if (!name) return;
  await ctx.db.insert(templateFolders).values({ userId: ctx.userId, name }).onConflictDoNothing();
}

export async function getTemplate(ctx: Ctx, id: string): Promise<WorkoutTemplate> {
  return withEstimate(await getRow(ctx, id), thresholdsOf(await getUser(ctx)));
}

export async function createTemplate(ctx: Ctx, input: TemplateInput): Promise<WorkoutTemplate> {
  validate(input);
  await ensureFolder(ctx, input.folder);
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
  await ensureFolder(ctx, patch.folder);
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

// --- Carpetas ------------------------------------------------------------------

export interface TemplateFolder {
  name: string;
  /** Plantillas que tiene. */
  count: number;
}

/** Carpetas (también las vacías) con cuántas plantillas tiene cada una, por nombre. */
export async function listFolders(ctx: Ctx): Promise<TemplateFolder[]> {
  const [named, used] = await Promise.all([
    ctx.db.select({ name: templateFolders.name }).from(templateFolders).where(eq(templateFolders.userId, ctx.userId)),
    ctx.db
      .select({ name: workoutTemplates.folder, count: sql<number>`count(*)::int` })
      .from(workoutTemplates)
      .where(and(eq(workoutTemplates.userId, ctx.userId), sql`${workoutTemplates.folder} is not null`))
      .groupBy(workoutTemplates.folder),
  ]);
  const counts = new Map<string, number>(named.map((f) => [f.name, 0]));
  for (const u of used) if (u.name) counts.set(u.name, Number(u.count));
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function createFolder(ctx: Ctx, name: string): Promise<TemplateFolder> {
  const exists = (await listFolders(ctx)).find((f) => f.name === name);
  if (exists) throw conflict(`Ya tienes una carpeta «${name}»`);
  await ensureFolder(ctx, name);
  return { name, count: 0 };
}

/** Cambia el nombre de una carpeta (y de todas sus plantillas). Si ya existe otra con ese nombre, se juntan. */
export async function renameFolder(ctx: Ctx, from: string, to: string): Promise<TemplateFolder> {
  if (!(await listFolders(ctx)).some((f) => f.name === from)) throw notFound("Carpeta");
  if (from !== to) {
    {
      await ctx.db
        .update(workoutTemplates)
        .set({ folder: to, updatedAt: new Date() })
        .where(and(eq(workoutTemplates.userId, ctx.userId), eq(workoutTemplates.folder, from)));
      await ctx.db.delete(templateFolders).where(and(eq(templateFolders.userId, ctx.userId), eq(templateFolders.name, from)));
      await ctx.db.insert(templateFolders).values({ userId: ctx.userId, name: to }).onConflictDoNothing();
    }
  }
  return (await listFolders(ctx)).find((f) => f.name === to)!;
}

/** Borra una carpeta: sus plantillas pasan a «Sin carpeta» o se borran también. */
export async function deleteFolder(ctx: Ctx, input: TemplateFolderDelete): Promise<{ deleted: string; templatesMoved: number; templatesDeleted: number }> {
  const { name, templates } = TemplateFolderDelete.parse(input);
  const folder = (await listFolders(ctx)).find((f) => f.name === name);
  if (!folder) throw notFound("Carpeta");
  {
    const inFolder = and(eq(workoutTemplates.userId, ctx.userId), eq(workoutTemplates.folder, name));
    if (templates === "delete") await ctx.db.delete(workoutTemplates).where(inFolder);
    else await ctx.db.update(workoutTemplates).set({ folder: null, updatedAt: new Date() }).where(inFolder);
    await ctx.db.delete(templateFolders).where(and(eq(templateFolders.userId, ctx.userId), eq(templateFolders.name, name)));
  }
  return { deleted: name, templatesMoved: templates === "move" ? folder.count : 0, templatesDeleted: templates === "delete" ? folder.count : 0 };
}
