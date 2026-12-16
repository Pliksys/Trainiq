import { useQuery } from "@tanstack/react-query";
import { muscleDistribution, strengthDone, type MuscleGroup, type StrengthWorkout } from "@trainiq/core";
import type { Exercise } from "@trainiq/client";
import { useMemo } from "react";
import { api } from "../api";

/** Ejercicios (con imágenes y músculos) de un entreno de fuerza: id → ejercicio. */
export function useExerciseCatalog(strength: StrengthWorkout | null | undefined): Map<string, Exercise> {
  const ids = useMemo(() => [...new Set((strength?.blocks ?? []).flatMap((b) => b.exercises.map((e) => e.exerciseId)))].sort(), [strength]);
  const q = useQuery({ queryKey: ["exercise-catalog", ids.join(",")], queryFn: () => api.exercises.byIds(ids), enabled: ids.length > 0, staleTime: 5 * 60_000 });
  return useMemo(() => new Map((q.data ?? []).map((e) => [e.id, e])), [q.data]);
}

/** Niveles del mapa muscular de lo planificado (principales y secundarios de cada ejercicio). */
export function plannedMuscleLevels(strength: StrengthWorkout | null | undefined, catalog: Map<string, Exercise>): Partial<Record<MuscleGroup, number>> {
  if (!strength?.blocks?.length || !catalog.size) return {};
  const info = new Map([...catalog].map(([id, e]) => [id, { primaryMuscles: e.primaryMuscles as MuscleGroup[], secondaryMuscles: e.secondaryMuscles as MuscleGroup[] }]));
  return Object.fromEntries(muscleDistribution(strengthDone(strength).exercises, info).map((m) => [m.muscle, m.level]));
}
