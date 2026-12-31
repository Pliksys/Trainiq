import { z } from "zod";
import { Sport } from "./sports.js";
import { StrengthWorkout, type StrengthExerciseEntry } from "./strength.js";
import { StepKind, TargetUnit, WorkoutStructure } from "./structure.js";

/**
 * Coach › Planificar: lo que pide el atleta, el formato en que responde la IA (JSON con
 * salida estructurada) y su conversión a entrenos de Trainiq.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const PlanRequest = z.object({
  /** Lunes de la semana a planificar (por defecto, la que viene). */
  weekStart: isoDate.optional(),
  /** Minutos disponibles por día: 0 = descanso, null = sin límite. Los días que falten, sin límite. */
  availability: z.array(z.object({ date: isoDate, minutes: z.number().int().min(0).max(720).nullable() })).max(7).optional(),
  /** Indicaciones libres para el coach. */
  note: z.string().max(2000).optional(),
  /**
   * true (por defecto): lo ya planificado solo cambia con lo que la propuesta marque (quitar o
   * sustituir, uno a uno); false: se quita todo lo pendiente de la semana al aplicar.
   */
  respectExisting: z.boolean().default(true),
  /** Antiguo: fuerza y movilidad ahora van en `sports` ("strength", "mobility"). */
  includeStrength: z.boolean().optional(),
  /** Deportes que se planifican (por defecto, los del tipo de atleta), fuerza y movilidad incluidas. */
  sports: z.array(Sport).max(12).optional(),
  /**
   * Esperar a que la entrenadora publique la semana en TrainerPlan: la propuesta queda en
   * `waiting` y se prepara sola en cuanto llegan sus entrenos. Si ya están, se prepara ya.
   */
  waitForTrainerplan: z.boolean().optional(),
});
export type PlanRequest = z.infer<typeof PlanRequest>;

/** Deportes que se ofrecen al planificar (fuerza y movilidad, con el constructor de fuerza). */
export const PLAN_SPORTS = ["run", "bike", "swim", "strength", "mobility"] as const;

/** Deportes por defecto según el tipo de atleta (una corredora no recibe bici ni natación). */
export function defaultPlanSports(athleteType: string | null | undefined): Sport[] {
  const extra: Sport[] = ["strength", "mobility"];
  switch (athleteType) {
    case "runner":
      return ["run", ...extra];
    case "cyclist":
      return ["bike", ...extra];
    case "swimmer":
      return ["swim", ...extra];
    case "duathlete":
      return ["run", "bike", ...extra];
    default:
      return ["run", "bike", "swim", ...extra];
  }
}

/** Deportes pedidos, con lo antiguo (`includeStrength`) traducido. */
export function requestedSports(req: Pick<PlanRequest, "sports" | "includeStrength">, athleteType: string | null | undefined): Sport[] {
  let sports = req.sports?.length ? [...req.sports] : defaultPlanSports(athleteType);
  if (req.includeStrength === false) sports = sports.filter((s) => s !== "strength" && s !== "mobility");
  if (req.includeStrength === true && !req.sports?.some((s) => s === "strength" || s === "mobility")) sports.push("strength", "mobility");
  return [...new Set(sports)];
}

/** Semana ISO de una fecha: «2026-S51». */
export function isoWeekLabel(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3); // jueves de esa semana
  const year = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((d.getTime() - jan4.getTime()) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${year}-S${String(week).padStart(2, "0")}`;
}

export const PlanApply = z.object({
  /** Índices de los entrenos de la propuesta que se aplican. */
  indexes: z.array(z.number().int().min(0).max(50)).max(50),
  /** Índices de lo ya planificado que se quita (de `removals`). Sin él, todo lo propuesto. */
  removals: z.array(z.number().int().min(0).max(50)).max(50).optional(),
  /** Guardar en el cerebro (cierre de la semana pasada, bloque actual y log; con GitHub, un PR). */
  saveToCerebro: z.boolean().optional(),
});
export type PlanApply = z.infer<typeof PlanApply>;

/** Ajustar una propuesta pendiente: lo que el atleta le dice al coach. */
export const PlanRevise = z.object({ message: z.string().trim().min(2).max(4000) });
export type PlanRevise = z.infer<typeof PlanRevise>;

/** Entreno propuesto, ya en formato de Trainiq. */
export interface PlanWorkout {
  date: string;
  sport: Sport;
  title: string;
  description: string;
  structure: WorkoutStructure | null;
  /** Fuerza y movilidad: con el constructor (ejercicios del catálogo). */
  strength?: StrengthWorkout | null;
  /** Entreno ya planificado al que sustituye (se modifica en su sitio al aplicar). */
  replaces?: { id: string; title: string } | null;
  plannedDurationS: number | null;
  plannedDistanceM: number | null;
  plannedTss: number | null;
}

/** Entreno ya planificado que la propuesta quita (p. ej. una sesión de la entrenadora). */
export interface PlanRemoval {
  workoutId: string;
  date: string;
  sport: Sport;
  title: string;
  reason: string;
}

export interface PlanContent {
  title: string;
  /** Por qué esta semana (Markdown sencillo). */
  summary: string;
  /** Cierre de la semana anterior o en curso (Markdown sencillo). */
  review?: string;
  /** Respuesta del coach a lo que pidió o preguntó el atleta al ajustar. */
  reply?: string;
  /** Antiguo (propuestas de antes de la 0.26): archivo de la semana planificada. */
  weekFile?: string;
  /** Lo que se escribe en el cerebro al aplicar. */
  files?: PlanCerebroFiles | null;
  /** Resultado de guardar en el cerebro al aplicar (o la ruta, en las antiguas). */
  cerebro?: { path: string; kind?: "github" | "trainiq"; saved?: boolean; prUrl?: string | null; error?: string | null; written?: string[] } | null;
  workouts: PlanWorkout[];
  /** Lo ya planificado que la propuesta quita. */
  removals?: PlanRemoval[];
  /** La respuesta de la IA tal cual (para ajustarla con Claude por el conector). */
  raw?: AiPlan;
  totals: { tss: number; durationS: number };
  /** Forma prevista al final de la semana o el día del evento de la semana. */
  formAt: { date: string; ctl: number; atl: number; tsb: number; event?: string | null } | null;
}

/** Archivos del cerebro que se escriben al aplicar (con el formato de los que ya tiene). */
export interface PlanCerebroFiles {
  /** Cierre de la semana anterior: operaciones/semanas/AAAA-Sww.md (no se pisa si ya existe). */
  weekReview: { path: string; content: string } | null;
  /** Nuevo operaciones/bloques/bloque_actual.md con la semana planificada. */
  block: { path: string; content: string } | null;
  /** Dónde se archiva el bloque actual anterior (operaciones/bloques/AAAA-Sww_tema.md). */
  archivePath: string | null;
  /** Entrada para log.md (arriba del todo, con su formato). */
  logEntry: string | null;
}

/** Lo que se escribe donde el bloque dice el estado: se sustituye al aplicar. */
export const PLAN_STATUS_MARK = "{{ESTADO}}";

// ── Lo que devuelve la IA ──────────────────────────────────────────────────────────────

const nullable = (t: object) => ({ anyOf: [t, { type: "null" }] });
const STEP_PROPS = {
  kind: { type: "string", enum: StepKind.options },
  name: { type: "string" },
  durationSec: nullable({ type: "number" }),
  distanceM: nullable({ type: "number" }),
  targetMetric: nullable({ type: "string", enum: ["power", "heart_rate", "pace", "cadence", "rpe"] }),
  targetUnit: nullable({ type: "string", enum: TargetUnit.options }),
  low: nullable({ type: "number" }),
  high: nullable({ type: "number" }),
};
const STEP = { type: "object", properties: STEP_PROPS, required: Object.keys(STEP_PROPS), additionalProperties: false };
const ITEM_PROPS = {
  ...STEP_PROPS,
  /** 1 = paso suelto; >1 = bloque que repite `steps`. */
  repeat: { type: "integer" },
  steps: { type: "array", items: STEP },
};

// Fuerza y movilidad en plano (una fila por ejercicio, las series en texto): los objetos
// anidados hacían la gramática de la salida estructurada demasiado grande.
const EXERCISE = {
  type: "object",
  properties: { exerciseId: { type: "string" }, sets: { type: "string" }, notes: { type: "string" }, group: { type: "string" } },
  required: ["exerciseId", "sets", "notes", "group"],
  additionalProperties: false,
};

/** Esquema JSON de la respuesta de la IA (salida estructurada). */
export const PLAN_AI_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    reply: { type: "string" },
    review: { type: "string" },
    weekReview: { type: "string" },
    blockFile: { type: "string" },
    archiveSlug: { type: "string" },
    logEntry: { type: "string" },
    removals: {
      type: "array",
      items: { type: "object", properties: { workoutId: { type: "string" }, reason: { type: "string" } }, required: ["workoutId", "reason"], additionalProperties: false },
    },
    workouts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string" },
          sport: { type: "string", enum: Sport.options },
          title: { type: "string" },
          description: { type: "string" },
          durationMin: { type: "number" },
          distanceKm: nullable({ type: "number" }),
          tss: { type: "number" },
          primaryMetric: nullable({ type: "string", enum: ["power", "heart_rate", "pace", "rpe"] }),
          items: { type: "array", items: { type: "object", properties: ITEM_PROPS, required: Object.keys(ITEM_PROPS), additionalProperties: false } },
          // Sin uniones: exercises vacío = no es de fuerza; replacesId "" = no sustituye nada.
          exercises: { type: "array", items: EXERCISE },
          replacesId: { type: "string" },
        },
        required: ["date", "sport", "title", "description", "durationMin", "distanceKm", "tss", "primaryMetric", "items", "exercises", "replacesId"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "summary", "reply", "review", "weekReview", "blockFile", "archiveSlug", "logEntry", "removals", "workouts"],
  additionalProperties: false,
} as const;

interface AiStep {
  kind: string;
  name: string;
  durationSec: number | null;
  distanceM: number | null;
  targetMetric: string | null;
  targetUnit: string | null;
  low: number | null;
  high: number | null;
}
interface AiItem extends AiStep {
  repeat: number;
  steps: AiStep[];
}
/**
 * Un ejercicio de fuerza o movilidad tal como lo escribe la IA. `sets`: «3x10 @16kg rir2
 * desc90», «2x45s», o serie a serie separadas por comas («10@16kg, 10@16kg, 8@18kg»).
 * `group`: misma letra en ejercicios seguidos = superserie (o circuito si son 4 o más).
 */
export interface AiExercise {
  exerciseId: string;
  sets: string;
  notes?: string;
  group?: string;
}
export interface AiPlanWorkout {
  date: string;
  sport: string;
  title: string;
  description: string;
  durationMin: number;
  distanceKm: number | null;
  tss: number;
  primaryMetric: string | null;
  items: AiItem[];
  exercises?: AiExercise[] | null;
  replacesId?: string | null;
}
export interface AiPlan {
  title: string;
  summary: string;
  reply?: string;
  review?: string;
  /** Antiguo. */
  weekFile?: string;
  weekReview?: string;
  blockFile?: string;
  archiveSlug?: string;
  logEntry?: string;
  removals?: { workoutId: string; reason: string }[];
  workouts: AiPlanWorkout[];
}

function step(s: AiStep) {
  const duration = s.durationSec && s.durationSec > 0 ? { type: "time" as const, seconds: Math.round(s.durationSec) } : s.distanceM && s.distanceM > 0 ? { type: "distance" as const, meters: Math.round(s.distanceM) } : { type: "open" as const };
  const target =
    s.targetMetric && s.targetUnit && s.low != null && s.high != null && s.targetMetric !== "cadence"
      ? { metric: s.targetMetric, unit: s.targetUnit, low: Math.min(s.low, s.high), high: Math.max(s.low, s.high) }
      : undefined;
  return { type: "step" as const, kind: s.kind, ...(s.name ? { name: s.name.slice(0, 200) } : {}), duration, ...(target ? { target } : {}) };
}

/** Estructura de Trainiq a partir de los pasos de la IA (null si no hay o no es válida). */
export function structureFromAi(w: Pick<AiPlanWorkout, "sport" | "primaryMetric" | "items">): WorkoutStructure | null {
  if (w.sport === "strength" || w.sport === "mobility" || !w.items.length) return null;
  const items: unknown[] = w.items.map((it): unknown =>
    it.repeat > 1 && it.steps.length ? { type: "repeat", count: Math.min(100, Math.round(it.repeat)), steps: it.steps.map(step) } : step(it),
  );
  const parsed = WorkoutStructure.safeParse({ primaryMetric: w.primaryMetric ?? "rpe", items });
  return parsed.success && parsed.data.items.length ? parsed.data : null;
}

/** Series en texto («3x10 @16kg rir2 desc90», «2x45s», «10@16kg, 8@18kg») → series del constructor. */
export function parseSets(text: string): StrengthWorkout["blocks"][number]["exercises"][number]["sets"] {
  const out: StrengthWorkout["blocks"][number]["exercises"][number]["sets"] = [];
  for (const raw of (text ?? "").split(/[,;]/)) {
    let part = raw.trim().toLowerCase();
    if (!part) continue;
    let count = 1;
    const m = /^(\d+)\s*[x×]\s*(.+)$/.exec(part);
    if (m) {
      count = Math.min(20, Number(m[1]));
      part = m[2]!;
    }
    const what = /^(\d+(?:[.,]\d+)?)\s*(s|seg|"|'')?/.exec(part);
    if (!what) continue;
    const n = Number(what[1]!.replace(",", "."));
    const seconds = !!what[2];
    const kg = /@\s*(\d+(?:[.,]\d+)?)\s*kg/.exec(part);
    const rir = /rir\s*(\d+)/.exec(part);
    const rest = /desc(?:anso)?\s*(\d+)/.exec(part);
    if (!(n > 0)) continue;
    const set = {
      setType: "working" as const,
      ...(seconds ? { durationS: Math.round(n) } : { reps: Math.round(n) }),
      ...(kg ? { load: { type: "kg" as const, value: Number(kg[1]!.replace(",", ".")) } } : rir ? { load: { type: "rir" as const, value: Math.min(10, Number(rir[1])) } } : {}),
      ...(rest ? { restS: Number(rest[1]) } : {}),
    };
    for (let i = 0; i < count && out.length < 20; i++) out.push({ ...set });
  }
  return out;
}

/**
 * Fuerza de la IA → entreno del constructor. Solo ejercicios que existen (catálogo y propios
 * del atleta: `exercises`, id → nombre); null si no queda ninguno.
 */
export function strengthFromAi(
  raw: AiExercise[] | null | undefined,
  exercises: Map<string, string>,
  defaults?: Map<string, Pick<StrengthExerciseEntry, "perDumbbell" | "perSide">>,
): StrengthWorkout | null {
  if (!raw?.length) return null;
  const blocks: StrengthWorkout["blocks"] = [];
  let group: { key: string; entries: StrengthWorkout["blocks"][number]["exercises"] } | null = null;
  const flush = () => {
    if (!group) return;
    const type = group.entries.length === 1 ? "single" : group.entries.length >= 4 ? "circuit" : "superset";
    blocks.push({ type, exercises: group.entries });
    group = null;
  };
  for (const e of raw) {
    const name = exercises.get(e.exerciseId);
    const sets = parseSets(e.sets);
    if (!name || !sets.length) continue;
    const entry = { exerciseId: e.exerciseId, name, ...(e.notes ? { notes: e.notes.slice(0, 2000) } : {}), ...defaults?.get(e.exerciseId), sets };
    const key = (e.group ?? "").trim().toUpperCase();
    if (key && group && group.key === key) {
      group.entries.push(entry);
      continue;
    }
    flush();
    if (key) group = { key, entries: [entry] };
    else blocks.push({ type: "single", exercises: [entry] });
  }
  flush();
  const parsed = StrengthWorkout.safeParse({ blocks });
  return parsed.success && parsed.data.blocks.length ? parsed.data : null;
}

export interface PlanBuildOptions {
  /** Ejercicios disponibles (id → nombre) para fuerza y movilidad. */
  exercises?: Map<string, string>;
  /** Cómo se apunta cada ejercicio (kg por mancuerna, repeticiones por lado), por id. */
  exerciseDefaults?: Map<string, Pick<StrengthExerciseEntry, "perDumbbell" | "perSide">>;
  /** Lo ya planificado de la semana que se puede sustituir o quitar (id → entreno). */
  existing?: Map<string, { date: string; sport: Sport; title: string }>;
}

/** Entrenos de la IA → entrenos de Trainiq, descartando los que no son de la semana. */
export function planWorkoutsFromAi(raw: AiPlan, weekStart: string, weekEnd: string, opts: PlanBuildOptions = {}): PlanWorkout[] {
  const out: PlanWorkout[] = [];
  const replaced = new Set<string>();
  for (const w of raw.workouts) {
    const parsedSport = Sport.safeParse(w.sport);
    if (!parsedSport.success || !/^\d{4}-\d{2}-\d{2}$/.test(w.date) || w.date < weekStart || w.date > weekEnd) continue;
    // Fuerza y movilidad van con el constructor de fuerza (deporte «strength»).
    const gym = parsedSport.data === "strength" || parsedSport.data === "mobility";
    const strength = gym ? strengthFromAi(w.exercises, opts.exercises ?? new Map(), opts.exerciseDefaults) : null;
    const sport = gym && strength ? "strength" : parsedSport.data;
    const prev = w.replacesId ? opts.existing?.get(w.replacesId) : undefined;
    const replaces = prev && w.replacesId && !replaced.has(w.replacesId) ? { id: w.replacesId, title: prev.title } : null;
    if (replaces) replaced.add(replaces.id);
    out.push({
      date: w.date,
      sport,
      title: (w.title || "Entreno").slice(0, 200),
      description: (w.description ?? "").slice(0, 10_000),
      structure: gym ? null : structureFromAi({ sport, primaryMetric: w.primaryMetric, items: w.items ?? [] }),
      strength,
      replaces,
      plannedDurationS: w.durationMin > 0 ? Math.round(w.durationMin * 60) : null,
      plannedDistanceM: w.distanceKm && w.distanceKm > 0 ? Math.round(w.distanceKm * 1000) : null,
      plannedTss: w.tss > 0 ? Math.round(w.tss) : null,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Lo que la IA quita de lo ya planificado (solo entrenos que existen y no se sustituyen). */
export function planRemovalsFromAi(raw: AiPlan, existing: Map<string, { date: string; sport: Sport; title: string }>, replaced: Set<string>): PlanRemoval[] {
  const out: PlanRemoval[] = [];
  const seen = new Set<string>();
  for (const r of raw.removals ?? []) {
    const w = existing.get(r.workoutId);
    if (!w || seen.has(r.workoutId) || replaced.has(r.workoutId)) continue;
    seen.add(r.workoutId);
    out.push({ workoutId: r.workoutId, date: w.date, sport: w.sport, title: w.title, reason: (r.reason ?? "").slice(0, 500) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Inserta una entrada en log.md arriba del todo: antes de la primera entrada «## [AAAA-MM-DD]», sin contar
 * lo que haya dentro de bloques de código (la plantilla del formato). Sin entradas, detrás de la plantilla
 * o de la cabecera; sin ninguna de las dos, al final. Sin archivo (o vacío), lo crea. Conserva CRLF.
 */
export function insertLogEntry(log: string | null, entry: string): string {
  const e = entry.trim();
  if (!e) return log ?? "";
  if (!log?.trim()) return `# Log\n\n${e}\n`;
  const eol = log.includes("\r\n") ? "\r\n" : "\n";
  const lines = log.split(/\r?\n/);

  let fence: string | null = null; // marca que abrió el bloque de código actual
  let inTemplate = false; // el bloque actual contiene un ejemplo de entrada
  let entryAt = -1;
  let templateEnd = -1;
  let headerAt = -1;
  let headerEnd = -1;
  for (const [i, line] of lines.entries()) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) {
        fence = null;
        if (inTemplate && templateEnd < 0) templateEnd = i + 1;
      } else if (/^\s*## \[/.test(line)) inTemplate = true;
      continue;
    }
    const open = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1];
    if (open) {
      fence = open;
      inTemplate = false;
    } else if (/^## \[\d{4}-\d{2}-\d{2}\]/.test(line)) {
      entryAt = i;
      break;
    } else if (headerAt < 0 && /^# /.test(line)) headerAt = i;
    else if (headerAt >= 0 && headerEnd < 0 && /^#{1,6} /.test(line)) headerEnd = i;
  }

  const at = [entryAt, templateEnd, headerEnd].find((i) => i >= 0) ?? lines.length;
  const before = lines.slice(0, at);
  const after = lines.slice(at);
  // Al final del archivo sobran las líneas en blanco; en medio, el resto no se toca.
  if (after.every((l) => !l.trim())) {
    while (before.length && !before.at(-1)!.trim()) before.pop();
    after.length = 0;
  }
  return [
    ...before,
    ...(before.length && before.at(-1)!.trim() ? [""] : []),
    ...e.split(/\r?\n/),
    ...(after[0]?.trim() || !after.length ? [""] : []),
    ...after,
  ].join(eol);
}

/** Nombre del archivo donde se archiva un bloque: «2026-S50_ruta_091.md». */
export function blockArchiveName(weekLabel: string, slug: string | null | undefined): string {
  const s = (slug ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  return `${weekLabel}${s ? `_${s}` : "_bloque"}.md`;
}

