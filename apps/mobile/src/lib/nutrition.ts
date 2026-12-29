import { useQueryClient } from "@tanstack/react-query";
import type { Food } from "@trainiq/core";

/** Lo que hay que refrescar al tocar el diario, los alimentos o las recetas. */
export function useNutritionChanged() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["nutrition", "foods", "recipes", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
  };
}

/** Quien espera un ingrediente: la receta que se está editando, mientras se busca en otra pantalla. */
let onPick: ((food: Food, amount: number) => void) | null = null;
export const waitForIngredient = (fn: typeof onPick) => {
  onPick = fn;
};
export const pickIngredient = (food: Food, amount: number) => onPick?.(food, amount);

/** El diario, mientras se elige día en el calendario de `nutrition/date`. */
let onDate: ((date: string) => void) | null = null;
export const waitForDate = (fn: typeof onDate) => {
  onDate = fn;
};
export const pickDate = (date: string) => onDate?.(date);
