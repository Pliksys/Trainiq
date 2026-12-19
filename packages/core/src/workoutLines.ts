import { describeDuration, describeSet, describeTarget } from "./format.js";
import type { Sport } from "./sports.js";
import { strengthBlockRounds, type StrengthWorkout } from "./strength.js";
import type { Step, WorkoutStructure } from "./structure.js";

/**
 * Contenido de un entreno en líneas de texto (intensidades relativas, tal cual): pasos con sus
 * repeticiones o ejercicios de fuerza con sus series. Para la biblioteca de entrenos.
 */
export function workoutContentLines(w: { sport: Sport; structure?: WorkoutStructure | null; strength?: StrengthWorkout | null }): string[] {
  const step = (s: Step) => [s.name, describeDuration(s.duration), s.target ? describeTarget(s.target, w.sport) : null].filter(Boolean).join(" · ");
  if (w.structure?.items.length) {
    return w.structure.items.map((it) => (it.type === "step" ? step(it) : `${it.count} × (${it.steps.map(step).join(" + ")})`));
  }
  if (w.strength?.blocks.length) {
    return w.strength.blocks.flatMap((b) => {
      const rounds = b.type !== "single" ? `${strengthBlockRounds(b)} rondas: ` : "";
      return b.exercises.map((e) => `${rounds}${e.name ?? e.exerciseId} — ${e.sets.map(describeSet).join(", ")}`);
    });
  }
  return [];
}
