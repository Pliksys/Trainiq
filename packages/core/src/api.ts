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
  /** Vincular/desvincular una actividad realizada. */
  activityId: z.string().uuid().nullish(),
  /** Lo hecho en el modo «Iniciar entrenamiento» (fuerza y movilidad). */
  strengthResult: StrengthResult.nullish(),
});
export type WorkoutPatch = z.infer<typeof WorkoutPatch>;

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
