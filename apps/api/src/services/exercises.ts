import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { Equipment, ExerciseCategory, GarminExercise, MuscleGroup } from "@trainiq/core";
import type { Db } from "../db/client.js";
import { exerciseVideos, exercises, users } from "../db/schema.js";
import { SEED_EXERCISES } from "../data/exercises.js";
import { GARMIN_BY_EXERCISE } from "../data/exercisesGarmin.js";
import { EXERCISE_IMAGES } from "../data/exerciseImages.js";
import { EXERCISEDB_INDEX } from "../data/exercisedbIndex.js";
import { MOVEKIT_EXERCISES } from "../data/movekitExercises.js";
import { MOVEKIT_BY_EXERCISE } from "../data/movekitMatches.js";
import { notFound } from "../errors.js";
import type { Ctx } from "./context.js";

/** Vista previa 3D de MoveKit (con marca de agua): solo para el admin que activa la prueba. */
export interface MovekitPreview {
  videoUrl: string;
  posterUrl: string;
}
export type ExerciseRow = typeof exercises.$inferSelect & { movekit?: MovekitPreview };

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
  /** Ejercicio equivalente de Garmin (search_garmin_exercises), para el reloj. */
  garmin: GarminExercise.nullish(),
});
export type ExerciseInput = z.infer<typeof ExerciseInput>;

export const ExerciseQuery = z.object({
  q: z.string().optional(),
  category: ExerciseCategory.optional(),
  muscle: MuscleGroup.optional(),
  equipment: Equipment.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});
export type ExerciseQuery = z.infer<typeof ExerciseQuery>;

/** Inserta o actualiza el catálogo global (idempotente). */
export async function seedExercises(db: Db): Promise<void> {
  const own = SEED_EXERCISES.map((e) => ({ ...e, images: EXERCISE_IMAGES[e.id] ?? [], garmin: GARMIN_BY_EXERCISE[e.id] ?? null }));
  const movekit = MOVEKIT_EXERCISES.map((e) => ({
    ...e,
    images: e.gif ? [exercisedbGif(e.gif)] : [],
    garmin: e.garmin ? { category: e.garmin[0], name: e.garmin[1] } : null,
  }));
  const rows = [...own, ...movekit].map((e) => ({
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
    images: e.images,
    garmin: e.garmin,
  }));
  const fresh = (c: { name: string }) => sql.raw(`excluded."${c.name}"`);
  const set = {
    ownerId: fresh(exercises.ownerId),
    name: fresh(exercises.name),
    category: fresh(exercises.category),
    primaryMuscles: fresh(exercises.primaryMuscles),
    secondaryMuscles: fresh(exercises.secondaryMuscles),
    equipment: fresh(exercises.equipment),
    unilateral: fresh(exercises.unilateral),
    defaultMeasure: fresh(exercises.defaultMeasure),
    instructions: fresh(exercises.instructions),
    images: fresh(exercises.images),
    garmin: fresh(exercises.garmin),
  };
  for (let i = 0; i < rows.length; i += 200) {
    await db.insert(exercises).values(rows.slice(i, i + 200)).onConflictDoUpdate({ target: exercises.id, set });
  }
}

const exercisedbGif = (id: string) => `https://static.exercisedb.dev/media/${id}.gif`;

/** Otros nombres de los ejercicios de MoveKit, para el buscador. */
const ALIASES = new Map(MOVEKIT_EXERCISES.map((e) => [e.id, e.aliases?.join(" ") ?? ""]));

export const isMovekitExercise = (id: string) => id.startsWith("mk-");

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
  // Primero los propios y los de Trainiq, que son los habituales; detrás, los de MoveKit.
  rows.sort((a, b) => Number(isMovekitExercise(a.id)) - Number(isMovekitExercise(b.id)));
  const filtered = terms.length
    ? rows.filter((r) => {
        const hay = unaccent(`${r.name} ${r.id} ${r.category} ${r.primaryMuscles.join(" ")} ${ALIASES.get(r.id) ?? ""}`);
        return terms.every((t) => hay.includes(t));
      })
    : rows;
  return withVideos(ctx, filtered.slice(0, query.limit));
}

/** El vídeo y la imagen que el usuario ha puesto a un ejercicio mandan sobre los del catálogo. */
async function withVideos(ctx: Ctx, catalog: ExerciseRow[]): Promise<ExerciseRow[]> {
  if (!catalog.length) return catalog;
  const rows = (await movekitPreviewOn(ctx)) ? catalog.map(withMovekit) : catalog;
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

// ── Prueba de los vídeos 3D de MoveKit ────────────────────────────────────────────────

/** ¿Ve este usuario las vistas previas? Solo si es admin y las ha activado (Admin › Sistema). */
export async function movekitPreviewOn(ctx: Ctx): Promise<boolean> {
  const [u] = await ctx.db.select({ role: users.role, on: users.movekitPreview }).from(users).where(eq(users.id, ctx.userId));
  return u?.role === "admin" && u.on;
}

export async function setMovekitPreview(ctx: Ctx, enabled: boolean): Promise<{ enabled: boolean }> {
  await ctx.db.update(users).set({ movekitPreview: enabled }).where(eq(users.id, ctx.userId));
  return { enabled };
}

/** Añade los enlaces a la vista previa: se enlaza a su servidor, no se copia nada. */
function withMovekit(r: ExerciseRow): ExerciseRow {
  const slug = isMovekitExercise(r.id) ? r.id.slice(3) : MOVEKIT_BY_EXERCISE[r.id];
  if (!slug || r.ownerId) return r;
  const base = `https://previews.movekit.com/exercises/${slug}`;
  return { ...r, movekit: { videoUrl: `${base}/video.mp4`, posterUrl: `${base}/poster-thumb.webp` } };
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

/** Cambia el ejercicio de Garmin de un ejercicio propio (null = el de su categoría). */
export async function setExerciseGarmin(ctx: Ctx, id: string, garmin: GarminExercise | null): Promise<ExerciseRow> {
  const [row] = await ctx.db
    .update(exercises)
    .set({ garmin })
    .where(and(eq(exercises.id, id), eq(exercises.ownerId, ctx.userId)))
    .returning();
  if (!row) throw notFound("Ejercicio propio");
  return row;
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

/** Palabras habituales en español → las del índice (en inglés). */
const ES_EN: Record<string, string> = {
  sentadilla: "squat", sentadillas: "squat", remo: "row", peso: "", muerto: "deadlift", zancada: "lunge", zancadas: "lunge",
  plancha: "plank", dominada: "pull-up", dominadas: "pull-up", flexion: "push-up", flexiones: "push-up", fondos: "dip",
  gemelo: "calf", gemelos: "calf", talones: "calf", soleo: "calf", hombro: "shoulder", hombros: "shoulder", gluteo: "glute",
  gluteos: "glute", puente: "bridge", polea: "cable", mancuerna: "dumbbell", mancuernas: "dumbbell", barra: "barbell",
  banda: "band", goma: "band", pecho: "chest", espalda: "back", cadera: "hip", abdominal: "crunch", abdominales: "crunch",
  elevacion: "raise", elevaciones: "raise", lateral: "lateral", frontal: "front", extension: "extension", aduccion: "adduction",
  abduccion: "abduction", jalon: "pulldown", salto: "jump", saltos: "jump", estiramiento: "stretch", rotacion: "rotation",
  externa: "external", interna: "internal", inclinado: "incline", declinado: "decline", sentado: "seated", tumbado: "lying",
  pie: "standing", unilateral: "single", pierna: "leg", piernas: "leg", brazo: "arm", isometrico: "hold", maquina: "lever",
  kettlebell: "kettlebell", pesa: "kettlebell", rusa: "kettlebell", cuadriceps: "leg extension", femoral: "leg curl",
  biceps: "biceps", triceps: "triceps", press: "press", curl: "curl", face: "face", pull: "pull", punch: "punch", serrato: "serratus",
};

/** Expresiones que no se traducen palabra a palabra. */
const PHRASES: [RegExp, string][] = [
  [/face ?pulls?/g, "rear delt row rope"],
  [/plancha lateral|side plank/g, "side bridge plank"],
  [/sentadilla bulgara|bulgarian split squat|bulgara/g, "single leg split squat"],
  [/barra t\b|t-?bar/g, "t bar"],
  [/peso muerto rumano/g, "romanian deadlift"],
  [/hip thrust/g, "hip thrust glute bridge"],
  [/press militar/g, "military press"],
];

const norm = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Busca animaciones en el índice de ExerciseDB (versión gratuita de AscendAPI; uso personal y no
 * comercial citando a AscendAPI) para ponérsela a un ejercicio. Busca en local: su API tiene
 * límites estrictos. Entiende algunas palabras en español.
 */
export function searchExerciseGifs(q: string, limit = 24): ExerciseGif[] {
  let text = norm(q);
  for (const [re, to] of PHRASES) text = text.replace(re, to);
  const words = text
    .split(/[^a-z0-9-]+/)
    .filter(Boolean)
    .flatMap((w) => (w in ES_EN ? ES_EN[w]!.split(" ") : [w]))
    .filter((w) => w.length > 1 || w === "t");
  if (!words.length) return [];
  const scored: { row: (typeof EXERCISEDB_INDEX)[number]; score: number }[] = [];
  for (const row of EXERCISEDB_INDEX) {
    const name = norm(row[1]);
    const nameWords = new Set(name.split(/[^a-z0-9-]+/));
    const extra = norm(`${row[2]} ${row[3]}`);
    let score = 0;
    let missing = 0;
    for (const w of words) {
      const stem = w.replace(/s$/, "");
      if (nameWords.has(w) || nameWords.has(stem) || nameWords.has(`${stem}s`)) score += 3;
      else if (name.includes(stem)) score += 2;
      else if (extra.includes(stem)) score += 1;
      else missing++;
    }
    if (score === 0 || missing > Math.floor(words.length / 2)) continue;
    // Menos palabras sobrantes en el nombre = coincidencia más precisa.
    scored.push({ row, score: score - missing * 2 - nameWords.size * 0.05 });
  }
  const seen = new Set<string>();
  return scored
    .sort((a, b) => b.score - a.score)
    .filter(({ row }) => !seen.has(norm(row[1])) && !!seen.add(norm(row[1])))
    .slice(0, limit)
    .map(({ row: [id, name, target, equipment] }) => ({
      name,
      gifUrl: exercisedbGif(id),
      targetMuscles: target ? target.split(", ") : [],
      equipments: equipment ? equipment.split(", ") : [],
    }));
}
