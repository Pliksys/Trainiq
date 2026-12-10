import { z } from "zod";
import { AthleteThresholds } from "./athlete.js";
import { Sport } from "./sports.js";
import { StrengthResult, StrengthWorkout } from "./strength.js";
import { WorkoutStructure } from "./structure.js";

/** Esquemas de entrada compartidos por la API, la web, el móvil y el MCP. */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha YYYY-MM-DD");

export const WorkoutInput = z.object({
  date: isoDate,
  sport: Sport,
  title: z.string().min(1).max(200),
  description: z.string().max(10_000).optional(),
  /** Notas para el día (lo que verá el atleta). */
  coachNotes: z.string().max(10_000).optional(),
  /** Entreno estructurado (resistencia). */
  structure: WorkoutStructure.nullish(),
  /** Entreno de fuerza. */
  strength: StrengthWorkout.nullish(),
  /** Vídeo del entreno (YouTube, TikTok, Instagram u otro enlace), p. ej. una rutina entera. */
  videoUrl: z.string().url().max(500).nullish(),
  /** Valores planificados manuales: si faltan se estiman a partir de la estructura. */
  plannedDurationS: z.number().nonnegative().nullish(),
  plannedDistanceM: z.number().nonnegative().nullish(),
  plannedTss: z.number().nonnegative().nullish(),
  /** Orden dentro del día. */
  position: z.number().int().nonnegative().optional(),
});
export type WorkoutInput = z.infer<typeof WorkoutInput>;

export const WorkoutPatch = WorkoutInput.partial().extend({
  /** Feedback tras hacerlo. */
  rpe: z.number().min(1).max(10).nullish(),
  feel: z.number().int().min(1).max(5).nullish(),
  athleteNotes: z.string().max(10_000).nullish(),
  /**
   * Actividad principal vinculada; null desvincula TODAS (también las partes extra).
   * Para entrenos hechos en varias partes, `addActivityId` / `removeActivityId`.
   */
  activityId: z.string().uuid().nullish(),
  /** Vincula una actividad más (si no hay ninguna, queda como principal). */
  addActivityId: z.string().uuid().optional(),
  /** Desvincula una actividad (si era la principal, pasa a serlo la siguiente parte). */
  removeActivityId: z.string().uuid().optional(),
  /** Lo hecho en el modo «Iniciar entrenamiento» (fuerza y movilidad). */
  strengthResult: StrengthResult.nullish(),
});
export type WorkoutPatch = z.infer<typeof WorkoutPatch>;

/**
 * Edición de una actividad: título, notas, RPE, deporte y los datos de lo hecho (como el
 * «Completado» de TrainingPeaks) por si el reloj no contó bien. `tss` fija el TSS a mano
 * (null vuelve al calculado); sin él, cambiar tiempo, pulso o potencia lo recalcula.
 */
export const ActivityPatch = z.object({
  title: z.string().max(200).nullish(),
  notes: z.string().max(10_000).nullish(),
  rpe: z.number().min(1).max(10).nullish(),
  sport: Sport.optional(),
  durationS: z.number().positive().max(7 * 86_400).optional(),
  movingTimeS: z.number().positive().max(7 * 86_400).nullish(),
  distanceM: z.number().nonnegative().max(5_000_000).nullish(),
  elevationGainM: z.number().nonnegative().max(50_000).nullish(),
  calories: z.number().nonnegative().max(50_000).nullish(),
  avgHr: z.number().positive().max(250).nullish(),
  maxHr: z.number().positive().max(250).nullish(),
  avgPower: z.number().nonnegative().max(3000).nullish(),
  normalizedPower: z.number().nonnegative().max(3000).nullish(),
  tss: z.number().nonnegative().max(2000).nullish(),
});
export type ActivityPatch = z.infer<typeof ActivityPatch>;

export const EventInput = z.object({
  date: isoDate,
  name: z.string().min(1).max(200),
  /** race = competición; other = viaje, test, campus... */
  type: z.enum(["race", "test", "camp", "other"]).default("race"),
  /** Prioridad A/B/C como en la planificación clásica. */
  priority: z.enum(["A", "B", "C"]).nullish(),
  sport: Sport.nullish(),
  /** Subtipo de EVENT_KINDS (5k, half, triathlon…). */
  subtype: z.string().max(40).nullish(),
  distanceM: z.number().nonnegative().nullish(),
  location: z.string().max(200).nullish(),
  goal: z.string().max(2000).nullish(),
  notes: z.string().max(10_000).nullish(),
});
export type EventInput = z.infer<typeof EventInput>;

export const EventPatch = EventInput.partial();

/** Nota del calendario: para el atleta, la entrenadora o la IA que lee el calendario. */
export const NoteInput = z.object({
  date: isoDate,
  title: z.string().min(1).max(200),
  body: z.string().max(10_000).nullish(),
});
export type NoteInput = z.infer<typeof NoteInput>;
export const NotePatch = NoteInput.partial();
export type NotePatch = z.infer<typeof NotePatch>;
export type EventPatch = z.infer<typeof EventPatch>;

export const ManualActivityInput = z.object({
  sport: Sport,
  startTime: z.string().datetime({ offset: true }),
  title: z.string().max(200).optional(),
  durationS: z.number().positive(),
  distanceM: z.number().nonnegative().nullish(),
  avgHr: z.number().positive().nullish(),
  avgPower: z.number().positive().nullish(),
  rpe: z.number().min(1).max(10).nullish(),
  notes: z.string().max(10_000).nullish(),
});
export type ManualActivityInput = z.infer<typeof ManualActivityInput>;

export const ProfilePatch = AthleteThresholds.extend({
  name: z.string().min(1).max(200).optional(),
  timeZone: z.string().max(64).optional(),
});
export type ProfilePatch = z.infer<typeof ProfilePatch>;
