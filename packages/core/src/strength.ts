import { z } from "zod";

/**
 * Constructor de fuerza al estilo de TrainingPeaks: el entreno se divide en bloques;
 * cada bloque es un ejercicio suelto, una superserie o un circuito, y cada ejercicio
 * tiene sus series con repeticiones/tiempo, carga y descanso.
 */

export const ExerciseCategory = z.enum([
  "squat",
  "hinge",
  "lunge",
  "push",
  "pull",
  "core",
  "carry",
  "plyometric",
  "olympic",
  "isolation",
  "mobility",
  "cardio",
]);
export type ExerciseCategory = z.infer<typeof ExerciseCategory>;

export const MuscleGroup = z.enum([
  "quadriceps",
  "hamstrings",
  "glutes",
  "calves",
  "adductors",
  "abductors",
  "hip_flexors",
  "core",
  "obliques",
  "lower_back",
  "chest",
  "upper_back",
  "lats",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "neck",
  "full_body",
]);
export type MuscleGroup = z.infer<typeof MuscleGroup>;

export const Equipment = z.enum([
  "bodyweight",
  "barbell",
  "dumbbell",
  "kettlebell",
  "machine",
  "cable",
  "band",
  "medicine_ball",
  "trx",
  "box",
  "bench",
  "pullup_bar",
  "swiss_ball",
  "foam_roller",
  "other",
]);
export type Equipment = z.infer<typeof Equipment>;

/** Ejercicio de la base de datos (catálogo global o personalizado del usuario). */
export const Exercise = z.object({
  id: z.string(),
  name: z.string().min(1).max(200),
  category: ExerciseCategory,
  primaryMuscles: z.array(MuscleGroup),
  secondaryMuscles: z.array(MuscleGroup).default([]),
  equipment: z.array(Equipment),
  /** Unilateral: las series se hacen por lado. */
  unilateral: z.boolean().default(false),
  /** Cómo se mide por defecto: repeticiones, tiempo o distancia. */
  defaultMeasure: z.enum(["reps", "time", "distance"]).default("reps"),
  instructions: z.string().max(5000).optional(),
  videoUrl: z.string().url().optional(),
  /** null = catálogo global; si no, id del usuario que lo creó. */
  ownerId: z.string().nullable().default(null),
});
export type Exercise = z.infer<typeof Exercise>;

export const StrengthLoad = z.discriminatedUnion("type", [
  z.object({ type: z.literal("kg"), value: z.number().nonnegative() }),
  /** % de 1RM (0.75 = 75 %). */
  z.object({ type: z.literal("pct_1rm"), value: z.number().positive().max(1.5) }),
  z.object({ type: z.literal("bodyweight") }),
  /** Repeticiones en reserva. */
  z.object({ type: z.literal("rir"), value: z.number().int().min(0).max(10) }),
]);
export type StrengthLoad = z.infer<typeof StrengthLoad>;

export const StrengthSet = z.object({
  setType: z.enum(["warmup", "working", "dropset", "amrap", "failure"]).default("working"),
  reps: z.number().int().positive().optional(),
  durationS: z.number().positive().optional(),
  distanceM: z.number().positive().optional(),
  load: StrengthLoad.optional(),
  /** RPE objetivo 1-10. */
  rpe: z.number().min(1).max(10).optional(),
  /** Tempo, p. ej. "3-1-1-0". */
  tempo: z.string().max(20).optional(),
  /** Descanso tras la serie, en segundos. */
  restS: z.number().nonnegative().optional(),
});
export type StrengthSet = z.infer<typeof StrengthSet>;

export const StrengthExerciseEntry = z.object({
  exerciseId: z.string(),
  /** Copia del nombre para mostrarlo sin consultar el catálogo. */
  name: z.string().optional(),
  notes: z.string().max(2000).optional(),
  /** La carga en kg es de cada mancuerna (se usan dos): el volumen cuenta el doble. */
  perDumbbell: z.boolean().optional(),
  /** Las repeticiones son por lado (unilateral): repeticiones y volumen cuentan el doble. */
  perSide: z.boolean().optional(),
  sets: z.array(StrengthSet).min(1),
});
export type StrengthExerciseEntry = z.infer<typeof StrengthExerciseEntry>;

export const StrengthBlock = z.object({
  /** single: un ejercicio; superset: 2-3 alternos; circuit: varios en rondas. */
  type: z.enum(["single", "superset", "circuit"]),
  name: z.string().max(200).optional(),
  /**
   * Rondas (superserie/circuito): en la ronda r se hace la serie r de cada ejercicio
   * (o la última si tiene menos). Sin `rounds`, tantas como series tenga el que más.
   * En `single` se hacen las series del ejercicio en orden.
   */
  rounds: z.number().int().positive().optional(),
  restBetweenRoundsS: z.number().nonnegative().optional(),
  exercises: z.array(StrengthExerciseEntry).min(1),
});
export type StrengthBlock = z.infer<typeof StrengthBlock>;

export const StrengthWorkout = z.object({
  blocks: z.array(StrengthBlock),
});
export type StrengthWorkout = z.infer<typeof StrengthWorkout>;

/** Segundos estimados por repetición cuando no hay tempo. */
const SECONDS_PER_REP = 3.5;
const DEFAULT_REST_S = 60;

function setWorkSeconds(set: StrengthSet): number {
  if (set.durationS) return set.durationS;
  const reps = set.reps ?? 10;
  if (set.tempo) {
    const parts = set.tempo.split("-").map((p) => Number(p.replace(/[xX]/, "1")));
    const perRep = parts.reduce((a, b) => a + (Number.isFinite(b) ? b : 1), 0);
    if (perRep > 0) return reps * perRep;
  }
  return reps * SECONDS_PER_REP;
}

/** Multiplicador del volumen: ×2 por mancuerna (dos mancuernas) y ×2 si las repeticiones son por lado. */
export function volumeFactor(ex: Pick<StrengthExerciseEntry, "perDumbbell" | "perSide">): number {
  return (ex.perDumbbell ? 2 : 1) * (ex.perSide ? 2 : 1);
}

/**
 * Cómo se apunta un ejercicio por defecto según el catálogo: con mancuernas (y bilateral),
 * kg por mancuerna; unilateral, repeticiones por lado.
 */
export function entryDefaults(ex: { equipment: readonly string[]; unilateral?: boolean | null }): Pick<StrengthExerciseEntry, "perDumbbell" | "perSide"> {
  const out: Pick<StrengthExerciseEntry, "perDumbbell" | "perSide"> = {};
  if (ex.equipment.includes("dumbbell") && !ex.equipment.includes("barbell") && !ex.unilateral) out.perDumbbell = true;
  if (ex.unilateral) out.perSide = true;
  return out;
}

export interface StrengthSummary {
  durationS: number;
  totalSets: number;
  totalReps: number;
  /** Tonelaje (kg x reps) de las series con carga en kg. */
  volumeKg: number;
  exerciseIds: string[];
}

/** Rondas de una superserie/circuito: `rounds` o, si falta, el máximo de series. */
export function strengthBlockRounds(block: StrengthBlock): number {
  return block.rounds ?? Math.max(...block.exercises.map((e) => e.sets.length));
}

/** Duración estimada, series, repeticiones y tonelaje de un entreno de fuerza. */
export function summarizeStrength(workout: StrengthWorkout): StrengthSummary {
  let durationS = 0;
  let totalSets = 0;
  let totalReps = 0;
  let volumeKg = 0;
  const ids = new Set<string>();

  const addSet = (set: StrengthSet, singleBlock: boolean, ex: StrengthExerciseEntry) => {
    const sides = ex.perSide ? 2 : 1;
    totalSets++;
    totalReps += (set.reps ?? 0) * sides;
    if (set.load?.type === "kg" && set.reps) volumeKg += set.load.value * set.reps * volumeFactor(ex);
    durationS += setWorkSeconds(set) * sides;
    // En superseries/circuitos el descanso entre ejercicios suele ser 0.
    durationS += set.restS ?? (singleBlock ? DEFAULT_REST_S : 0);
  };

  for (const block of workout.blocks) {
    for (const ex of block.exercises) ids.add(ex.exerciseId);
    if (block.type === "single") {
      for (const ex of block.exercises) for (const set of ex.sets) addSet(set, true, ex);
      continue;
    }
    // Superserie/circuito: la ronda r usa la serie r de cada ejercicio (o la última).
    const rounds = strengthBlockRounds(block);
    for (let r = 0; r < rounds; r++) {
      for (const ex of block.exercises) addSet(ex.sets[Math.min(r, ex.sets.length - 1)]!, false, ex);
      if (r < rounds - 1) durationS += block.restBetweenRoundsS ?? DEFAULT_REST_S;
    }
  }
  return {
    durationS: Math.round(durationS),
    totalSets,
    totalReps,
    volumeKg: Math.round(volumeKg),
    exerciseIds: [...ids],
  };
}

// ── Modo «Iniciar entrenamiento» ──────────────────────────────────────────────────

/** Un paso del entreno guiado: una serie concreta de un ejercicio. */
export interface StrengthStep {
  blockIdx: number;
  exIdx: number;
  setIdx: number;
  exerciseId: string;
  name: string;
  set: StrengthSet;
  /** «Serie 2/4» o «Ronda 2/3». */
  label: string;
  /** Bloque superserie/circuito (se alternan ejercicios). */
  grouped: boolean;
  /** Descanso tras este paso (s): el de la serie, o entre rondas al acabar una ronda. */
  restAfterS: number;
}

/**
 * Orden en que se hacen las series: en bloques simples, todas las de cada ejercicio; en
 * superseries y circuitos, ronda a ronda (la serie r de cada ejercicio, o la última).
 */
export function strengthSequence(workout: StrengthWorkout): StrengthStep[] {
  const out: StrengthStep[] = [];
  workout.blocks.forEach((block, blockIdx) => {
    if (block.type === "single") {
      block.exercises.forEach((ex, exIdx) => {
        ex.sets.forEach((set, setIdx) => {
          out.push({
            blockIdx,
            exIdx,
            setIdx,
            exerciseId: ex.exerciseId,
            name: ex.name ?? ex.exerciseId,
            set,
            label: `Serie ${setIdx + 1}/${ex.sets.length}`,
            grouped: false,
            restAfterS: set.restS ?? DEFAULT_REST_S,
          });
        });
      });
      return;
    }
    const rounds = strengthBlockRounds(block);
    for (let r = 0; r < rounds; r++) {
      block.exercises.forEach((ex, exIdx) => {
        const setIdx = Math.min(r, ex.sets.length - 1);
        const set = ex.sets[setIdx]!;
        const lastOfRound = exIdx === block.exercises.length - 1;
        out.push({
          blockIdx,
          exIdx,
          setIdx: r,
          exerciseId: ex.exerciseId,
          name: ex.name ?? ex.exerciseId,
          set,
          label: `Ronda ${r + 1}/${rounds}`,
          grouped: true,
          restAfterS: lastOfRound ? (r < rounds - 1 ? (block.restBetweenRoundsS ?? DEFAULT_REST_S) : 0) : (set.restS ?? 0),
        });
      });
    }
  });
  // Tras la última serie no hay descanso.
  if (out.length) out[out.length - 1]!.restAfterS = 0;
  return out;
}

/** Lo hecho en el modo entrenamiento (se guarda en el entreno). */
export const StrengthResultSet = z.object({
  blockIdx: z.number().int().nonnegative(),
  exIdx: z.number().int().nonnegative(),
  setIdx: z.number().int().nonnegative(),
  done: z.boolean(),
  reps: z.number().int().nonnegative().nullish(),
  loadKg: z.number().nonnegative().nullish(),
  durationS: z.number().nonnegative().nullish(),
  /** Segundo del entreno (sin pausas) en que se marcó la serie. */
  atS: z.number().nonnegative().nullish(),
  /** FC máxima de la serie, con pulsómetro (`withSetHr`). */
  maxHr: z.number().int().positive().nullish(),
});
export const StrengthResult = z.object({
  startedAt: z.string().datetime({ offset: true }),
  finishedAt: z.string().datetime({ offset: true }),
  /** Tiempo en marcha (sin pausas), en segundos. */
  durationS: z.number().nonnegative(),
  /**
   * Lo que se hizo de verdad cuando cambió durante la sesión (ejercicios o series añadidos,
   * quitados o en otro orden, superseries nuevas). Los índices de `sets` son de esta
   * estructura; sin ella, de la planificada.
   */
  workout: StrengthWorkout.optional(),
  sets: z.array(StrengthResultSet).max(500),
});
export type StrengthResult = z.infer<typeof StrengthResult>;

/** Estructura a la que se refieren las series de lo hecho: la de la sesión o la planificada. */
export function performedStrength(planned: StrengthWorkout, result?: Pick<StrengthResult, "workout"> | null): StrengthWorkout {
  return result?.workout?.blocks.length ? result.workout : planned;
}

/**
 * Lo hecho a partir de las series que registró el reloj (entreno de Fuerza enviado a Garmin):
 * la serie i del reloj es el paso i del entreno, en el orden de `strengthSequence`. Las que
 * faltan quedan sin hacer y las de más se ignoran. null si el reloj no registró series.
 */
export function strengthResultFromWatch(
  workout: StrengthWorkout,
  sets: readonly { reps: number | null; weightKg: number | null; durationS: number | null }[],
  startedAt: Date,
  durationS: number,
): StrengthResult | null {
  if (!sets.length) return null;
  const seq = strengthSequence(workout);
  return {
    startedAt: startedAt.toISOString(),
    finishedAt: new Date(startedAt.getTime() + durationS * 1000).toISOString(),
    durationS: Math.round(durationS),
    sets: seq.map((step, i) => {
      const w = sets[i];
      const base = { blockIdx: step.blockIdx, exIdx: step.exIdx, setIdx: step.setIdx };
      if (!w) return { ...base, done: false };
      const plannedLoad = step.set.load?.type === "kg" ? step.set.load.value : null;
      return {
        ...base,
        done: true,
        reps: step.set.durationS && !step.set.reps ? null : (w.reps ?? step.set.reps ?? null),
        loadKg: w.weightKg ?? plannedLoad,
        durationS: step.set.durationS ? Math.round(w.durationS ?? step.set.durationS) : null,
      };
    }),
  };
}

// ── Vídeos (YouTube, TikTok, Instagram) ─────────────────────────────────────────────

export type VideoSource = "youtube" | "tiktok" | "instagram" | "link";

/**
 * Cómo enseñar un enlace de vídeo: URL para incrustarlo (iframe) si es de YouTube, TikTok
 * o Instagram; si no, solo el enlace.
 */
export function videoEmbed(url: string): { source: VideoSource; embedUrl: string | null; url: string } {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { source: "link", embedUrl: null, url };
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  if (host === "youtu.be" || host.endsWith("youtube.com")) {
    const id =
      host === "youtu.be"
        ? u.pathname.slice(1)
        : (u.searchParams.get("v") ?? /^\/(?:shorts|embed|live)\/([^/?]+)/.exec(u.pathname)?.[1] ?? null);
    if (id && /^[\w-]{6,}$/.test(id)) {
      const start = Number.parseInt(u.searchParams.get("t") ?? "", 10);
      return { source: "youtube", embedUrl: `https://www.youtube-nocookie.com/embed/${id}${start > 0 ? `?start=${start}` : ""}`, url };
    }
  }
  if (host.endsWith("tiktok.com")) {
    const id = /\/video\/(\d+)/.exec(u.pathname)?.[1];
    if (id) return { source: "tiktok", embedUrl: `https://www.tiktok.com/embed/v2/${id}`, url };
    return { source: "tiktok", embedUrl: null, url };
  }
  if (host.endsWith("instagram.com")) {
    const m = /^\/(p|reel|reels|tv)\/([\w-]+)/.exec(u.pathname);
    if (m) return { source: "instagram", embedUrl: `https://www.instagram.com/${m[1] === "reels" ? "reel" : m[1]}/${m[2]}/embed`, url };
    return { source: "instagram", embedUrl: null, url };
  }
  return { source: "link", embedUrl: null, url };
}
