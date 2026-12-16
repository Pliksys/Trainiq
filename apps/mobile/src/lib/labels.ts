/** Nombres en español de músculos, categorías y material del catálogo de ejercicios (como en la web). */
export const MUSCLE_LABELS: Record<string, string> = {
  quadriceps: "Cuádriceps",
  hamstrings: "Isquiotibiales",
  glutes: "Glúteos",
  calves: "Gemelos/sóleo",
  adductors: "Aductores",
  abductors: "Abductores",
  hip_flexors: "Flexores de cadera",
  core: "Core",
  obliques: "Oblicuos",
  lower_back: "Lumbar",
  chest: "Pecho",
  upper_back: "Espalda alta",
  lats: "Dorsales",
  shoulders: "Hombros",
  biceps: "Bíceps",
  triceps: "Tríceps",
  forearms: "Antebrazos",
  neck: "Cuello",
  full_body: "Cuerpo completo",
};

export const CATEGORY_LABELS: Record<string, string> = {
  squat: "Sentadilla",
  hinge: "Bisagra de cadera",
  lunge: "Zancada / unilateral",
  push: "Empuje",
  pull: "Tracción",
  core: "Core",
  carry: "Transporte",
  plyometric: "Pliometría",
  olympic: "Olímpico",
  isolation: "Aislamiento",
  mobility: "Movilidad",
  cardio: "Cardio",
};

export const EQUIPMENT_LABELS: Record<string, string> = {
  bodyweight: "Peso corporal",
  barbell: "Barra",
  dumbbell: "Mancuernas",
  kettlebell: "Kettlebell",
  machine: "Máquina",
  cable: "Polea",
  band: "Banda elástica",
  medicine_ball: "Balón medicinal",
  trx: "TRX",
  box: "Cajón",
  bench: "Banco",
  pullup_bar: "Barra de dominadas",
  swiss_ball: "Fitball",
  foam_roller: "Rodillo",
  other: "Otro",
};

export const muscleLabel = (m: string) => MUSCLE_LABELS[m] ?? m;
export const equipmentLabel = (e: string) => EQUIPMENT_LABELS[e] ?? e;
