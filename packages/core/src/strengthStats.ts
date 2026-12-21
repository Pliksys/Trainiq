import {
  performedStrength,
  strengthSequence,
  volumeFactor,
  type MuscleGroup,
  type StrengthResult,
  type StrengthSet,
  type StrengthWorkout,
} from "./strength.js";


/**
 * Análisis de una sesión de fuerza hecha: series con sus repeticiones y cargas, volumen,
 * reparto por músculo y por rangos de repeticiones, y récords frente a sesiones anteriores.
 */

export interface DoneSet {
  setType: StrengthSet["setType"];
  reps: number | null;
  /** kg tal como se apuntan (por mancuerna si el ejercicio va por mancuerna). */
  loadKg: number | null;
  durationS: number | null;
  /** kg × repeticiones × (2 por mancuerna) × (2 por lado). */
  volumeKg: number;
  /** FC máxima de la serie, si se llevaba pulsómetro. */
  maxHr?: number;
}

export interface ExerciseDone {
  blockIdx: number;
  exIdx: number;
  exerciseId: string;
  name: string;
  notes?: string;
  perDumbbell: boolean;
  perSide: boolean;
  sets: DoneSet[];
  volumeKg: number;
  /** Repeticiones totales (las «por lado» cuentan los dos lados). */
  reps: number;
}

export interface StrengthDone {
  /** result: lo apuntado en el modo entrenamiento; planned: sin datos, se da por hecho lo planificado. */
  source: "result" | "planned";
  exercises: ExerciseDone[];
  totals: { exercises: number; sets: number; reps: number; volumeKg: number };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Lo hecho en un entreno de fuerza: lo del modo entrenamiento o, si no hay, lo planificado. */
export function strengthDone(planned: StrengthWorkout, result?: StrengthResult | null): StrengthDone {
  // Si en la sesión se añadieron, quitaron u ordenaron ejercicios, manda lo hecho.
  const workout = result?.sets?.some((s) => s.done) ? performedStrength(planned, result) : planned;
  const steps = strengthSequence(workout);
  const logs = new Map((result?.sets ?? []).map((s) => [`${s.blockIdx}:${s.exIdx}:${s.setIdx}`, s]));
  const source = result?.sets?.some((s) => s.done) ? "result" : "planned";
  const byEx = new Map<string, ExerciseDone>();
  for (const st of steps) {
    const entry = workout.blocks[st.blockIdx]!.exercises[st.exIdx]!;
    const key = `${st.blockIdx}:${st.exIdx}`;
    let ex = byEx.get(key);
    if (!ex) {
      ex = {
        blockIdx: st.blockIdx,
        exIdx: st.exIdx,
        exerciseId: entry.exerciseId,
        name: entry.name ?? entry.exerciseId,
        ...(entry.notes ? { notes: entry.notes } : {}),
        perDumbbell: !!entry.perDumbbell,
        perSide: !!entry.perSide,
        sets: [],
        volumeKg: 0,
        reps: 0,
      };
      byEx.set(key, ex);
    }
    const plannedKg = st.set.load?.type === "kg" ? st.set.load.value : null;
    let reps = st.set.reps ?? null;
    let loadKg = plannedKg;
    let durationS = st.set.durationS ?? null;
    let maxHr: number | null = null;
    if (source === "result") {
      const log = logs.get(`${st.blockIdx}:${st.exIdx}:${st.setIdx}`);
      if (!log?.done) continue;
      reps = log.reps ?? reps;
      loadKg = log.loadKg ?? loadKg;
      durationS = log.durationS ?? durationS;
      maxHr = log.maxHr ?? null;
    }
    const volumeKg = loadKg && reps ? loadKg * reps * volumeFactor(entry) : 0;
    ex.sets.push({ setType: st.set.setType, reps, loadKg, durationS, volumeKg: round1(volumeKg), ...(maxHr ? { maxHr } : {}) });
    ex.volumeKg += volumeKg;
    ex.reps += (reps ?? 0) * (entry.perSide ? 2 : 1);
  }
  const exercises = [...byEx.values()].filter((e) => e.sets.length).map((e) => ({ ...e, volumeKg: Math.round(e.volumeKg) }));
  return {
    source,
    exercises,
    totals: {
      exercises: exercises.length,
      sets: exercises.reduce((a, e) => a + e.sets.length, 0),
      reps: exercises.reduce((a, e) => a + e.reps, 0),
      volumeKg: exercises.reduce((a, e) => a + e.volumeKg, 0),
    },
  };
}

export interface MuscleInfo {
  primaryMuscles: readonly MuscleGroup[];
  secondaryMuscles: readonly MuscleGroup[];
}

export interface MuscleShare {
  muscle: MuscleGroup;
  /** Series efectivas: enteras para los principales y medias para los secundarios. */
  sets: number;
  volumeKg: number;
  /** 3 = principal muy trabajado, 2 = principal, 1 = secundario. */
  level: 1 | 2 | 3;
}

const working = (s: DoneSet) => s.setType !== "warmup";

/** Reparto por músculo (sin calentamientos): principales cuentan entero y secundarios la mitad. */
export function muscleDistribution(exercises: ExerciseDone[], catalog: Map<string, MuscleInfo>): MuscleShare[] {
  const acc = new Map<MuscleGroup, { sets: number; volumeKg: number; primary: number }>();
  const add = (m: MuscleGroup, sets: number, vol: number, primary: boolean) => {
    const cur = acc.get(m) ?? { sets: 0, volumeKg: 0, primary: 0 };
    cur.sets += sets;
    cur.volumeKg += vol;
    if (primary) cur.primary += sets;
    acc.set(m, cur);
  };
  for (const ex of exercises) {
    const info = catalog.get(ex.exerciseId);
    if (!info) continue;
    const sets = ex.sets.filter(working);
    const n = sets.length;
    const vol = sets.reduce((a, s) => a + s.volumeKg, 0);
    if (!n) continue;
    for (const m of info.primaryMuscles) add(m, n, vol, true);
    for (const m of info.secondaryMuscles) if (!info.primaryMuscles.includes(m)) add(m, n / 2, vol / 2, false);
  }
  const maxPrimary = Math.max(0, ...[...acc.values()].map((v) => v.primary));
  return [...acc.entries()]
    .map(([muscle, v]) => ({
      muscle,
      sets: round1(v.sets),
      volumeKg: Math.round(v.volumeKg),
      level: (v.primary > 0 ? (v.primary >= maxPrimary / 2 ? 3 : 2) : 1) as 1 | 2 | 3,
    }))
    .sort((a, b) => b.sets - a.sets || b.volumeKg - a.volumeKg);
}

/** Nivel de cada músculo de un solo ejercicio (ficha): principales 3, secundarios 1. */
export function exerciseMuscleLevels(info: MuscleInfo): Partial<Record<MuscleGroup, 1 | 2 | 3>> {
  const out: Partial<Record<MuscleGroup, 1 | 2 | 3>> = {};
  for (const m of info.secondaryMuscles) out[m] = 1;
  for (const m of info.primaryMuscles) out[m] = 3;
  return out;
}

export const REP_RANGES = [
  { key: "1-3", label: "1–3 repeticiones", min: 1, max: 3 },
  { key: "4-7", label: "4–7 repeticiones", min: 4, max: 7 },
  { key: "8-12", label: "8–12 repeticiones", min: 8, max: 12 },
  { key: "13+", label: "13 o más", min: 13, max: Infinity },
] as const;

/** Series efectivas por rango de repeticiones. */
export function repRangeDistribution(exercises: ExerciseDone[]): { key: string; label: string; sets: number }[] {
  const all = exercises.flatMap((e) => e.sets.filter(working));
  return REP_RANGES.map((r) => ({ key: r.key, label: r.label, sets: all.filter((s) => s.reps != null && s.reps >= r.min && s.reps <= r.max).length }));
}

/** 1RM estimado (Epley); solo hasta 12 repeticiones, donde la fórmula es razonable. */
export function estimated1rm(loadKg: number, reps: number): number | null {
  if (!(loadKg > 0) || !(reps > 0) || reps > 12) return null;
  return reps === 1 ? loadKg : loadKg * (1 + reps / 30);
}

export interface ExerciseBests {
  weightKg: number;
  e1rmKg: number;
  setVolumeKg: number;
}

export function exerciseBests(ex: Pick<ExerciseDone, "sets">): ExerciseBests {
  let weightKg = 0;
  let e1rmKg = 0;
  let setVolumeKg = 0;
  for (const s of ex.sets) {
    if (s.setType === "warmup") continue;
    if (s.loadKg) weightKg = Math.max(weightKg, s.loadKg);
    if (s.loadKg && s.reps) e1rmKg = Math.max(e1rmKg, estimated1rm(s.loadKg, s.reps) ?? 0);
    setVolumeKg = Math.max(setVolumeKg, s.volumeKg);
  }
  return { weightKg, e1rmKg: round1(e1rmKg), setVolumeKg };
}

export type RecordKind = "weight" | "e1rm" | "volume";
export interface StrengthRecord {
  kind: RecordKind;
  valueKg: number;
  previousKg: number;
}

/**
 * Récords de un ejercicio frente a lo mejor de las sesiones anteriores. Sin historial no hay
 * récords (la primera vez no cuenta).
 */
export function strengthRecords(current: ExerciseBests, previous: ExerciseBests | undefined): StrengthRecord[] {
  if (!previous) return [];
  const out: StrengthRecord[] = [];
  if (current.weightKg > previous.weightKg && previous.weightKg > 0) out.push({ kind: "weight", valueKg: current.weightKg, previousKg: previous.weightKg });
  if (current.e1rmKg > previous.e1rmKg && previous.e1rmKg > 0) out.push({ kind: "e1rm", valueKg: current.e1rmKg, previousKg: previous.e1rmKg });
  if (current.setVolumeKg > previous.setVolumeKg && previous.setVolumeKg > 0) out.push({ kind: "volume", valueKg: current.setVolumeKg, previousKg: previous.setVolumeKg });
  return out;
}

export function mergeBests(a: ExerciseBests | undefined, b: ExerciseBests): ExerciseBests {
  if (!a) return b;
  return { weightKg: Math.max(a.weightKg, b.weightKg), e1rmKg: Math.max(a.e1rmKg, b.e1rmKg), setVolumeKg: Math.max(a.setVolumeKg, b.setVolumeKg) };
}

export const RECORD_LABELS: Record<RecordKind, string> = { weight: "Peso", e1rm: "1RM est.", volume: "Volumen" };

/** Análisis completo que devuelve la API (`GET /api/workouts/:id/strength`). */
export interface StrengthAnalysis extends StrengthDone {
  exercises: (ExerciseDone & { records: StrengthRecord[] })[];
  muscles: MuscleShare[];
  repRanges: { key: string; label: string; sets: number }[];
  durationS: number | null;
  rpe: number | null;
  feel: number | null;
}

/** Texto de una serie hecha: «2 × 22 kg × 10», «100 kg × 6», «10 reps/lado», «45 s». */
export function describeDoneSet(s: DoneSet, ex: Pick<ExerciseDone, "perDumbbell" | "perSide">): string {
  const reps = s.reps != null ? `${s.reps}${ex.perSide ? "/lado" : ""}` : null;
  const time = s.durationS != null && s.reps == null ? `${Math.round(s.durationS)} s${ex.perSide ? "/lado" : ""}` : null;
  if (s.loadKg) {
    const kg = `${ex.perDumbbell ? "2 × " : ""}${String(s.loadKg).replace(".", ",")} kg`;
    return [kg, reps ?? time].filter(Boolean).join(" × ");
  }
  return reps ? `${reps} reps` : (time ?? "—");
}

// ── Historial de un ejercicio ─────────────────────────────────────────────────────────

export interface ExerciseSession {
  workoutId: string;
  date: string;
  title: string;
  /** result: series apuntadas; planned: se da por hecho lo planificado. */
  source: "result" | "planned";
  perDumbbell: boolean;
  perSide: boolean;
  sets: DoneSet[];
  volumeKg: number;
  reps: number;
  bests: ExerciseBests & { maxReps: number };
}

export interface ExerciseRecordEntry {
  valueKg: number;
  /** Repeticiones de la serie del récord (peso y 1RM) o máximas (reps). */
  reps?: number;
  date: string;
  workoutId: string;
}

export interface ExerciseHistory {
  /** De la más reciente a la más antigua. */
  sessions: ExerciseSession[];
  records: {
    weight: ExerciseRecordEntry | null;
    e1rm: ExerciseRecordEntry | null;
    setVolume: ExerciseRecordEntry | null;
    sessionVolume: ExerciseRecordEntry | null;
    maxReps: { reps: number; date: string; workoutId: string } | null;
  };
}

/** Sesiones hechas de un ejercicio (de entrenos de fuerza hechos) y sus mejores marcas. */
export function exerciseHistory(
  exerciseId: string,
  workouts: { id: string; date: string; title: string; strength: StrengthWorkout | null; strengthResult?: StrengthResult | null }[],
): ExerciseHistory {
  const sessions: ExerciseSession[] = [];
  for (const w of workouts) {
    if (!w.strength?.blocks?.length) continue;
    if (!performedStrength(w.strength, w.strengthResult).blocks.some((b) => b.exercises.some((e) => e.exerciseId === exerciseId))) continue;
    const done = strengthDone(w.strength, w.strengthResult);
    const mine = done.exercises.filter((e) => e.exerciseId === exerciseId);
    if (!mine.length) continue;
    const sets = mine.flatMap((e) => e.sets);
    const bests = exerciseBests({ sets });
    sessions.push({
      workoutId: w.id,
      date: w.date,
      title: w.title,
      source: done.source,
      perDumbbell: mine[0]!.perDumbbell,
      perSide: mine[0]!.perSide,
      sets,
      volumeKg: mine.reduce((a, e) => a + e.volumeKg, 0),
      reps: mine.reduce((a, e) => a + e.reps, 0),
      bests: { ...bests, maxReps: Math.max(0, ...sets.filter(working).map((s) => s.reps ?? 0)) },
    });
  }
  sessions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  // Récords: el primero (más antiguo) que alcanza el máximo.
  const chrono = [...sessions].reverse();
  const best = (pick: (s: ExerciseSession) => number, reps?: (s: ExerciseSession) => number | undefined): ExerciseRecordEntry | null => {
    let out: ExerciseRecordEntry | null = null;
    for (const s of chrono) {
      const v = pick(s);
      if (v > 0 && (!out || v > out.valueKg)) out = { valueKg: v, date: s.date, workoutId: s.workoutId, ...(reps ? { reps: reps(s) } : {}) };
    }
    return out;
  };
  const repsAt = (s: ExerciseSession, kg: number) => Math.max(0, ...s.sets.filter((x) => working(x) && x.loadKg === kg).map((x) => x.reps ?? 0)) || undefined;
  let maxReps: ExerciseHistory["records"]["maxReps"] = null;
  for (const s of chrono) if (s.bests.maxReps > 0 && (!maxReps || s.bests.maxReps > maxReps.reps)) maxReps = { reps: s.bests.maxReps, date: s.date, workoutId: s.workoutId };
  return {
    sessions,
    records: {
      weight: best((s) => s.bests.weightKg, (s) => repsAt(s, s.bests.weightKg)),
      e1rm: best((s) => s.bests.e1rmKg),
      setVolume: best((s) => s.bests.setVolumeKg),
      sessionVolume: best((s) => s.volumeKg),
      maxReps,
    },
  };
}
