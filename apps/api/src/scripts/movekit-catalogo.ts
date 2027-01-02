/**
 * Genera `src/data/movekitExercises.ts` con los datos abiertos de MoveKit (CC BY 4.0).
 *
 *   git clone --depth 1 https://github.com/movekit-dev/exercise-database /tmp/movekit
 *   npx tsx src/scripts/movekit-catalogo.ts /tmp/movekit        (en apps/api)
 *
 * Solo entran los ejercicios con traducción al español que Trainiq no tiene ya
 * (`movekitMatches.ts`) y que son de fuerza, pliometría o movilidad: fuera nadar, rodar, correr y
 * las pruebas de valoración. De MoveKit se copian los datos, nunca los vídeos ni los pósteres.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GARMIN_EXERCISES, type Equipment, type ExerciseCategory, type MuscleGroup } from "@trainiq/core";
import { EXERCISEDB_INDEX } from "../data/exercisedbIndex.js";
import { MOVEKIT_BY_EXERCISE } from "../data/movekitMatches.js";

interface Source {
  slug: string;
  name: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  equipment: string[];
  movementPattern: string[];
  isUnilateral: boolean;
}

const dir = process.argv[2];
if (!dir) throw new Error("Uso: movekit-catalogo.ts <carpeta de exercise-database>");
const json = (p: string) => JSON.parse(readFileSync(join(dir, "data", p), "utf8"));
const list: Source[] = json("exercises.json").exercises;
const es: Record<string, { name: string; aliases?: string[]; description?: string }> = json("i18n/es.json").exercises;
const commit = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

const MUSCLES: Record<string, MuscleGroup[]> = {
  Adductors: ["adductors"], Back: ["lats", "upper_back"], Biceps: ["biceps"], Calves: ["calves"], Chest: ["chest"], Core: ["core"],
  Forearms: ["forearms"], Glutes: ["glutes"], Hamstrings: ["hamstrings"], "Lower Back": ["lower_back"], Neck: ["neck"],
  Quadriceps: ["quadriceps"], Shoulders: ["shoulders"], Tibialis: ["calves"], Trapezius: ["upper_back"], Triceps: ["triceps"],
};
const EQUIPMENT: Record<string, Equipment> = {
  Band: "band", Barbell: "barbell", Landmine: "barbell", Bench: "bench", Bodyweight: "bodyweight", Box: "box",
  "Cable Machine": "cable", "Dip Bars": "bodyweight", Dumbbell: "dumbbell", "Foam Roller": "foam_roller", Kettlebell: "kettlebell",
  Machine: "machine", "Medicine Ball": "medicine_ball", "Pull-up Bar": "pullup_bar", "Stability Ball": "swiss_ball", "Suspension Straps": "trx",
};
const CATEGORIES: [string, ExerciseCategory][] = [
  ["Plyometric", "plyometric"], ["Carry", "carry"], ["Mobility", "mobility"], ["Stretch", "mobility"], ["Squat", "squat"], ["Lunge", "lunge"],
  ["Hinge", "hinge"], ["Isolation", "isolation"], ["Hip Abduction", "isolation"], ["Push", "push"], ["Pull", "pull"], ["Core", "core"],
  ["Rotation", "core"], ["Cardio", "cardio"],
];
const OLYMPIC = /(^|-)(clean|snatch|jerk)(-|$)/;
const SKIP = /-swim$|^swim-|^cycling-|^indoor-cycling|^running-|-run$|^hiking$|^hill-climb|^steady-state-ride|-test(-|$)|range-of-motion|range-test/;
const TIMED = /hold|plank|hang$|^l-sit-hold|balance$|battle-ropes|bear-crawl|plate-pinch/;
/** Nombres que en español coinciden con los de otro ejercicio del catálogo. */
const NAMES: Record<string, string> = { "bulgarian-split-squat": "Sentadilla búlgara sin peso", "good-mornings": "Buenos días sin peso" };

const uniq = <T,>(a: T[]) => [...new Set(a)];
const unknown = new Set<string>();
const look = <T,>(map: Record<string, T>, k: string): T | undefined => {
  if (!(k in map)) unknown.add(k);
  return map[k];
};
/** Palabras de un nombre en inglés, sin orden ni plurales: «Push-Ups» = «push up». */
const key = (s: string) => uniq(s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.replace(/([^s])s$/, "$1"))).sort().join(" ");

const garmin = new Map<string, [string, string]>();
for (const [cat, names] of Object.entries(GARMIN_EXERCISES).filter(([c]) => c !== "BANDED_EXERCISES")) for (const n of names.split(" ")) if (n && !garmin.has(key(n))) garmin.set(key(n), [cat, n]);
const gifs = new Map<string, string>();
for (const [id, name] of EXERCISEDB_INDEX) if (!gifs.has(key(name))) gifs.set(key(name), id);

const known = new Set(Object.values(MOVEKIT_BY_EXERCISE));
const slugs = new Set(list.map((e) => e.slug));
for (const s of known) if (!slugs.has(s)) throw new Error(`movekitMatches: «${s}» no está en MoveKit`);

const rows = list
  .filter((e) => es[e.slug] && !known.has(e.slug) && !SKIP.test(e.slug))
  .map((e) => {
    const t = es[e.slug]!;
    const cat = OLYMPIC.test(e.slug) ? "olympic" : (CATEGORIES.find(([p]) => e.movementPattern.includes(p))?.[1] ?? "isolation");
    const primary = uniq(e.primaryMuscles.flatMap((m) => look(MUSCLES, m) ?? []));
    if (e.movementPattern.includes("Hip Abduction")) primary.unshift("abductors");
    const secondary = uniq(e.secondaryMuscles.flatMap((m) => look(MUSCLES, m) ?? [])).filter((m) => !primary.includes(m));
    const equipment = uniq(e.equipment.filter((m) => m !== "Squat Rack").map((m) => EQUIPMENT[m] ?? "other"));
    return {
      id: `mk-${e.slug}`,
      name: NAMES[e.slug] ?? t.name,
      category: cat,
      primaryMuscles: uniq(primary),
      ...(secondary.length ? { secondaryMuscles: secondary } : {}),
      equipment: equipment.length > 1 ? equipment.filter((x) => x !== "bodyweight") : equipment,
      ...(e.isUnilateral ? { unilateral: true } : {}),
      ...(cat === "carry" ? { defaultMeasure: "distance" } : cat === "cardio" || (e.movementPattern.includes("Stretch") && !e.slug.includes("curl")) || TIMED.test(e.slug) ? { defaultMeasure: "time" } : {}),
      ...(t.description ? { instructions: t.description } : {}),
      ...(t.aliases?.length ? { aliases: t.aliases } : {}),
      ...(garmin.has(key(e.name)) ? { garmin: garmin.get(key(e.name)) } : {}),
      ...(gifs.has(key(e.name)) ? { gif: gifs.get(key(e.name)) } : {}),
    };
  })
  .sort((a, b) => a.id.localeCompare(b.id, "en"));
if (unknown.size) throw new Error(`Sin traducir: ${[...unknown].join(", ")}`);

const out = `import type { SeedExercise } from "./exercises.js";

/**
 * Ejercicios de MoveKit (https://movekit.com), con licencia CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/), adaptados: músculos, material y categorías de
 * Trainiq. Solo los datos; sus vídeos y pósteres no entran en esa licencia.
 * Fuente: https://github.com/movekit-dev/exercise-database (${commit.slice(0, 12)}).
 *
 * Generado con \`src/scripts/movekit-catalogo.ts\`: no editar a mano. Los ids son estables.
 */
export interface MovekitExercise extends SeedExercise {
  /** Otros nombres, para el buscador. */
  aliases?: string[];
  /** Equivalente de Garmin: [categoría, nombre]. */
  garmin?: [string, string];
  /** Id de su animación en ExerciseDB. */
  gif?: string;
}

export const MOVEKIT_EXERCISES: MovekitExercise[] = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join("\n")}
];
`;
writeFileSync(new URL("../data/movekitExercises.ts", import.meta.url), out);
const n = (f: (r: (typeof rows)[number]) => unknown) => rows.filter(f).length;
console.log(`${rows.length} ejercicios · ${n((r) => "gif" in r)} con animación de ExerciseDB · ${n((r) => "garmin" in r)} con ejercicio de Garmin`);
