import type { Equipment, ExerciseCategory, MuscleGroup } from "@trainiq/core";

/**
 * Catálogo global de ejercicios (se sincroniza con la tabla `exercises` al arrancar).
 * Los ids son estables: los entrenos de fuerza los referencian. No renombrar ids.
 */
export interface SeedExercise {
  id: string;
  name: string;
  category: ExerciseCategory;
  primaryMuscles: MuscleGroup[];
  secondaryMuscles?: MuscleGroup[];
  equipment: Equipment[];
  unilateral?: boolean;
  defaultMeasure?: "reps" | "time" | "distance";
  instructions?: string;
}

export const SEED_EXERCISES: SeedExercise[] = [
  // Sentadillas
  { id: "back-squat", name: "Sentadilla trasera con barra", category: "squat", primaryMuscles: ["quadriceps", "glutes"], secondaryMuscles: ["hamstrings", "core", "lower_back"], equipment: ["barbell"], instructions: "Barra sobre trapecios, pies a la anchura de hombros. Baja con el pecho alto hasta romper el paralelo y sube empujando el suelo." },
  { id: "front-squat", name: "Sentadilla frontal", category: "squat", primaryMuscles: ["quadriceps"], secondaryMuscles: ["glutes", "core", "upper_back"], equipment: ["barbell"] },
  { id: "goblet-squat", name: "Sentadilla goblet", category: "squat", primaryMuscles: ["quadriceps", "glutes"], secondaryMuscles: ["core"], equipment: ["kettlebell", "dumbbell"], instructions: "Peso pegado al pecho, codos entre las rodillas al bajar." },
  { id: "air-squat", name: "Sentadilla sin peso", category: "squat", primaryMuscles: ["quadriceps", "glutes"], equipment: ["bodyweight"] },
  { id: "box-squat", name: "Sentadilla al cajón", category: "squat", primaryMuscles: ["quadriceps", "glutes"], secondaryMuscles: ["hamstrings"], equipment: ["barbell", "box"] },
  { id: "pistol-squat", name: "Sentadilla pistol", category: "squat", primaryMuscles: ["quadriceps", "glutes"], secondaryMuscles: ["core"], equipment: ["bodyweight"], unilateral: true },
  { id: "leg-press", name: "Prensa de piernas", category: "squat", primaryMuscles: ["quadriceps", "glutes"], equipment: ["machine"] },
  { id: "wall-sit", name: "Sentadilla isométrica en pared", category: "squat", primaryMuscles: ["quadriceps"], equipment: ["bodyweight"], defaultMeasure: "time" },
  // Bisagra de cadera
  { id: "deadlift", name: "Peso muerto", category: "hinge", primaryMuscles: ["hamstrings", "glutes", "lower_back"], secondaryMuscles: ["upper_back", "forearms", "core"], equipment: ["barbell"], instructions: "Barra sobre el medio del pie, espalda neutra. Empuja el suelo y extiende cadera y rodillas a la vez." },
  { id: "romanian-deadlift", name: "Peso muerto rumano", category: "hinge", primaryMuscles: ["hamstrings", "glutes"], secondaryMuscles: ["lower_back"], equipment: ["barbell", "dumbbell"] },
  { id: "single-leg-rdl", name: "Peso muerto a una pierna", category: "hinge", primaryMuscles: ["hamstrings", "glutes"], secondaryMuscles: ["core"], equipment: ["dumbbell", "kettlebell"], unilateral: true },
  { id: "trap-bar-deadlift", name: "Peso muerto con barra hexagonal", category: "hinge", primaryMuscles: ["quadriceps", "glutes", "hamstrings"], secondaryMuscles: ["upper_back"], equipment: ["barbell"] },
  { id: "hip-thrust", name: "Hip thrust", category: "hinge", primaryMuscles: ["glutes"], secondaryMuscles: ["hamstrings"], equipment: ["barbell", "bench"] },
  { id: "glute-bridge", name: "Puente de glúteo", category: "hinge", primaryMuscles: ["glutes"], secondaryMuscles: ["hamstrings"], equipment: ["bodyweight"] },
  { id: "single-leg-glute-bridge", name: "Puente de glúteo a una pierna", category: "hinge", primaryMuscles: ["glutes"], secondaryMuscles: ["hamstrings"], equipment: ["bodyweight"], unilateral: true },
  { id: "kettlebell-swing", name: "Swing con kettlebell", category: "hinge", primaryMuscles: ["glutes", "hamstrings"], secondaryMuscles: ["core", "shoulders"], equipment: ["kettlebell"] },
  { id: "good-morning", name: "Buenos días", category: "hinge", primaryMuscles: ["hamstrings", "lower_back"], equipment: ["barbell"] },
  { id: "nordic-curl", name: "Curl nórdico", category: "isolation", primaryMuscles: ["hamstrings"], equipment: ["bodyweight"], instructions: "Rodillas fijas, baja el tronco recto lo más lento posible." },
  { id: "back-extension", name: "Hiperextensión lumbar", category: "hinge", primaryMuscles: ["lower_back", "glutes"], equipment: ["machine", "swiss_ball"] },
  // Zancadas y unilaterales
  { id: "walking-lunge", name: "Zancada caminando", category: "lunge", primaryMuscles: ["quadriceps", "glutes"], secondaryMuscles: ["adductors"], equipment: ["dumbbell", "bodyweight"], unilateral: true },
  { id: "reverse-lunge", name: "Zancada atrás", category: "lunge", primaryMuscles: ["quadriceps", "glutes"], equipment: ["dumbbell", "bodyweight"], unilateral: true },
  { id: "lateral-lunge", name: "Zancada lateral", category: "lunge", primaryMuscles: ["adductors", "glutes", "quadriceps"], equipment: ["bodyweight", "dumbbell"], unilateral: true },
  { id: "bulgarian-split-squat", name: "Sentadilla búlgara", category: "lunge", primaryMuscles: ["quadriceps", "glutes"], secondaryMuscles: ["adductors"], equipment: ["dumbbell", "bench"], unilateral: true },
  { id: "step-up", name: "Subida al cajón", category: "lunge", primaryMuscles: ["quadriceps", "glutes"], equipment: ["box", "dumbbell"], unilateral: true },
  { id: "lateral-step-down", name: "Bajada lateral del escalón", category: "lunge", primaryMuscles: ["quadriceps", "glutes"], equipment: ["box"], unilateral: true },
  // Empujes
  { id: "bench-press", name: "Press de banca", category: "push", primaryMuscles: ["chest"], secondaryMuscles: ["triceps", "shoulders"], equipment: ["barbell", "bench"] },
  { id: "dumbbell-bench-press", name: "Press de banca con mancuernas", category: "push", primaryMuscles: ["chest"], secondaryMuscles: ["triceps", "shoulders"], equipment: ["dumbbell", "bench"] },
  { id: "incline-dumbbell-press", name: "Press inclinado con mancuernas", category: "push", primaryMuscles: ["chest", "shoulders"], secondaryMuscles: ["triceps"], equipment: ["dumbbell", "bench"] },
  { id: "push-up", name: "Flexiones", category: "push", primaryMuscles: ["chest"], secondaryMuscles: ["triceps", "shoulders", "core"], equipment: ["bodyweight"] },
  { id: "overhead-press", name: "Press militar", category: "push", primaryMuscles: ["shoulders"], secondaryMuscles: ["triceps", "core"], equipment: ["barbell"] },
  { id: "dumbbell-shoulder-press", name: "Press de hombro con mancuernas", category: "push", primaryMuscles: ["shoulders"], secondaryMuscles: ["triceps"], equipment: ["dumbbell"] },
  { id: "landmine-press", name: "Press landmine", category: "push", primaryMuscles: ["shoulders", "chest"], secondaryMuscles: ["core"], equipment: ["barbell"], unilateral: true },
  { id: "dips", name: "Fondos en paralelas", category: "push", primaryMuscles: ["triceps", "chest"], secondaryMuscles: ["shoulders"], equipment: ["bodyweight"] },
  { id: "triceps-pushdown", name: "Extensión de tríceps en polea", category: "isolation", primaryMuscles: ["triceps"], equipment: ["cable"] },
  { id: "lateral-raise", name: "Elevaciones laterales", category: "isolation", primaryMuscles: ["shoulders"], equipment: ["dumbbell", "cable"] },
  // Tracciones
  { id: "pull-up", name: "Dominadas", category: "pull", primaryMuscles: ["lats", "upper_back"], secondaryMuscles: ["biceps", "forearms"], equipment: ["pullup_bar"] },
  { id: "chin-up", name: "Dominadas supinas", category: "pull", primaryMuscles: ["lats", "biceps"], equipment: ["pullup_bar"] },
  { id: "lat-pulldown", name: "Jalón al pecho", category: "pull", primaryMuscles: ["lats"], secondaryMuscles: ["biceps", "upper_back"], equipment: ["machine", "cable"] },
  { id: "barbell-row", name: "Remo con barra", category: "pull", primaryMuscles: ["upper_back", "lats"], secondaryMuscles: ["biceps", "lower_back"], equipment: ["barbell"] },
  { id: "dumbbell-row", name: "Remo con mancuerna", category: "pull", primaryMuscles: ["lats", "upper_back"], secondaryMuscles: ["biceps"], equipment: ["dumbbell", "bench"], unilateral: true },
  { id: "inverted-row", name: "Remo invertido", category: "pull", primaryMuscles: ["upper_back", "lats"], secondaryMuscles: ["biceps", "core"], equipment: ["trx", "barbell"] },
  { id: "seated-cable-row", name: "Remo en polea baja", category: "pull", primaryMuscles: ["upper_back", "lats"], secondaryMuscles: ["biceps"], equipment: ["cable"] },
  { id: "face-pull", name: "Face pull", category: "pull", primaryMuscles: ["shoulders", "upper_back"], equipment: ["cable", "band"] },
  { id: "band-pull-apart", name: "Aperturas con banda", category: "pull", primaryMuscles: ["upper_back", "shoulders"], equipment: ["band"] },
  { id: "biceps-curl", name: "Curl de bíceps", category: "isolation", primaryMuscles: ["biceps"], secondaryMuscles: ["forearms"], equipment: ["dumbbell", "barbell"] },
  // Core
  { id: "plank", name: "Plancha frontal", category: "core", primaryMuscles: ["core"], secondaryMuscles: ["shoulders"], equipment: ["bodyweight"], defaultMeasure: "time" },
  { id: "side-plank", name: "Plancha lateral", category: "core", primaryMuscles: ["obliques", "core"], secondaryMuscles: ["abductors"], equipment: ["bodyweight"], unilateral: true, defaultMeasure: "time" },
  { id: "copenhagen-plank", name: "Plancha Copenhague", category: "core", primaryMuscles: ["adductors", "obliques"], equipment: ["bench"], unilateral: true, defaultMeasure: "time" },
  { id: "dead-bug", name: "Dead bug", category: "core", primaryMuscles: ["core"], equipment: ["bodyweight"] },
  { id: "bird-dog", name: "Bird dog", category: "core", primaryMuscles: ["core", "lower_back"], secondaryMuscles: ["glutes"], equipment: ["bodyweight"], unilateral: true },
  { id: "pallof-press", name: "Press Pallof", category: "core", primaryMuscles: ["obliques", "core"], equipment: ["cable", "band"], unilateral: true },
  { id: "hanging-leg-raise", name: "Elevación de piernas colgado", category: "core", primaryMuscles: ["core", "hip_flexors"], equipment: ["pullup_bar"] },
  { id: "ab-wheel", name: "Rueda abdominal", category: "core", primaryMuscles: ["core"], secondaryMuscles: ["lats", "shoulders"], equipment: ["other"] },
  { id: "russian-twist", name: "Giros rusos", category: "core", primaryMuscles: ["obliques"], equipment: ["medicine_ball", "bodyweight"] },
  { id: "hollow-hold", name: "Hollow hold", category: "core", primaryMuscles: ["core"], equipment: ["bodyweight"], defaultMeasure: "time" },
  { id: "superman", name: "Superman", category: "core", primaryMuscles: ["lower_back", "glutes"], equipment: ["bodyweight"] },
  // Transporte
  { id: "farmer-carry", name: "Paseo del granjero", category: "carry", primaryMuscles: ["forearms", "core", "upper_back"], equipment: ["dumbbell", "kettlebell"], defaultMeasure: "distance" },
  { id: "suitcase-carry", name: "Paseo maleta (un brazo)", category: "carry", primaryMuscles: ["obliques", "forearms"], equipment: ["dumbbell", "kettlebell"], unilateral: true, defaultMeasure: "distance" },
  // Pliometría
  { id: "box-jump", name: "Salto al cajón", category: "plyometric", primaryMuscles: ["quadriceps", "glutes", "calves"], equipment: ["box"] },
  { id: "jump-squat", name: "Sentadilla con salto", category: "plyometric", primaryMuscles: ["quadriceps", "glutes", "calves"], equipment: ["bodyweight"] },
  { id: "bounding", name: "Multisaltos (bounding)", category: "plyometric", primaryMuscles: ["glutes", "calves", "hamstrings"], equipment: ["bodyweight"], defaultMeasure: "distance" },
  { id: "pogo-jumps", name: "Saltos pogo", category: "plyometric", primaryMuscles: ["calves"], equipment: ["bodyweight"] },
  { id: "single-leg-hop", name: "Saltos a una pierna", category: "plyometric", primaryMuscles: ["calves", "quadriceps"], equipment: ["bodyweight"], unilateral: true },
  { id: "depth-jump", name: "Salto en profundidad", category: "plyometric", primaryMuscles: ["quadriceps", "calves", "glutes"], equipment: ["box"] },
  { id: "medicine-ball-slam", name: "Lanzamiento de balón medicinal al suelo", category: "plyometric", primaryMuscles: ["lats", "core", "shoulders"], equipment: ["medicine_ball"] },
  // Olímpicos
  { id: "power-clean", name: "Cargada de potencia", category: "olympic", primaryMuscles: ["full_body"], secondaryMuscles: ["glutes", "hamstrings", "upper_back"], equipment: ["barbell"] },
  { id: "hang-clean", name: "Cargada colgante", category: "olympic", primaryMuscles: ["full_body"], equipment: ["barbell"] },
  { id: "kettlebell-snatch", name: "Arrancada con kettlebell", category: "olympic", primaryMuscles: ["full_body"], equipment: ["kettlebell"], unilateral: true },
  // Aislamiento piernas (corredores/ciclistas)
  { id: "calf-raise", name: "Elevación de talones", category: "isolation", primaryMuscles: ["calves"], equipment: ["bodyweight", "dumbbell", "machine"] },
  { id: "single-leg-calf-raise", name: "Elevación de talón a una pierna", category: "isolation", primaryMuscles: ["calves"], equipment: ["bodyweight", "dumbbell"], unilateral: true },
  { id: "seated-calf-raise", name: "Elevación de talones sentado (sóleo)", category: "isolation", primaryMuscles: ["calves"], equipment: ["machine", "dumbbell"] },
  { id: "leg-extension", name: "Extensión de cuádriceps", category: "isolation", primaryMuscles: ["quadriceps"], equipment: ["machine"] },
  { id: "leg-curl", name: "Curl femoral", category: "isolation", primaryMuscles: ["hamstrings"], equipment: ["machine"] },
  { id: "hip-adduction", name: "Aducción de cadera", category: "isolation", primaryMuscles: ["adductors"], equipment: ["machine", "cable", "band"] },
  { id: "clamshell", name: "Almeja (clamshell)", category: "isolation", primaryMuscles: ["abductors", "glutes"], equipment: ["band"], unilateral: true },
  { id: "monster-walk", name: "Monster walk con banda", category: "isolation", primaryMuscles: ["abductors", "glutes"], equipment: ["band"], defaultMeasure: "distance" },
  { id: "tibialis-raise", name: "Elevación de tibial", category: "isolation", primaryMuscles: ["calves"], equipment: ["bodyweight"] },
  // Movilidad
  { id: "worlds-greatest-stretch", name: "World's greatest stretch", category: "mobility", primaryMuscles: ["hip_flexors", "hamstrings"], secondaryMuscles: ["upper_back"], equipment: ["bodyweight"], unilateral: true },
  { id: "hip-90-90", name: "Movilidad de cadera 90/90", category: "mobility", primaryMuscles: ["glutes", "hip_flexors"], equipment: ["bodyweight"] },
  { id: "cat-cow", name: "Gato-camello", category: "mobility", primaryMuscles: ["lower_back", "upper_back"], equipment: ["bodyweight"] },
  { id: "thoracic-rotation", name: "Rotación torácica", category: "mobility", primaryMuscles: ["upper_back"], equipment: ["bodyweight"], unilateral: true },
  { id: "couch-stretch", name: "Estiramiento de psoas en sofá", category: "mobility", primaryMuscles: ["hip_flexors", "quadriceps"], equipment: ["bodyweight"], unilateral: true, defaultMeasure: "time" },
  { id: "foam-roll-quads", name: "Rodillo de espuma: cuádriceps", category: "mobility", primaryMuscles: ["quadriceps"], equipment: ["foam_roller"], defaultMeasure: "time" },
  { id: "ankle-dorsiflexion", name: "Movilidad de tobillo (dorsiflexión)", category: "mobility", primaryMuscles: ["calves"], equipment: ["bodyweight"], unilateral: true },
  // Cardio dentro de fuerza
  { id: "burpee", name: "Burpee", category: "cardio", primaryMuscles: ["full_body"], equipment: ["bodyweight"] },
  { id: "mountain-climber", name: "Escaladores", category: "cardio", primaryMuscles: ["core", "hip_flexors"], equipment: ["bodyweight"], defaultMeasure: "time" },
  { id: "jump-rope", name: "Comba", category: "cardio", primaryMuscles: ["calves"], equipment: ["other"], defaultMeasure: "time" },
  { id: "rowing-erg", name: "Remoergómetro", category: "cardio", primaryMuscles: ["full_body"], equipment: ["machine"], defaultMeasure: "distance" },
];
