import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { Equipment, ExerciseCategory, MuscleGroup } from "@trainiq/core";
import type { Db } from "../db/client.js";
import { exerciseVideos, exercises } from "../db/schema.js";
import { SEED_EXERCISES } from "../data/exercises.js";
import { EXERCISE_IMAGES } from "../data/exerciseImages.js";
import { HttpError, notFound } from "../errors.js";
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
  /** Imagen o GIF del ejercicio (URL). */
  imageUrl: z.string().url().max(1000).nullish(),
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
      images: EXERCISE_IMAGES[e.id] ?? [],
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
  return withVideos(ctx, filtered.slice(0, query.limit));
}

/** El vídeo y la imagen que el usuario ha puesto a un ejercicio mandan sobre los del catálogo. */
async function withVideos(ctx: Ctx, rows: ExerciseRow[]): Promise<ExerciseRow[]> {
  if (!rows.length) return rows;
  const own = await ctx.db
    .select()
    .from(exerciseVideos)
    .where(and(eq(exerciseVideos.userId, ctx.userId), inArray(exerciseVideos.exerciseId, rows.map((r) => r.id))));
  if (!own.length) return rows;
  const map = new Map(own.map((v) => [v.exerciseId, v]));
  return rows.map((r) => {
    const o = map.get(r.id);
    if (!o) return r;
    return { ...r, videoUrl: o.videoUrl ?? r.videoUrl, images: o.imageUrl ? [o.imageUrl] : r.images };
  });
}

/** Vídeos de varios ejercicios (para el entreno y el modo entrenamiento): id → URL. */
export async function exerciseVideoMap(ctx: Ctx, ids: string[]): Promise<Record<string, string>> {
  const rows = await getExercises(ctx, ids);
  return Object.fromEntries(rows.filter((r) => r.videoUrl).map((r) => [r.id, r.videoUrl!]));
}

/** Pone (o quita, con null) el vídeo de un ejercicio para este usuario. */
export async function setExerciseVideo(ctx: Ctx, id: string, videoUrl: string | null): Promise<ExerciseRow> {
  return setExerciseMedia(ctx, id, { videoUrl });
}

/** Pone (o quita, con null) la imagen o GIF de un ejercicio para este usuario. */
export async function setExerciseImage(ctx: Ctx, id: string, imageUrl: string | null): Promise<ExerciseRow> {
  return setExerciseMedia(ctx, id, { imageUrl });
}

async function setExerciseMedia(ctx: Ctx, id: string, patch: { videoUrl?: string | null; imageUrl?: string | null }): Promise<ExerciseRow> {
  const [ex] = await ctx.db.select().from(exercises).where(and(eq(exercises.id, id), visible(ctx)));
  if (!ex) throw notFound("Ejercicio");
  const [cur] = await ctx.db
    .select()
    .from(exerciseVideos)
    .where(and(eq(exerciseVideos.userId, ctx.userId), eq(exerciseVideos.exerciseId, id)));
  const next = { videoUrl: cur?.videoUrl ?? null, imageUrl: cur?.imageUrl ?? null, ...patch };
  if (next.videoUrl || next.imageUrl) {
    await ctx.db
      .insert(exerciseVideos)
      .values({ userId: ctx.userId, exerciseId: id, ...next })
      .onConflictDoUpdate({ target: [exerciseVideos.userId, exerciseVideos.exerciseId], set: next });
  } else if (cur) {
    await ctx.db.delete(exerciseVideos).where(and(eq(exerciseVideos.userId, ctx.userId), eq(exerciseVideos.exerciseId, id)));
  }
  // En los propios, el vídeo y la imagen también pueden estar en el ejercicio: al quitarlos, fuera.
  if (ex.ownerId === ctx.userId) {
    if (patch.videoUrl === null) await ctx.db.update(exercises).set({ videoUrl: null }).where(eq(exercises.id, id));
    if (patch.imageUrl === null) await ctx.db.update(exercises).set({ images: [] }).where(eq(exercises.id, id));
  }
  const [fresh] = await ctx.db.select().from(exercises).where(eq(exercises.id, id));
  const [row] = await withVideos(ctx, [fresh!]);
  return row!;
}

export async function getExercises(ctx: Ctx, ids: string[]): Promise<ExerciseRow[]> {
  if (ids.length === 0) return [];
  const rows = await ctx.db.select().from(exercises).where(and(visible(ctx), inArray(exercises.id, ids)));
  return withVideos(ctx, rows);
}

const exerciseFields = ({ imageUrl, ...rest }: ExerciseInput) => ({ ...rest, images: imageUrl ? [imageUrl] : [] });

export async function createExercise(ctx: Ctx, input: ExerciseInput): Promise<ExerciseRow> {
  const [row] = await ctx.db
    .insert(exercises)
    .values({ ...exerciseFields(input), id: `u-${randomUUID()}`, ownerId: ctx.userId })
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

// ── Animaciones de ExerciseDB ─────────────────────────────────────────────────────────

export interface ExerciseGif {
  name: string;
  gifUrl: string;
  targetMuscles: string[];
  equipments: string[];
}

const GIF_SEARCH_URL = "https://oss.exercisedb.dev/api/v1/exercises/search";
const gifCache = new Map<string, { at: number; items: ExerciseGif[] }>();

/**
 * Busca animaciones en ExerciseDB (versión gratuita: uso personal y no comercial, citando a
 * AscendAPI) para ponérselas a un ejercicio. Los nombres están en inglés. Se guarda en
 * memoria una hora para no gastar su límite de peticiones.
 */
export async function searchExerciseGifs(q: string, fetchFn: typeof fetch = fetch): Promise<ExerciseGif[]> {
  const key = q.trim().toLowerCase();
  const hit = gifCache.get(key);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.items;
  const down = new HttpError(502, "ExerciseDB no responde ahora; prueba en un rato");
  const res = await fetchFn(`${GIF_SEARCH_URL}?search=${encodeURIComponent(key)}&threshold=0.4`, {
    headers: { accept: "application/json", "user-agent": "Trainiq" },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw down;
  });
  if (!res.ok) throw down;
  const body = (await res.json()) as { data?: ExerciseGif[] };
  const items = (body.data ?? [])
    .filter((e) => typeof e.gifUrl === "string" && e.gifUrl.startsWith("https://"))
    .slice(0, 24)
    .map((e) => ({ name: e.name, gifUrl: e.gifUrl, targetMuscles: e.targetMuscles ?? [], equipments: e.equipments ?? [] }));
  gifCache.set(key, { at: Date.now(), items });
  if (gifCache.size > 500) gifCache.delete(gifCache.keys().next().value!);
  return items;
}
