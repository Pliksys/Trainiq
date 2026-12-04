import { z } from "zod";

/**
 * Estructura de un entreno de resistencia (carrera, bici, natación...), al estilo de
 * los constructores de TrainingPeaks: lista de pasos y bloques de repetición.
 *
 * Las intensidades se expresan relativas al umbral del atleta (0.95 = 95 %) para que
 * el mismo entreno sirva aunque cambie el FTP o el ritmo umbral; también se admiten
 * valores absolutos.
 */

export const StepKind = z.enum(["warmup", "active", "recovery", "rest", "cooldown", "other"]);
export type StepKind = z.infer<typeof StepKind>;

export const StepDuration = z.discriminatedUnion("type", [
  z.object({ type: z.literal("time"), seconds: z.number().positive() }),
  z.object({ type: z.literal("distance"), meters: z.number().positive() }),
  /** Hasta pulsar el botón de vuelta. */
  z.object({ type: z.literal("open") }),
]);
export type StepDuration = z.infer<typeof StepDuration>;

/**
 * Unidades del objetivo:
 * - `pct_ftp`, `pct_lthr`, `pct_max_hr`: fracción (0.9 = 90 %).
 * - `pct_threshold_pace`, `pct_css`: fracción de la VELOCIDAD umbral (1.05 = 5 % más rápido).
 * - `watts`, `bpm`, `rpm`: absolutos.
 * - `pace`: segundos por km (carrera) o por 100 m (natación).
 * - `rpe`: escala 1-10.
 * - `zone`: número de zona (1-7) del deporte.
 */
export const TargetUnit = z.enum([
  "pct_ftp",
  "watts",
  "pct_lthr",
  "pct_max_hr",
  "bpm",
  "pct_threshold_pace",
  "pct_css",
  "pace",
  "rpm",
  "rpe",
  "zone",
]);
export type TargetUnit = z.infer<typeof TargetUnit>;

export const StepTarget = z.object({
  metric: z.enum(["power", "heart_rate", "pace", "cadence", "rpe"]),
  unit: TargetUnit,
  low: z.number().nonnegative(),
  high: z.number().nonnegative(),
});
export type StepTarget = z.infer<typeof StepTarget>;

export const Step = z.object({
  type: z.literal("step"),
  kind: StepKind,
  name: z.string().max(200).optional(),
  duration: StepDuration,
  /** Objetivo principal (potencia, pulso, ritmo o RPE). */
  target: StepTarget.optional(),
  /** Objetivo secundario opcional (p. ej. cadencia). */
  secondaryTarget: StepTarget.optional(),
  notes: z.string().max(2000).optional(),
});
export type Step = z.infer<typeof Step>;

export const RepeatBlock = z.object({
  type: z.literal("repeat"),
  count: z.number().int().min(1).max(100),
  steps: z.array(Step).min(1),
});
export type RepeatBlock = z.infer<typeof RepeatBlock>;

export const StructureItem = z.discriminatedUnion("type", [Step, RepeatBlock]);
export type StructureItem = z.infer<typeof StructureItem>;

export const WorkoutStructure = z.object({
  /** Métrica principal con la que se ejecuta (decide el gráfico y la exportación). */
  primaryMetric: z.enum(["power", "heart_rate", "pace", "rpe"]),
  items: z.array(StructureItem),
});
export type WorkoutStructure = z.infer<typeof WorkoutStructure>;

/** Devuelve la lista plana de pasos, expandiendo repeticiones. */
export function flattenStructure(structure: WorkoutStructure): Step[] {
  const out: Step[] = [];
  for (const item of structure.items) {
    if (item.type === "step") out.push(item);
    else for (let i = 0; i < item.count; i++) out.push(...item.steps);
  }
  return out;
}
