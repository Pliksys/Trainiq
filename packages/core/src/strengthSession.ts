import { estimated1rm } from "./strengthStats.js";
import type { StrengthBlock, StrengthResult, StrengthSet, StrengthWorkout } from "./strength.js";

/**
 * Sesión de fuerza en curso (modo «Iniciar entrenamiento»): la estructura planificada que se
 * puede cambiar sobre la marcha (añadir o quitar series y ejercicios, ordenar, hacer
 * superseries) con lo apuntado en cada serie. Al terminar se convierte en `StrengthResult`.
 * Todas las funciones son puras: devuelven una sesión nueva.
 */

export interface LiveSet {
  /** Clave estable para la interfaz. */
  key: string;
  /** Lo planificado (o, en una serie añadida, la copia de la anterior). */
  set: StrengthSet;
  done: boolean;
  reps: number | null;
  loadKg: number | null;
  durationS: number | null;
  /** Segundo del entreno (sin pausas) en que se marcó. */
  atS?: number | null;
}

export interface LiveExercise {
  key: string;
  exerciseId: string;
  name: string;
  notes?: string;
  perDumbbell?: boolean;
  perSide?: boolean;
  /** Añadido durante la sesión (no estaba planificado). */
  added?: boolean;
  sets: LiveSet[];
}

export interface LiveBlock {
  key: string;
  /** single: un ejercicio; superset/circuit: se alternan por rondas (ronda r = serie r de cada uno). */
  type: StrengthBlock["type"];
  name?: string;
  restBetweenRoundsS?: number;
  exercises: LiveExercise[];
}

export interface LiveSession {
  blocks: LiveBlock[];
  /** La estructura ya no es la planificada (se guarda con lo hecho). */
  changed: boolean;
}

/** Posición de una serie en la sesión. */
export interface LivePos {
  b: number;
  e: number;
  s: number;
}

export interface LiveStep extends LivePos {
  /** Descanso tras esta serie (s). */
  restAfterS: number;
}

const DEFAULT_REST_S = 60;
let seq = 0;
// Únicas también entre sesiones (la app guarda el entreno en curso y lo recupera).
const run = Math.random().toString(36).slice(2, 7);
const newKey = (p: string) => `${p}${run}${(++seq).toString(36)}`;

const plannedKg = (set: StrengthSet) => (set.load?.type === "kg" ? set.load.value : null);

function liveSet(set: StrengthSet): LiveSet {
  return { key: newKey("s"), set, done: false, reps: set.reps ?? null, loadKg: plannedKg(set), durationS: set.durationS ?? null };
}

/** Sesión a partir de lo planificado. En superseries, cada ejercicio tiene una serie por ronda. */
export function liveFromPlan(workout: StrengthWorkout): LiveSession {
  return {
    changed: false,
    blocks: workout.blocks.map((block) => {
      const grouped = block.type !== "single";
      const rounds = grouped ? (block.rounds ?? Math.max(...block.exercises.map((e) => e.sets.length))) : 0;
      return {
        key: newKey("b"),
        type: block.type,
        ...(block.name ? { name: block.name } : {}),
        ...(block.restBetweenRoundsS != null ? { restBetweenRoundsS: block.restBetweenRoundsS } : {}),
        exercises: block.exercises.map((ex) => ({
          key: newKey("e"),
          exerciseId: ex.exerciseId,
          name: ex.name ?? ex.exerciseId,
          ...(ex.notes ? { notes: ex.notes } : {}),
          ...(ex.perDumbbell ? { perDumbbell: true } : {}),
          ...(ex.perSide ? { perSide: true } : {}),
          sets: grouped
            ? Array.from({ length: rounds }, (_, r) => liveSet(ex.sets[Math.min(r, ex.sets.length - 1)]!))
            : ex.sets.map(liveSet),
        })),
      };
    }),
  };
}

/** Si el bloque agrupa varios ejercicios (superserie o circuito). */
export const isGrouped = (b: LiveBlock) => b.exercises.length > 1;

/**
 * Orden en que se hacen las series: en un bloque de un ejercicio, todas seguidas; en una
 * superserie, ronda a ronda (el que tenga menos series se salta en las últimas rondas).
 */
export function liveOrder(session: LiveSession): LiveStep[] {
  const out: LiveStep[] = [];
  session.blocks.forEach((block, b) => {
    if (!isGrouped(block)) {
      block.exercises.forEach((ex, e) => ex.sets.forEach((set, s) => out.push({ b, e, s, restAfterS: set.set.restS ?? DEFAULT_REST_S })));
      return;
    }
    const rounds = Math.max(...block.exercises.map((x) => x.sets.length));
    for (let r = 0; r < rounds; r++) {
      const inRound = block.exercises.map((ex, e) => ({ ex, e })).filter(({ ex }) => r < ex.sets.length);
      inRound.forEach(({ ex, e }, i) => {
        const last = i === inRound.length - 1;
        out.push({ b, e, s: r, restAfterS: last ? (block.restBetweenRoundsS ?? DEFAULT_REST_S) : (ex.sets[r]!.set.restS ?? 0) });
      });
    }
  });
  if (out.length) out[out.length - 1]!.restAfterS = 0;
  return out;
}

export const liveSetAt = (session: LiveSession, p: LivePos): LiveSet | undefined => session.blocks[p.b]?.exercises[p.e]?.sets[p.s];

/** La primera serie sin hacer, en el orden de la sesión. */
export function nextPending(session: LiveSession): LiveStep | null {
  return liveOrder(session).find((p) => !liveSetAt(session, p)!.done) ?? null;
}

/** Series hechas y totales. */
export function liveCounts(session: LiveSession): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const b of session.blocks) for (const e of b.exercises) for (const s of e.sets) {
    total++;
    if (s.done) done++;
  }
  return { done, total };
}

/** Volumen hecho (kg × reps, ×2 por mancuerna y ×2 por lado). */
export function liveVolume(session: LiveSession): number {
  let v = 0;
  for (const b of session.blocks) for (const e of b.exercises) {
    const f = (e.perDumbbell ? 2 : 1) * (e.perSide ? 2 : 1);
    for (const s of e.sets) if (s.done && s.reps && s.loadKg) v += s.reps * s.loadKg * f;
  }
  return Math.round(v);
}

// ── Cambios ─────────────────────────────────────────────────────────────────────

const mapEx = (session: LiveSession, b: number, e: number, fn: (ex: LiveExercise) => LiveExercise): LiveSession => ({
  changed: session.changed,
  blocks: session.blocks.map((block, bi) => (bi !== b ? block : { ...block, exercises: block.exercises.map((ex, ei) => (ei !== e ? ex : fn(ex))) })),
});

/** Cambia lo apuntado en una serie (no cambia la estructura). */
export function updateLiveSet(session: LiveSession, p: LivePos, patch: Partial<Pick<LiveSet, "done" | "reps" | "loadKg" | "durationS" | "atS">>): LiveSession {
  return mapEx(session, p.b, p.e, (ex) => ({ ...ex, sets: ex.sets.map((s, si) => (si === p.s ? { ...s, ...patch } : s)) }));
}

/** El peso de la última serie de trabajo ya hecha del ejercicio, para proponerlo en la siguiente. */
export function carriedLoadKg(ex: LiveExercise, s: number): number | null {
  if (ex.sets[s]?.set.setType === "warmup") return null;
  return ex.sets.slice(0, s).filter((x) => x.done && x.loadKg != null && x.set.setType !== "warmup").at(-1)?.loadKg ?? null;
}

/** Quita ejercicios y bloques vacíos; un bloque con un solo ejercicio deja de ser superserie. */
function tidy(blocks: LiveBlock[]): LiveSession {
  return {
    changed: true,
    blocks: blocks
      .map((b) => ({ ...b, exercises: b.exercises.filter((e) => e.sets.length) }))
      .filter((b) => b.exercises.length)
      .map((b) => (b.exercises.length === 1 && b.type !== "single" ? { ...b, type: "single" as const } : b)),
  };
}

/** Añade una serie al final del ejercicio, copia de la última (con lo apuntado en ella). */
export function addLiveSet(session: LiveSession, b: number, e: number): LiveSession {
  const next = mapEx(session, b, e, (ex) => {
    const last = ex.sets[ex.sets.length - 1];
    const set: StrengthSet = last ? { ...last.set, setType: last.set.setType === "warmup" ? "working" : last.set.setType } : { setType: "working", reps: 10 };
    const copy = liveSet(set);
    if (last) Object.assign(copy, { reps: last.reps, loadKg: last.loadKg, durationS: last.durationS });
    return { ...ex, sets: [...ex.sets, copy] };
  });
  return { ...next, changed: true };
}

export function removeLiveSet(session: LiveSession, p: LivePos): LiveSession {
  return tidy(mapEx(session, p.b, p.e, (ex) => ({ ...ex, sets: ex.sets.filter((_, si) => si !== p.s) })).blocks);
}

export function removeLiveExercise(session: LiveSession, b: number, e: number): LiveSession {
  return tidy(session.blocks.map((block, bi) => (bi !== b ? block : { ...block, exercises: block.exercises.filter((_, ei) => ei !== e) })));
}

export interface NewExercise {
  exerciseId: string;
  name: string;
  perDumbbell?: boolean;
  perSide?: boolean;
  /** Se mide por tiempo (plancha, estiramientos): series de 30 s. */
  timed?: boolean;
}

export type AddWhere = { kind: "end" } | { kind: "after"; b: number } | { kind: "superset"; b: number };

const DEFAULT_NEW_SETS = 3;

function newExercise(n: NewExercise, sets: number): LiveExercise {
  const set: StrengthSet = n.timed ? { setType: "working", durationS: 30 } : { setType: "working", reps: 10 };
  return {
    key: newKey("e"),
    exerciseId: n.exerciseId,
    name: n.name,
    ...(n.perDumbbell ? { perDumbbell: true } : {}),
    ...(n.perSide ? { perSide: true } : {}),
    added: true,
    sets: Array.from({ length: sets }, () => liveSet(set)),
  };
}

/**
 * Añade ejercicios: al final, después de un bloque o en superserie con un bloque (que pasa a
 * superserie; los nuevos llevan tantas series como rondas tenga).
 */
export function addLiveExercises(session: LiveSession, list: NewExercise[], where: AddWhere): LiveSession {
  if (!list.length) return session;
  const blocks = [...session.blocks];
  if (where.kind === "superset" && blocks[where.b]) {
    const target = blocks[where.b]!;
    const rounds = Math.max(...target.exercises.map((e) => e.sets.length));
    blocks[where.b] = { ...target, type: target.type === "single" ? "superset" : target.type, exercises: [...target.exercises, ...list.map((n) => newExercise(n, rounds))] };
    return tidy(blocks);
  }
  const fresh: LiveBlock[] = list.map((n) => ({ key: newKey("b"), type: "single", exercises: [newExercise(n, DEFAULT_NEW_SETS)] }));
  const at = where.kind === "after" ? Math.min(where.b + 1, blocks.length) : blocks.length;
  blocks.splice(at, 0, ...fresh);
  return tidy(blocks);
}

/** Mueve un bloque (un ejercicio o una superserie entera) a otra posición. */
export function moveLiveBlock(session: LiveSession, from: number, to: number): LiveSession {
  if (from === to || !session.blocks[from]) return session;
  const blocks = [...session.blocks];
  const [moved] = blocks.splice(from, 1);
  blocks.splice(Math.max(0, Math.min(to, blocks.length)), 0, moved!);
  return tidy(blocks);
}

/**
 * Une el bloque `from` con `into` en una superserie (en el sitio de `into`). Los ejercicios
 * con menos series que rondas no se rellenan: se saltan en las últimas rondas.
 */
export function mergeLiveBlocks(session: LiveSession, from: number, into: number): LiveSession {
  if (from === into || !session.blocks[from] || !session.blocks[into]) return session;
  const src = session.blocks[from]!;
  const blocks = session.blocks.map((b, i) =>
    i === into ? { ...b, type: b.type === "single" ? ("superset" as const) : b.type, exercises: [...b.exercises, ...src.exercises] } : b,
  );
  blocks.splice(from, 1);
  return tidy(blocks);
}

/** Deshace una superserie: cada ejercicio vuelve a su propio bloque, en el mismo orden. */
export function splitLiveBlock(session: LiveSession, b: number): LiveSession {
  const block = session.blocks[b];
  if (!block || !isGrouped(block)) return session;
  const parts: LiveBlock[] = block.exercises.map((ex, i) => ({ key: i === 0 ? block.key : newKey("b"), type: "single", exercises: [ex] }));
  const blocks = [...session.blocks];
  blocks.splice(b, 1, ...parts);
  return tidy(blocks);
}

// ── Récords en directo ──────────────────────────────────────────────────────────

/** Si una serie supera el récord de peso o de 1RM estimado del ejercicio (sin calentamientos). */
export function isLivePr(set: Pick<LiveSet, "set" | "reps" | "loadKg">, records: { weightKg?: number | null; e1rmKg?: number | null } | null | undefined): boolean {
  if (!records || set.set.setType === "warmup" || !set.loadKg) return false;
  if (records.weightKg && set.loadKg > records.weightKg) return true;
  const e1rm = set.reps ? estimated1rm(set.loadKg, set.reps) : null;
  return !!(records.e1rmKg && e1rm && e1rm > records.e1rmKg + 0.05);
}

// ── Guardar ─────────────────────────────────────────────────────────────────────

/** La estructura de la sesión como entreno de fuerza (para guardarla con lo hecho). */
export function liveToWorkout(session: LiveSession): StrengthWorkout {
  return {
    blocks: session.blocks.map((b) => ({
      type: isGrouped(b) ? (b.type === "single" ? "superset" : b.type) : "single",
      ...(b.name ? { name: b.name } : {}),
      ...(isGrouped(b) && b.restBetweenRoundsS != null ? { restBetweenRoundsS: b.restBetweenRoundsS } : {}),
      exercises: b.exercises.map((e) => ({
        exerciseId: e.exerciseId,
        name: e.name,
        ...(e.notes ? { notes: e.notes } : {}),
        ...(e.perDumbbell ? { perDumbbell: true } : {}),
        ...(e.perSide ? { perSide: true } : {}),
        sets: e.sets.map((s) => s.set),
      })),
    })),
  };
}

/**
 * Lo hecho: una entrada por serie (índices de la sesión) y, si la estructura cambió, la
 * estructura con la que se hizo.
 */
export function liveToResult(session: LiveSession, meta: { startedAt: string; finishedAt: string; durationS: number }): StrengthResult {
  const sets: StrengthResult["sets"] = [];
  session.blocks.forEach((b, blockIdx) =>
    b.exercises.forEach((e, exIdx) =>
      e.sets.forEach((s, setIdx) =>
        sets.push(
          s.done
            ? { blockIdx, exIdx, setIdx, done: true, reps: s.reps, loadKg: s.loadKg, durationS: s.durationS, ...(s.atS != null ? { atS: s.atS } : {}) }
            : { blockIdx, exIdx, setIdx, done: false },
        ),
      ),
    ),
  );
  return { ...meta, ...(session.changed ? { workout: liveToWorkout(session) } : {}), sets };
}
