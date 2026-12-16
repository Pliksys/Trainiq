import { BODY_SHAPES, type BodySide } from "./bodyShapes.js";
import type { MuscleGroup } from "./strength.js";

export { BODY_SHAPES, type BodySide };

/** Músculo de Trainiq → zonas del dibujo. Flexores de cadera, abductores y cuerpo entero no tienen zona propia. */
export const MUSCLE_SLUGS: Partial<Record<MuscleGroup, string[]>> = {
  quadriceps: ["quadriceps"],
  hamstrings: ["hamstring"],
  glutes: ["gluteal"],
  calves: ["calves", "tibialis"],
  adductors: ["adductors"],
  core: ["abs"],
  obliques: ["obliques"],
  lower_back: ["lower-back"],
  chest: ["chest"],
  upper_back: ["upper-back", "trapezius"],
  lats: ["upper-back"],
  shoulders: ["deltoids"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  forearms: ["forearm"],
  neck: ["trapezius"],
};

/** Colores del mapa: 3 = principal muy trabajado, 2 = principal, 1 = secundario. */
export const MUSCLE_LEVEL_COLORS = { 3: "#dc2626", 2: "#f97316", 1: "#fdba74" } as const;
export const MUSCLE_LEVEL_LABELS = { 3: "Directo (mucho)", 2: "Directo", 1: "Indirecto" } as const;

const SKIN_SLUGS = new Set(["head", "hair", "hands", "feet", "knees", "ankles", "neck"]);

export interface BodyPathFill {
  d: string;
  /** level 0 = músculo sin trabajar; "skin" = cabeza, manos, pies… */
  level: 0 | 1 | 2 | 3 | "skin" | "hair";
}

/** Trazados de un lado del cuerpo con el nivel de cada uno según los músculos trabajados. */
export function bodyPaths(
  levels: Partial<Record<MuscleGroup, number>>,
  side: "front" | "back",
  sex: "male" | "female" = "male",
): { viewBox: string; outline: string; paths: BodyPathFill[] } {
  const bySlug = new Map<string, number>();
  for (const [m, lvl] of Object.entries(levels) as [MuscleGroup, number][]) {
    for (const s of MUSCLE_SLUGS[m] ?? []) bySlug.set(s, Math.max(bySlug.get(s) ?? 0, lvl));
  }
  const shape = BODY_SHAPES[sex][side];
  const paths: BodyPathFill[] = [];
  for (const [slug, ds] of shape.parts) {
    const lvl = bySlug.get(slug);
    const level: BodyPathFill["level"] = lvl ? (Math.min(3, Math.max(1, Math.round(lvl))) as 1 | 2 | 3) : slug === "hair" ? "hair" : SKIN_SLUGS.has(slug) ? "skin" : 0;
    for (const d of ds) paths.push({ d, level });
  }
  return { viewBox: shape.viewBox, outline: shape.outline, paths };
}
