import type { AiLine, Alert, AlertSettings, BodyComposition, Consistency, HomeTrack, SleepPhase, DailyMetricsDetails, DailyMetricsSeries, FuelingPlan, FuelingSettings, FuelProduct, GarminFitness, GarminHome, GearKind, Macros, PlanContent, PlanRequest, Vo2Week, WeatherDay, WeatherPlace, WeatherTip, WeighInSource } from "@trainiq/core";
import type { ActivityAnalysis, AthleteType, Compliance, Gender, Locale, GarminHrThresholds, PmcDay, RunPaceSource, Sport, StepCompliance, StrengthResult, StrengthWorkout, WorkoutStructure, ZoneSettings } from "@trainiq/core";

/** Tipos de las respuestas de la API (fechas como string ISO). */

export interface User {
  id: string;
  email: string;
  name: string;
  timeZone: string;
  gender?: Gender | null;
  athleteType?: AthleteType | null;
  /** YYYY-MM-DD */
  birthDate?: string | null;
  locale?: Locale;
  /** Proyecto de Claude del coach (https://claude.ai/project/…). */
  claudeProjectUrl?: string | null;
  /** Foto de perfil (data URL), solo en GET/PATCH /api/me. */
  avatar?: string | null;
  /** Edad calculada con la fecha de nacimiento. */
  age?: number | null;
  ftp: number | null;
  lthr: number | null;
  maxHr: number | null;
  restHr: number | null;
  thresholdPace: number | null;
  css: number | null;
  weightKg: number | null;
  heightCm?: number | null;
  zones: ZoneSettings | null;
  autoThresholds?: { runCp?: boolean; bikeFtp?: boolean; runPace?: RunPaceSource | null } | null;
  /** athlete | admin: el admin ve «Admin» en el menú del perfil. */
  role?: UserRole;
  /** Localidad para el tiempo (Ajustes → Perfil). */
  weatherPlace?: WeatherPlace | null;
}

export type UserRole = "athlete" | "admin";

// --- Admin -------------------------------------------------------------------

export type InvitationStatus = "pending" | "accepted" | "expired" | "revoked";

export interface Invitation {
  id: string;
  email: string;
  name: string | null;
  message: string | null;
  status: InvitationStatus;
  createdAt: string;
  /** Último envío del correo (null: solo se creó el enlace). */
  sentAt: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  invitedByName: string | null;
  acceptedUserName: string | null;
  /** Enlace para crear la cuenta, solo mientras está pendiente. */
  url: string | null;
}

export interface InvitationInput {
  email: string;
  name?: string | null;
  message?: string | null;
  /** false: solo crea el enlace, sin correo. */
  send?: boolean;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  lastSeenAt: string | null;
  avatar: string | null;
  activities: number;
  /** garmin, trainerplan, strava. */
  connections: string[];
  isYou: boolean;
}

export interface AdminSummary {
  signup: "invite" | "open";
  mail: boolean;
  users: number;
  pendingInvitations: number;
  expiredInvitations: number;
  /** Conexiones con error, sesión caducada o atrasadas. */
  connectionProblems: number;
}

export type ConnectionService = "garmin" | "trainerplan" | "strava" | "mapride";
export type ConnectionState = "ok" | "stale" | "reauth" | "error";

export interface AdminConnection {
  userId: string;
  userName: string;
  service: ConnectionService;
  state: ConnectionState;
  problem: boolean;
  account: string | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  detail: string | null;
  retry: boolean;
}

export interface SyncRun {
  id: string;
  at: string;
  ok: boolean;
  summary: string | null;
  error: string | null;
  durationMs: number | null;
}

export interface AdminJob {
  id: "garmin" | "trainerplan" | "email" | "push";
  label: string;
  every: string;
  startedAt: string;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  lastResult: string | null;
  runs: number;
  todayCount: number;
  todayDate: string | null;
}

export interface BackupRun {
  id: string;
  at: string;
  ok: boolean;
  sizeBytes: number | null;
  durationS: number | null;
  file: string | null;
  error: string | null;
}

export interface AdminSystem {
  jobs: AdminJob[];
  backups: { last: BackupRun | null; lastOk: BackupRun | null; late: boolean; recent: BackupRun[] };
  activity: { active7: number; active30: number; weeks: { week: string; n: number }[] };
  tests: { mail: boolean; push: boolean; pushDevices: number; email: string | null };
}

export interface AdminEvent {
  id: string;
  at: string;
  actorName: string;
  action: string;
  target: string | null;
  detail: string | null;
}

export interface InvitationInfo {
  email: string;
  name: string | null;
  invitedBy: string | null;
  expiresAt: string;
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
  /** Solo en el detalle: la principal y las partes extra (entreno hecho en varias partes). */
  activityIds?: string[];
  rpe: number | null;
  feel: number | null;
  athleteNotes: string | null;
}

/** Plantilla de la biblioteca de entrenos (duración, distancia y TSS estimados con los umbrales de ahora). */
export interface TemplateFolder {
  name: string;
  /** Plantillas que tiene. */
  count: number;
}

export interface WorkoutTemplate {
  id: string;
  folder: string | null;
  sport: Sport;
  title: string;
  description: string | null;
  coachNotes: string | null;
  structure: WorkoutStructure | null;
  strength: StrengthWorkout | null;
  videoUrl: string | null;
  plannedDurationS: number | null;
  plannedDistanceM: number | null;
  plannedTss: number | null;
  uses: number;
  createdAt: string;
  updatedAt: string;
  estimate: { durationS: number | null; distanceM: number | null; tss: number | null };
}

export interface ActivitySummary {
  id: string;
  sport: Sport;
  /** Bici virtual (rodillo, MapRide, Zwift…). */
  virtual?: boolean;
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
  /** Bici virtual (rodillo, MapRide, Zwift…). */
  virtual?: boolean;
  title: string | null;
  startTime: string;
  date: string;
  durationS: number;
  movingTimeS: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  elevationLossM?: number | null;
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
  /** Solo en el detalle (GET /api/activities/:id). */
  analysis?: ActivityAnalysis;
  /** Cumplimiento por pasos frente al entreno vinculado (solo en el detalle). */
  stepCompliance?: StepCompliance | null;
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
  temperature?: (number | null)[];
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
  /** Ajustes del plan de avituallamiento guardados (null: propuesto). */
  fueling?: FuelingSettings | null;
}

/** Tiempo de un día en la localidad del atleta (GET /api/weather). */
export interface DayWeather {
  day: WeatherDay;
  tips: WeatherTip[];
  /** Hay algún entreno de fuera ese día. */
  outdoor: boolean;
  outdoorTitle: string | null;
}

export interface EventWeather {
  eventId: string;
  date: string;
  name: string;
  day: Omit<WeatherDay, "hours">;
  tips: WeatherTip[];
}

export interface WeatherResponse {
  place: WeatherPlace | null;
  day: DayWeather | null;
  events: EventWeather[];
}

export type PlaceResult = WeatherPlace & { detail: string };

/** Plan de avituallamiento de una carrera o un entreno largo. */
export interface FuelingView {
  settings: FuelingSettings;
  /** Aún no guardado: son los valores propuestos. */
  suggested: boolean;
  plan: FuelingPlan;
  products: FuelProduct[];
  tempC: number | null;
}

export interface AlertsResponse {
  alerts: Alert[];
  settings: AlertSettings;
}

/** Gris pendiente, rojo no hecho; hecho, el color sale de `compliance` (verde/amarillo/naranja). */
export type WorkoutStatus = "planned" | "completed" | "missed";

export interface CalendarWorkout extends Workout {
  status: WorkoutStatus;
  /** Solo si está hecho: realizado frente a planificado. */
  compliance: Compliance | null;
  /** Lo hecho en total (si se hizo en varias partes, sumadas). */
  activity: ActivitySummary | null;
  /** Cada actividad vinculada (una o varias partes). */
  parts?: ActivitySummary[];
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

/** Un punto de la tendencia de las métricas diarias. */
export interface DailyMetricsTrendPoint {
  date: string;
  sleepSeconds: number | null;
  sleepScore: number | null;
  hrvLastNight: number | null;
  restingHr: number | null;
  bodyBatteryHigh: number | null;
  bodyBatteryChange: number | null;
  stressAvg: number | null;
  readiness: number | null;
}

/** Detalle de las métricas de un día (GET /api/metrics/:date). */
export interface DailyMetricsDay {
  metrics: DailyMetrics & { details: DailyMetricsDetails | null; updatedAt: string };
  series: DailyMetricsSeries | null;
  /** Los 28 días que acaban en ese (los que tienen datos). */
  trend: DailyMetricsTrendPoint[];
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
  /** Lo planificado más lo hecho sin plan. Falta en respuestas guardadas de antes de la 0.60.0. */
  expectedDurationS?: number;
  expectedDistanceM?: number;
  expectedTss?: number;
  plannedDurationS: number;
  completedDurationS: number;
  plannedDistanceM: number;
  completedDistanceM: number;
  plannedTss: number;
  completedTss: number;
}

export interface WeekTotals {
  /** Lo planificado más lo hecho sin plan. Falta en respuestas guardadas de antes de la 0.60.0. */
  expectedDurationS?: number;
  expectedTss?: number;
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

/** Carga por semanas y eventos alrededor de una fecha (franja de la temporada del calendario). */
export interface Season {
  from: string;
  to: string;
  today: string;
  weeks: { week: string; completedTss: number; pendingTss: number }[];
  events: { id: string; date: string; name: string; priority: TrainingEvent["priority"] }[];
}

export interface FitnessDay extends PmcDay {
  projected: boolean;
}

export interface SportTotals {
  /** Lo planificado más lo hecho sin plan. Falta en respuestas guardadas de antes de la 0.60.0. */
  expectedDurationS?: number;
  expectedDistanceM?: number;
  expectedTss?: number;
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

export interface RecoveryDay {
  date: string;
  sleepSeconds: number | null;
  sleepScore: number | null;
  hrvLastNight: number | null;
  hrvWeeklyAvg: number | null;
  hrvStatus: string | null;
  restingHr: number | null;
  bodyBatteryHigh: number | null;
}

/** Pantalla «Forma» (GET /api/form). */
export interface FormReport {
  today: string;
  form: { ctl: number; atl: number; tsb: number; rampRate: number; status: FormStatus; summary: string };
  pmc: { date: string; tss: number; ctl: number; atl: number; tsb: number; projected: boolean }[];
  events: (TrainingEvent & {
    daysToGo: number;
    projected: { ctl: number; atl: number; tsb: number } | null;
    outlook: { level: "good" | "tired" | "too_fresh" | "unknown"; text: string };
  })[];
  /** La más reciente primero. */
  recovery: RecoveryDay[];
  loadBySport: { sport: Sport; tss: number; durationS: number; count: number }[];
}

/** Pantalla «Esta semana» (GET /api/week). */
export interface WeekReport extends PeriodSummary {
  today: string;
  days: {
    date: string;
    workouts: {
      id: string;
      sport: Sport;
      title: string;
      plannedDurationS: number | null;
      plannedDistanceM: number | null;
      plannedTss: number | null;
      status: WorkoutStatus;
      compliance: CalendarWorkout["compliance"];
      activity: ActivitySummary | null;
    }[];
    unplanned: ActivitySummary[];
    events: { id: string; name: string; priority: "A" | "B" | "C" | null }[];
    notes: string[];
  }[];
}

export type AiKind = "form" | "week" | "activity" | "daily";

export interface AiAnalysis {
  kind: AiKind;
  ref: string;
  summary: string;
  /** Markdown sencillo. */
  body: string;
  coachNote: string;
  model: string;
  createdAt: string;
}

/** Propuesta de semana de Coach › Planificar. */
export interface AiPlan {
  id: string;
  weekStart: string;
  /** revisions: la conversación al ajustar (lo que pidió el atleta y lo que contestó el coach). */
  options: PlanRequest & { weekStart: string; revisions?: { message: string; reply?: string; at: string }[] };
  status: "waiting" | "generating" | "proposed" | "applied" | "discarded" | "error";
  content: PlanContent | null;
  error: string | null;
  appliedWorkoutIds: string[] | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlanPrep {
  weekStart: string;
  thisWeek: string;
  nextWeek: string;
  isoWeek: string;
  sports: Sport[];
  /** published: entrenos publicados esa semana (0 = aún no; -1 = TrainerPlan no responde). */
  trainerplan: { connected: boolean; published: number } | null;
  cerebro: { connected: boolean; kind: "github" | "trainiq"; path: string } | null;
}

export interface AiStatus {
  available: boolean;
  /** Clave con la que se llama: la propia del atleta, la del servidor (solo el dueño) o ninguna. */
  keySource: "own" | "server" | null;
  hasOwnKey: boolean;
  /** No puede usar la del servidor: necesita su propia clave. */
  needsOwnKey: boolean;
  enabled: boolean;
  model: string;
  /** Modelo que se usa ahora en cada tarea: el último de la familia elegida. */
  analysisModel: string;
  planModel: string;
  analysisLine: AiLine;
  planLine: AiLine;
  /** Último modelo de cada familia, con su coste mensual estimado (USD) para cada tarea. */
  models: { line: AiLine; id: string; label: string; hint: string; analyses: number; plans: number; priceKnown: boolean }[];
  /** Coste mensual aproximado con los modelos elegidos (USD). */
  estimate: { analyses: number; plans: number; total: number };
  dailyLimit: number;
  last24h: number;
  month: { calls: number; plans: number; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number; projectedUsd: number };
}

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
  garmin: GarminHome | null;
  weight: WeightHome | null;
  /** Lo que le queda por comer hoy. `suggested`: aún no ha puesto sus objetivos. */
  nutrition: { goal: Macros; eaten: Macros; left: Macros; suggested: boolean };
}

/** Lo que pinta Inicio además de la portada (GET /api/home). */
export interface HomeDetail {
  today: string;
  /** Sesiones hechas hoy, por id de actividad: recorrido y perfil. */
  tracks: Record<string, HomeTrack>;
  /** Actividad cuyo relieve va de fondo (la de hoy con GPS o la última que tenga). */
  terrain: string | null;
  /** La última noche: [minuto inicial, minuto final, fase] desde que te duermes. */
  night: { date: string; levels: [number, number, SleepPhase][] } | null;
  /** Body Battery del día en tramos de `stepMin` minutos desde las 0:00. */
  bodyBattery: { date: string; stepMin: number; values: (number | null)[]; wake: number | null } | null;
  consistency: Consistency;
}

/** Un pesaje con su composición (estimada) y la media de los 7 días que acaban en él. */
export interface WeighIn extends BodyComposition {
  id: string;
  measuredAt: string;
  date: string;
  weightKg: number;
  impedance: number | null;
  source: WeighInSource;
  avg7: { weightKg: number; fatPct: number | null; muscleKg: number | null };
}

export interface WeightReport {
  today: string;
  /** Del más antiguo al más reciente. */
  entries: WeighIn[];
  /** El último, aunque quede fuera del periodo. */
  latest: WeighIn | null;
  ftp: number | null;
  heightCm: number | null;
  /** Lo que falta en el perfil para estimar la composición. */
  missing: ("heightCm" | "birthDate" | "gender")[];
}

export interface WeightHome {
  latest: WeighIn;
  /** Cambio de la media de 7 días respecto a hace 30 días. */
  change30: number | null;
  /** Media de 7 días de cada día con pesaje (90 días). */
  trend: { date: string; weightKg: number; avg: number }[];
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
  /** Imágenes (rutas de la web o URL); con dos, se alternan como un GIF. */
  images: string[];
  /** Solo al crear un ejercicio propio: su imagen o GIF. */
  imageUrl?: string | null;
  /** Vista previa 3D de MoveKit; solo llega al admin que activa la prueba. */
  movekit?: { videoUrl: string; posterUrl: string };
  /** Ejercicio equivalente de Garmin (para enviar la fuerza al reloj); null = el de su categoría. */
  garmin?: { category: string; name: string } | null;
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
  /** Enviar también lo importado de TrainerPlan. */
  pushTrainerPlan?: boolean;
  workoutsPushedAt?: string | null;
  workoutsError?: string | null;
  /** Entrenos de hoy en adelante que Trainiq tiene en Garmin. */
  pushedWorkouts?: number;
  /** Subir a Garmin la fuerza y movilidad completadas en Trainiq sin grabarlas con el reloj. */
  pushActivities?: boolean;
  activitiesError?: string | null;
  /** Sesiones que Trainiq ha subido a Garmin. */
  uploadedActivities?: number;
  /** Importación de histórico en segundo plano (la última, si la hubo desde el arranque). */
  backfill?: GarminBackfill | null;
}

/** pending: se puede enviar; uploaded: la subió Trainiq; watch: está la del reloj; unavailable: no se puede. */
export interface GarminSessionStatus {
  state: "pending" | "uploaded" | "watch" | "unavailable";
  uploadedAt: string | null;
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
  /** VO₂máx según Garmin: el actual, el de hace 30 días y su evolución semanal. */
  vo2max: (NonNullable<GarminFitness["vo2max"]> & { history: Vo2Week[] }) | null;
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
  /** Dónde está: en un repositorio de GitHub o guardado en Trainiq. */
  kind: "github" | "trainiq";
  repo: string;
  branch: string;
  connectedAt: string;
}

export interface CerebroStatus {
  /** El servidor puede conectar cerebros (tiene clave de cifrado). */
  available: boolean;
  connection: CerebroConnection | null;
  /** Creación en curso del cerebro en Trainiq (asistente con IA). */
  creating: { running: boolean; error: string | null } | null;
}

export interface CerebroVersion {
  id: string;
  path: string;
  author: "atleta" | "atleta-ia" | "claude" | string;
  message: string;
  createdAt: string;
  deleted: boolean;
  size: number;
}

export interface CerebroImport {
  imported: number;
  skipped: { path: string; reason: string }[];
  repo: string;
  branch: string;
}

export interface CerebroSearch {
  query: string;
  /** line 0 = coincide el nombre del archivo. */
  matches: { path: string; line: number; text: string }[];
  truncated: boolean;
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

/** URL que abre una conversación nueva de Claude con la pregunta escrita. */
export const claudeUrl = (text: string) => `https://claude.ai/new?q=${encodeURIComponent(text)}`;

/**
 * Cómo abrir Claude con una tarea del coach: con proyecto, se abre el proyecto y la tarea se
 * copia para pegarla (un enlace no puede dejarla escrita dentro de un proyecto); sin él, un
 * chat nuevo con la tarea ya escrita.
 */
export function claudeOpen(text: string, projectUrl?: string | null): { url: string; copy: boolean } {
  return projectUrl ? { url: projectUrl, copy: true } : { url: claudeUrl(text), copy: false };
}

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

/** Calendario suscribible (.ics): enlace privado o null si está desactivado. */
export interface CalendarFeedStatus {
  url: string | null;
}

export interface PushStatus {
  available: boolean;
  /** Hora del aviso diario (HH:MM) o null si está apagado. */
  dailyTime: string | null;
  devices: number;
}

export interface EmailDailyStatus {
  /** El servidor tiene configurado el envío. */
  available: boolean;
  enabled: boolean;
  time: string;
  /** Null: el correo de la cuenta. */
  address: string | null;
  includeYesterday: boolean;
  accountEmail: string;
}

/** Una pieza de material con sus km (GET /api/gear). */
export interface Gear {
  id: string;
  kind: GearKind;
  defaultSport: "run" | "walk" | "hike" | "bike" | "mtb" | null;
  brand: string | null;
  model: string | null;
  name: string | null;
  purchasedOn: string | null;
  startKm: number;
  maxKm: number | null;
  notifyKm: number | null;
  notifiedAt: string | null;
  retiredAt: string | null;
  createdAt: string;
  label: string;
  totalKm: number;
  activityCount: number;
  lastUsed: string | null;
  progress: { pct: number; over: boolean } | null;
  alert: boolean;
}
