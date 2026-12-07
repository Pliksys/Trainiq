import type { Compliance, GarminHrThresholds, PmcDay, RunPaceSource, Sport, StrengthResult, StrengthWorkout, WorkoutStructure, ZoneSettings } from "@trainiq/core";

/** Tipos de las respuestas de la API (fechas como string ISO). */

export interface User {
  id: string;
  email: string;
  name: string;
  timeZone: string;
  ftp: number | null;
  lthr: number | null;
  maxHr: number | null;
  restHr: number | null;
  thresholdPace: number | null;
  css: number | null;
  weightKg: number | null;
  zones: ZoneSettings | null;
  autoThresholds?: { runCp?: boolean; bikeFtp?: boolean; runPace?: RunPaceSource | null } | null;
}

export interface Workout {
  id: string;
  date: string;
  position: number;
  sport: Sport;
  title: string;
  description: string | null;
  coachNotes: string | null;
  structure: WorkoutStructure | null;
  strength: StrengthWorkout | null;
  /** Vídeo del entreno (YouTube, TikTok, Instagram u otro enlace). */
  videoUrl?: string | null;
  /** Lo hecho en el modo «Iniciar entrenamiento». */
  strengthResult?: StrengthResult | null;
  plannedDurationS: number | null;
  plannedDistanceM: number | null;
  plannedTss: number | null;
  plannedIf: number | null;
  activityId: string | null;
  rpe: number | null;
  feel: number | null;
  athleteNotes: string | null;
}

export interface ActivitySummary {
  id: string;
  sport: Sport;
  title: string | null;
  startTime: string;
  durationS: number;
  distanceM: number | null;
  tss: number | null;
  intensityFactor: number | null;
  avgHr: number | null;
  avgPower: number | null;
  normalizedPower: number | null;
  avgSpeed: number | null;
  elevationGainM?: number | null;
  /** Trabajo mecánico (kJ) si hay potencia. */
  workKj?: number | null;
  rpe?: number | null;
  source: "fit" | "garmin" | "manual";
}

export interface Lap {
  startOffsetS: number;
  durationS: number;
  distanceM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgPower: number | null;
  avgSpeed: number | null;
  avgCadence: number | null;
}

export interface Activity {
  id: string;
  source: "fit" | "garmin" | "manual";
  sport: Sport;
  title: string | null;
  startTime: string;
  date: string;
  durationS: number;
  movingTimeS: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  avgSpeed: number | null;
  avgCadence: number | null;
  calories: number | null;
  tss: number | null;
  intensityFactor: number | null;
  tssMethod: string | null;
  rpe: number | null;
  notes: string | null;
  laps?: Lap[] | null;
}

export interface Streams {
  t: number[];
  hr?: (number | null)[];
  power?: (number | null)[];
  speed?: (number | null)[];
  cadence?: (number | null)[];
  altitude?: (number | null)[];
  distance?: (number | null)[];
  lat?: (number | null)[];
  lng?: (number | null)[];
}

export interface TrainingEvent {
  id: string;
  date: string;
  name: string;
  type: "race" | "test" | "camp" | "other";
  priority: "A" | "B" | "C" | null;
  sport: Sport | null;
  /** Subtipo de EVENT_KINDS (5k, half, triathlon…). */
  subtype: string | null;
  distanceM: number | null;
  location: string | null;
  goal: string | null;
  notes: string | null;
}

/** Gris pendiente, rojo no hecho; hecho, el color sale de `compliance` (verde/amarillo/naranja). */
export type WorkoutStatus = "planned" | "completed" | "missed";

export interface CalendarWorkout extends Workout {
  status: WorkoutStatus;
  /** Solo si está hecho: realizado frente a planificado. */
  compliance: Compliance | null;
  activity: ActivitySummary | null;
}

/** Métricas diarias de Garmin (el sueño es el de la noche que acaba ese día). */
export interface DailyMetrics {
  date: string;
  sleepSeconds: number | null;
  deepSleepSeconds: number | null;
  lightSleepSeconds: number | null;
  remSleepSeconds: number | null;
  awakeSleepSeconds: number | null;
  sleepScore: number | null;
  sleepStart: string | null;
  sleepEnd: string | null;
  bodyBatteryHigh: number | null;
  bodyBatteryLow: number | null;
  restingHr: number | null;
  hrvLastNight: number | null;
  hrvWeeklyAvg: number | null;
  hrvStatus: string | null;
}

export interface CalendarDay {
  date: string;
  metrics?: DailyMetrics | null;
  workouts: CalendarWorkout[];
  activities: ActivitySummary[];
  events: TrainingEvent[];
  /** Notas del día (para la entrenadora o la IA). */
  notes: CalendarNote[];
}

export interface CalendarNote {
  id: string;
  date: string;
  title: string;
  body: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SportWeekTotals {
  plannedDurationS: number;
  completedDurationS: number;
  plannedDistanceM: number;
  completedDistanceM: number;
  plannedTss: number;
  completedTss: number;
}

export interface WeekTotals {
  plannedTss: number;
  completedTss: number;
  plannedDurationS: number;
  completedDurationS: number;
  completedDistanceM: number;
  elevationGainM: number;
  workKj: number;
  bySport: Partial<Record<Sport, SportWeekTotals>>;
  /** CTL/ATL/TSB al final de la semana (proyectado si es futuro). */
  fitness: { ctl: number; atl: number; tsb: number; projected: boolean } | null;
}

export interface SearchResults {
  workouts: { id: string; date: string; sport: Sport; title: string; description: string | null; activityId: string | null }[];
  activities: { id: string; date: string; sport: Sport; title: string | null; durationS: number; distanceM: number | null }[];
}

export interface CalendarResponse {
  from: string;
  to: string;
  today: string;
  days: CalendarDay[];
  weeks: Record<string, WeekTotals>;
}

export interface FitnessDay extends PmcDay {
  projected: boolean;
}

export interface SportTotals {
  sport: Sport;
  plannedDurationS: number;
  plannedDistanceM: number;
  plannedTss: number;
  completedDurationS: number;
  completedDistanceM: number;
  completedTss: number;
  count: number;
}

export interface PeriodSummary {
  from: string;
  to: string;
  bySport: SportTotals[];
  totals: Omit<SportTotals, "sport">;
  compliance: { planned: number; completed: number; missed: number; pct: number | null };
}

export type FormStatus = "fresh" | "neutral" | "optimal" | "high_risk" | "transition";

export interface Dashboard {
  today: string;
  athlete: Pick<User, "name" | "ftp" | "lthr" | "thresholdPace" | "css" | "weightKg">;
  form: { ctl: number; atl: number; tsb: number; rampRate: number; status: FormStatus };
  pmc: FitnessDay[];
  week: PeriodSummary & { days: CalendarDay[] };
  previousWeek: PeriodSummary;
  upcomingEvents: (TrainingEvent & { daysToGo: number })[];
  nextKeyEvent: (TrainingEvent & { daysToGo: number; projectedForm: FitnessDay | null }) | null;
  recentActivities: ActivitySummary[];
}

export interface Exercise {
  id: string;
  ownerId: string | null;
  name: string;
  category: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  equipment: string[];
  unilateral: boolean;
  defaultMeasure: "reps" | "time" | "distance";
  instructions: string | null;
  videoUrl: string | null;
}

export interface ApiToken {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

/** App conectada por OAuth (p. ej. el conector de claude.ai). */
export interface OAuthConnection {
  clientId: string;
  name: string;
  connectedAt: string;
  lastUsedAt: string | null;
}

export interface OAuthAuthorizeParams {
  client_id: string;
  redirect_uri: string;
  response_type: "code";
  code_challenge: string;
  code_challenge_method: "S256";
  state?: string;
  scope?: string;
  resource?: string;
}

export interface UploadResult {
  results: { file: string; activityId?: string; duplicate?: boolean; matchedWorkoutId?: string | null; error?: string }[];
}

export interface GarminStatus {
  /** El servidor tiene el puente de Garmin configurado. */
  available: boolean;
  connected: boolean;
  displayName?: string | null;
  status?: "connected" | "reauth";
  connectedAt?: string;
  lastSyncAt?: string | null;
  lastError?: string | null;
  importedCount?: number;
  /** Enviar los entrenos estructurados de los próximos 14 días al calendario de Garmin (reloj). */
  pushWorkouts?: boolean;
  workoutsPushedAt?: string | null;
  workoutsError?: string | null;
  /** Entrenos de hoy en adelante que Trainiq tiene en Garmin. */
  pushedWorkouts?: number;
  /** Importación de histórico en segundo plano (la última, si la hubo desde el arranque). */
  backfill?: GarminBackfill | null;
}

export interface GarminBackfill {
  running: boolean;
  days: number;
  startedAt: string;
  finishedAt: string | null;
  total: number | null;
  done: number;
  imported: number;
  /** Carreras ya importadas a las que se les ha recuperado la potencia de Stryd. */
  refreshed: number;
  failed: number;
  error: string | null;
}

export type GarminConnectResult = { status: "connected"; displayName: string | null } | { status: "mfa_required"; mfaSession: string };

/** Strava como aviso de actividades nuevas (los datos siguen viniendo de Garmin). */
export interface StravaStatus {
  available: boolean;
  connected: boolean;
  athleteName?: string | null;
  connectedAt?: string;
  lastEventAt?: string | null;
}

export interface GarminAutoSyncResult {
  ran: boolean;
  imported: number;
  failed: number;
}

export interface GarminSyncResult {
  imported: number;
  skipped: number;
  failed: number;
  from: string;
  to: string;
  errors: string[];
}

/** Mejores marcas de una actividad (`GET /api/activities/:id/peaks`). */
export interface ActivityPeaks {
  power: { durationS: number; value: number }[];
  heartRate: { durationS: number; value: number }[];
  /** m/s */
  speed: { durationS: number; value: number }[];
  distance: { distanceM: number; timeS: number }[];
}

/** Pestaña «Rendimiento» (GET /api/performance). */
export interface CpEstimate {
  cp: number;
  wPrime: number;
  points: { durationS: number; power: number }[];
  r2: number;
}

export interface Performance {
  windowDays: number;
  today: string;
  auto: { runCp: boolean; bikeFtp: boolean; runPace: RunPaceSource | null; hrFromGarmin: boolean };
  inUse: {
    runCp: number | null;
    bikeFtp: number | null;
    runPace: number | null;
    hr: Record<"default" | "run" | "bike" | "swim", { lthr: number | null; maxHr: number | null; restHr: number | null }>;
  };
  /** FC máxima, en reposo y umbral de lactato por deporte según Garmin (última vez que se pidió). */
  garminHr: (GarminHrThresholds & { fetchedAt: string | null }) | null;
  /** Cambios aplicados por el modo automático en esta consulta. */
  applied: string[];
  runCp: CpEstimate | null;
  bikeFtp: CpEstimate | null;
  runCurve: { durationS: number; power: number }[];
  bikeCurve: { durationS: number; power: number }[];
  vdot: { vdot: number; distanceM: number; timeS: number; activityId: string; date: string; title: string | null } | null;
  predictions: { key: string; label: string; distanceM: number; timeS: number; paceS: number }[];
  paceSources: { id: RunPaceSource; label: string; paceS: number | null }[];
  bestEfforts: { distanceM: number; timeS: number; activityId: string; date: string; title: string | null }[];
  history: { date: string; runCp: number | null; bikeFtp: number | null; vdot: number | null }[];
}

// --- Cerebro y coach --------------------------------------------------------

export interface CerebroConnection {
  repo: string;
  branch: string;
  connectedAt: string;
}

export interface CerebroStatus {
  /** El servidor puede conectar cerebros (tiene clave de cifrado). */
  available: boolean;
  connection: CerebroConnection | null;
}

export interface CerebroSection {
  key: "block" | "week" | "decisions" | "goals" | "health" | string;
  title: string;
  path: string;
  content: string;
}

export interface CerebroOverview extends CerebroConnection {
  sections: CerebroSection[];
  files: { path: string; size: number }[];
}

/**
 * Tareas para el «coach» (Claude con la suscripción del atleta y el conector MCP de
 * Trainiq). `command` es el prompt del MCP como comando de Claude Code (con el servidor
 * MCP llamado «Trainiq»); `text`, la pregunta para abrirla en el chat de Claude.
 */
export const COACH_PROMPTS: { title: string; command: string; text: string }[] = [
  {
    title: "¿Cómo va la semana?",
    command: "/mcp__Trainiq__estado_semana",
    text: "Con el conector de Trainiq, revisa cómo va mi semana: planificado frente a hecho, carga y forma, sueño y VFC, y qué queda. Si tengo cerebro conectado, lee antes su CLAUDE.md y el bloque actual. No cambies nada.",
  },
  {
    title: "Revisión semanal",
    command: "/mcp__Trainiq__revision_semanal",
    text: "Con el conector de Trainiq, prepara el borrador de la revisión de la última semana terminada siguiendo la plantilla y las revisiones anteriores de mi cerebro (lee antes su CLAUDE.md). No guardes nada.",
  },
  {
    title: "Proponer la semana que viene",
    command: "/mcp__Trainiq__proponer_semana",
    text: "Con el conector de Trainiq, propón la semana que viene según el bloque actual, las decisiones vigentes y las reglas de planificación de mi cerebro (lee antes su CLAUDE.md) y mi estado de forma. No crees entrenos sin que te lo confirme.",
  },
  {
    title: "Pasar el plan de la entrenadora",
    command: "/mcp__Trainiq__pasar_plan_entrenadora",
    text: "Con el conector de Trainiq, pasa a Trainiq (mi calendario maestro) el plan que mi entrenadora ha publicado para la semana que viene en TrainerPlan: compáralo con lo que ya hay, enséñame cada sesión tal como quedaría y créalas solo cuando te lo confirme, sin duplicar.",
  },
  {
    title: "Preparar la próxima competición",
    command: "/mcp__Trainiq__preparar_competicion",
    text: "Con el conector de Trainiq, analiza cómo llego a mi próxima competición y qué ajustarías hasta entonces, teniendo en cuenta mi cerebro (lee antes su CLAUDE.md). No cambies nada.",
  },
];

/** URL que abre una conversación nueva de Claude con la pregunta escrita. */
export const claudeUrl = (text: string) => `https://claude.ai/new?q=${encodeURIComponent(text)}`;

export interface GarminWorkoutsPush {
  pushed: number;
  deleted: number;
  failed: number;
  errors: string[];
}

// --- TrainerPlan ------------------------------------------------------------

export interface TrainerPlanConnection {
  athleteId: string;
  athleteName: string | null;
  /** Días ISO (1 = lunes … 7 = domingo) que se importan de cada disciplina. */
  rules: { run: number[]; bike: number[]; swim: number[] };
  connectedAt: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface TrainerPlanStatus {
  available: boolean;
  connection: TrainerPlanConnection | null;
}

export interface TrainerPlanSyncResult {
  created: number;
  updated: number;
  deleted: number;
  from: string;
  to: string;
}
