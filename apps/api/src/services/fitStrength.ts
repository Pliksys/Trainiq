import { Encoder, Profile } from "@garmin/fitsdk";
import type { GarminDoneSet, GarminExercise } from "@trainiq/core";

/**
 * Sesión de fuerza o movilidad hecha en Trainiq → actividad .fit de Fuerza, para subirla a
 * Garmin Connect: una serie (`set`) por serie hecha, con su ejercicio, repeticiones y peso.
 * Sin pulso ni calorías: Trainiq no los tiene y no se inventan.
 */
export interface StrengthFitInput {
  startTime: Date;
  durationS: number;
  sets: readonly GarminDoneSet[];
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const types = Profile.types as unknown as Record<string, Record<string, string> | undefined>;
const CATEGORIES = new Map(Object.values(types.exerciseCategory!).map((name) => [plain(name), name]));

/**
 * Categoría y número del ejercicio en el .fit. Los pocos del catálogo de Garmin Connect que
 * el SDK no conoce van solo con la categoría.
 */
export function fitExercise(g: GarminExercise): { category: string; subtype: number | null } {
  const category = CATEGORIES.get(plain(g.category));
  if (!category) return { category: "warmUp", subtype: null }; // STRETCH no existe en el SDK
  const name = plain(g.name);
  const found = name ? Object.entries(types[`${category}ExerciseName`] ?? {}).find(([, n]) => plain(n) === name) : undefined;
  return { category, subtype: found ? Number(found[0]) : null };
}

/** Las mismas entradas dan siempre el mismo fichero: Garmin rechaza el repetido si se reintenta. */
export function encodeStrengthFit(input: StrengthFitInput): Uint8Array {
  const start = new Date(Math.floor(input.startTime.getTime() / 1000) * 1000);
  const seconds = Math.max(1, Math.round(input.durationS));
  const at = (s: number) => new Date(start.getTime() + Math.round(s) * 1000);
  const end = at(seconds);
  // El número de serie distingue los ficheros entre sí (Garmin mira serie + fecha de creación).
  const serialNumber = Math.floor(start.getTime() / 1000) % 0x7fffffff;
  const N = Profile.MesgNum as unknown as Record<string, number>;
  const enc = new Encoder();
  const write = (mesg: string, m: Record<string, unknown>) => enc.writeMesg({ mesgNum: N[mesg]!, ...m } as never);

  write("FILE_ID", { type: "activity", manufacturer: "development", product: 0, serialNumber, timeCreated: start });
  write("DEVICE_INFO", { timestamp: start, deviceIndex: "creator", manufacturer: "development", product: 0, serialNumber, softwareVersion: 1 });
  write("EVENT", { timestamp: start, event: "timer", eventType: "start", eventGroup: 0 });
  write("RECORD", { timestamp: start, distance: 0 });
  let index = 0;
  for (const s of input.sets) {
    const ex = fitExercise(s.garmin);
    write("SET", {
      timestamp: at(s.startS + s.durationS),
      startTime: at(s.startS),
      duration: s.durationS,
      setType: "active",
      messageIndex: index++,
      category: [ex.category],
      ...(ex.subtype != null ? { categorySubtype: [ex.subtype] } : {}),
      ...(s.reps != null ? { repetitions: s.reps } : {}),
      ...(s.loadKg ? { weight: s.loadKg, weightDisplayUnit: "kilogram" } : {}),
    });
    if (s.restS >= 1) {
      write("SET", { timestamp: at(s.startS + s.durationS + s.restS), startTime: at(s.startS + s.durationS), duration: s.restS, setType: "rest", messageIndex: index++ });
    }
  }
  write("RECORD", { timestamp: end, distance: 0 });
  write("EVENT", { timestamp: end, event: "timer", eventType: "stopAll", eventGroup: 0 });
  const totals = { startTime: start, timestamp: end, totalElapsedTime: seconds, totalTimerTime: seconds, sport: "training", subSport: "strengthTraining" };
  write("LAP", { messageIndex: 0, ...totals });
  write("SESSION", { messageIndex: 0, ...totals, firstLapIndex: 0, numLaps: 1 });
  write("ACTIVITY", { timestamp: end, numSessions: 1, totalTimerTime: seconds, type: "manual" });
  return enc.close();
}
