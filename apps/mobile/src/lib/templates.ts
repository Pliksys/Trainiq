import type { WorkoutTemplate } from "@trainiq/client";
import { fmt } from "./format";

/** Duración, distancia, TSS y ejercicios de una plantilla (estimados con los umbrales de ahora). */
export function templateSummary(t: WorkoutTemplate): string {
  return [
    t.estimate.durationS ? fmt.dur(t.estimate.durationS) : null,
    t.estimate.distanceM ? `${(t.estimate.distanceM / 1000).toFixed(1).replace(".", ",")} km` : null,
    t.estimate.tss ? `${Math.round(t.estimate.tss)} TSS` : null,
    t.strength?.blocks.length ? `${t.strength.blocks.reduce((n, b) => n + b.exercises.length, 0)} ejercicios` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const NO_FOLDER = "Sin carpeta";

/**
 * Agrupa por carpeta (sin carpeta, al final) filtrando por texto y deporte. `folders`: carpetas que
 * salen aunque estén vacías (solo sin filtro).
 */
export function groupTemplates(list: readonly WorkoutTemplate[], text = "", sport: string | null = null, folders: readonly string[] = []): [string, WorkoutTemplate[]][] {
  const q = text.trim().toLocaleLowerCase("es");
  const m = new Map<string, WorkoutTemplate[]>(!q && !sport ? folders.map((f) => [f, []]) : []);
  for (const t of list) {
    if (sport && t.sport !== sport) continue;
    if (q && !`${t.title} ${t.description ?? ""} ${t.folder ?? ""}`.toLocaleLowerCase("es").includes(q)) continue;
    const k = t.folder ?? NO_FOLDER;
    m.set(k, [...(m.get(k) ?? []), t]);
  }
  return [...m].sort(([a], [b]) => (a === NO_FOLDER ? 1 : b === NO_FOLDER ? -1 : a.localeCompare(b, "es")));
}

/** Carpetas que ya existen. */
export function templateFolders(list: readonly WorkoutTemplate[] | undefined): string[] {
  return [...new Set((list ?? []).map((t) => t.folder).filter((f): f is string => !!f))].sort((a, b) => a.localeCompare(b, "es"));
}
