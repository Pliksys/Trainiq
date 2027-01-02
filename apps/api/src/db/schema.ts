import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type {
  AlertSettings,
  EntryUnit,
  FoodPortion,
  FoodSource,
  FoodUnit,
  Meal,
  Nutrients,
  NutritionGoal,
  NutritionTargets,
  MenuItem,
  NutritionWeekPlan,
  FuelProduct,
  FuelingSettings,
  WeatherPlace,
  WeighInSource,
  AutoThresholds,
  BestEffort,
  ExerciseCategory,
  GarminExercise,
  GarminFitness,
  GarminHrThresholds,
  Equipment,
  DailyMetricsDetails,
  DailyMetricsSeries,
  MuscleGroup,
  PowerPoint,
  Sport,
  StrengthResult,
  StrengthWorkout,
  TrainerPlanRules,
  WorkoutStructure,
  ZoneKind,
  ZoneSeconds,
  ZoneSettings,
} from "@trainiq/core";

/** Ingrediente de una receta, con los valores del alimento al añadirlo. */
export interface RecipeItem {
  foodId: string;
  name: string;
  brand: string | null;
  amount: number;
  unit: FoodUnit;
  per100: Nutrients;
}

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  timeZone: text("time_zone").notNull().default("Europe/Madrid"),
  // Umbrales
  ftp: real("ftp"),
  lthr: real("lthr"),
  maxHr: real("max_hr"),
  restHr: real("rest_hr"),
  thresholdPace: real("threshold_pace"),
  css: real("css"),
  /** El del último pesaje (`weigh_ins`). */
  weightKg: real("weight_kg"),
  heightCm: real("height_cm"),
  /** Zonas de FC, potencia y ritmo por disciplina (ZoneSettings de core). */
  zones: jsonb("zones").$type<ZoneSettings>(),
  /** Umbrales que se actualizan solos con los entrenos (pestaña «Rendimiento»). */
  autoThresholds: jsonb("auto_thresholds").$type<AutoThresholds>(),
  // Perfil
  gender: text("gender").$type<"male" | "female" | "other" | "undisclosed">(),
  athleteType: text("athlete_type").$type<"triathlete" | "duathlete" | "runner" | "cyclist" | "swimmer" | "multisport">(),
  birthDate: date("birth_date", { mode: "string" }),
  locale: text("locale").notNull().default("es"),
  /** Proyecto de Claude donde el atleta lleva las conversaciones del coach (Coach › Con Claude). */
  claudeProjectUrl: text("claude_project_url"),
  /** Análisis con IA (Atleta IA, forma, semana, consejo del correo). */
  aiEnabled: boolean("ai_enabled").notNull().default(true),
  /** Modelo para los análisis y para planificar (null = el del servidor). */
  aiAnalysisModel: text("ai_analysis_model"),
  aiPlanModel: text("ai_plan_model"),
  /** Clave propia de la API de Anthropic, cifrada (cada atleta paga su IA). */
  aiKeyEnc: text("ai_key_enc"),
  /** Calendario suscribible (.ics): valor aleatorio del que sale el enlace (null = desactivado). */
  calendarFeedNonce: text("calendar_feed_nonce"),
  /** athlete | admin (el admin gestiona invitaciones y usuarios en «Admin»). */
  role: text("role").$type<"athlete" | "admin">().notNull().default("athlete"),
  /** Prueba temporal de los vídeos 3D de MoveKit (solo cuenta si es admin). */
  movekitPreview: boolean("movekit_preview").notNull().default(false),
  /** Último uso de la web, la app o el MCP (se apunta como mucho cada pocos minutos). */
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  /** Localidad para el tiempo (solo la ciudad y sus coordenadas). */
  weatherPlace: jsonb("weather_place").$type<WeatherPlace>(),
  /** Productos propios para el avituallamiento (geles, bebidas…). Null: los de ejemplo. */
  fuelProducts: jsonb("fuel_products").$type<FuelProduct[]>(),
  /** Objetivos de nutrición (Nutrición › Objetivos). Null: los propuestos con su peso. */
  nutritionTargets: jsonb("nutrition_targets").$type<NutritionTargets>(),
  /** Plan de nutrición: bajar, mantener o subir. Null: sin plan, valen los objetivos fijos. */
  nutritionGoal: jsonb("nutrition_goal").$type<NutritionGoal>(),
  /** Avisos inteligentes: cuáles están apagados y si llegan al móvil. Null: todos y a las 19:00. */
  alertSettings: jsonb("alert_settings").$type<AlertSettings>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Foto de perfil (data URL de una imagen pequeña), aparte para no cargarla con el usuario. */
export const userAvatars = pgTable("user_avatars", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  dataUrl: text("data_url").notNull(),
  updatedAt: updatedAt(),
});

/** Correo diario con el entreno del día. */
export const emailDaily = pgTable("email_daily", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  time: text("time").notNull().default("06:30"),
  /** Null: el correo de la cuenta. */
  address: text("address"),
  includeYesterday: boolean("include_yesterday").notNull().default(true),
  lastSentOn: date("last_sent_on", { mode: "string" }),
});

/**
 * Análisis de la IA guardados: uno por tipo y referencia (forma: día; semana: lunes;
 * actividad: id; consejo: día). `inputHash` dice si los datos han cambiado desde entonces.
 */
export const aiAnalyses = pgTable(
  "ai_analyses",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    ref: text("ref").notNull(),
    inputHash: text("input_hash").notNull(),
    /** { summary, body (Markdown), coachNote? } */
    content: jsonb("content").$type<{ summary: string; body: string; coachNote?: string | null }>().notNull(),
    model: text("model").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.ref] })],
);

/**
 * Propuestas de semana de Atleta IA (Coach › Planificar). Se generan en segundo plano
 * (`generating` → `proposed` o `error`) y el atleta las aplica o descarta.
 */
export const aiPlans = pgTable(
  "ai_plans",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    options: jsonb("options").$type<Record<string, unknown>>().notNull(),
    status: text("status").notNull().default("generating"),
    content: jsonb("content").$type<Record<string, unknown>>(),
    error: text("error"),
    /** Entrenos creados al aplicarla. */
    appliedWorkoutIds: jsonb("applied_workout_ids").$type<string[]>(),
    model: text("model"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_plans_user_idx").on(t.userId, t.createdAt)],
);

/**
 * Cerebro guardado en Trainiq (para quien no usa GitHub): los archivos Markdown de cada
 * atleta, como un repositorio. Cada cambio guarda la versión anterior en `cerebro_versions`.
 */
export const cerebroFiles = pgTable(
  "cerebro_files",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    content: text("content").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.path] })],
);

/** Historial del cerebro de Trainiq: el contenido de cada archivo tras cada cambio. */
export const cerebroVersions = pgTable(
  "cerebro_versions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    /** Contenido tras el cambio (null = borrado). */
    content: text("content"),
    /** Quién lo cambió: atleta, atleta-ia (planificador o creación) o claude (MCP). */
    author: text("author").notNull(),
    message: text("message").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("cerebro_versions_user_idx").on(t.userId, t.path, t.createdAt)],
);

/** Cada llamada a la IA (consumo del mes y límite diario). */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ai_usage_user_idx").on(t.userId, t.createdAt)],
);

/** Tokens personales (MCP, scripts). Se guarda solo el hash SHA-256. */
export const apiTokens = pgTable("api_tokens", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  /** Primeros caracteres del token, para reconocerlo en la lista. */
  prefix: text("prefix").notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  /** Tokens emitidos por OAuth (conectores de Claude): app y caducidad. */
  clientId: text("client_id").references(() => oauthClients.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Aplicaciones registradas por OAuth (registro dinámico, RFC 7591): p. ej. Claude. */
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: createdAt(),
});

/** Códigos de autorización (un solo uso, 10 min, PKCE S256). Solo el hash. */
export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** Tokens de refresco (rotan en cada uso). Solo el hash. */
export const oauthRefreshTokens = pgTable("oauth_refresh_tokens", {
  id: id(),
  tokenHash: text("token_hash").notNull().unique(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
});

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

/** Series a 1 Hz (o la frecuencia del fichero), alineadas por índice con `t`. */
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
  /** °C del sensor del reloj. */
  temperature?: (number | null)[];
}

/** Actividad realizada (de Garmin, de un .fit subido o manual). */
export const activities = pgTable(
  "activities",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: text("source").$type<"fit" | "garmin" | "manual">().notNull(),
    /** Id en el origen (p. ej. activityId de Garmin) para no duplicar. */
    externalId: text("external_id"),
    sport: text("sport").$type<Sport>().notNull(),
    /** Bici virtual (rodillo, MapRide, Zwift…): mismo deporte, sin neumáticos. */
    virtual: boolean("virtual").notNull().default(false),
    title: text("title"),
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    /** Fecha local del atleta (para el calendario). */
    date: date("date", { mode: "string" }).notNull(),
    durationS: doublePrecision("duration_s").notNull(),
    movingTimeS: doublePrecision("moving_time_s"),
    distanceM: doublePrecision("distance_m"),
    elevationGainM: doublePrecision("elevation_gain_m"),
    elevationLossM: doublePrecision("elevation_loss_m"),
    avgHr: real("avg_hr"),
    maxHr: real("max_hr"),
    avgPower: real("avg_power"),
    maxPower: real("max_power"),
    normalizedPower: real("normalized_power"),
    avgSpeed: real("avg_speed"),
    avgCadence: real("avg_cadence"),
    calories: real("calories"),
    tss: real("tss"),
    intensityFactor: real("intensity_factor"),
    tssMethod: text("tss_method"),
    rpe: real("rpe"),
    notes: text("notes"),
    laps: jsonb("laps").$type<Lap[]>(),
    /**
     * Parte extra de un entreno hecho en varias actividades (la principal va en
     * workouts.activity_id). Null si no es una parte extra.
     */
    workoutId: uuid("workout_id").references((): AnyPgColumn => workouts.id, { onDelete: "set null" }),
    /** Versión del lector de .fit con que se importó (para volver a leer las antiguas). */
    fitVersion: integer("fit_version").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    index("activities_user_date_idx").on(t.userId, t.date),
    uniqueIndex("activities_user_source_ext_idx").on(t.userId, t.source, t.externalId),
  ],
);

/**
 * Actividades importadas que el atleta borró: la sincronización con Garmin no las vuelve
 * a traer (revisa los últimos días y, si no, reaparecerían).
 */
export const deletedActivities = pgTable(
  "deleted_activities",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: text("source").$type<"fit" | "garmin">().notNull(),
    externalId: text("external_id").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.source, t.externalId] })],
);

/** Material: zapatillas y neumáticos, con sus km (los de las actividades + los de inicio). */
export const gear = pgTable(
  "gear",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"shoes" | "tyres">().notNull(),
    /** Deporte en que se pone por defecto en las actividades nuevas. */
    defaultSport: text("default_sport").$type<"run" | "walk" | "hike" | "bike" | "mtb">(),
    brand: text("brand"),
    model: text("model"),
    name: text("name"),
    purchasedOn: date("purchased_on", { mode: "string" }),
    startKm: doublePrecision("start_km").notNull().default(0),
    maxKm: doublePrecision("max_km"),
    notifyKm: doublePrecision("notify_km"),
    /** Cuándo se avisó de que llegaba a notifyKm (se borra al cambiar notifyKm). */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    /** Retirado: no se borra, pasa a «Retirado» y deja de ofrecerse. */
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("gear_user_idx").on(t.userId)],
);

/** Material usado en cada actividad (unas zapatillas; uno o dos neumáticos). */
export const activityGear = pgTable(
  "activity_gear",
  {
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    gearId: uuid("gear_id")
      .notNull()
      .references(() => gear.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.activityId, t.gearId] }), index("activity_gear_gear_idx").on(t.gearId)],
);

/** Series temporales aparte para no cargarlas al listar. */
export const activityStreams = pgTable("activity_streams", {
  activityId: uuid("activity_id")
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<Streams>().notNull(),
});

/**
 * Tiempo en zonas de cada actividad (FC, potencia y ritmo), calculado de las series y guardado
 * para no recalcular. `key` resume los umbrales y zonas con que se calculó: si cambian, se rehace.
 */
export const activityZoneTimes = pgTable("activity_zone_times", {
  activityId: uuid("activity_id")
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  data: jsonb("data").$type<Partial<Record<ZoneKind, ZoneSeconds[]>>>().notNull(),
});

/** Entreno del calendario: planificado y, si se vincula una actividad, realizado. */
export const workouts = pgTable(
  "workouts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    position: integer("position").notNull().default(0),
    sport: text("sport").$type<Sport>().notNull(),
    title: text("title").notNull(),
    description: text("description"),
    coachNotes: text("coach_notes"),
    structure: jsonb("structure").$type<WorkoutStructure>(),
    strength: jsonb("strength").$type<StrengthWorkout>(),
    plannedDurationS: doublePrecision("planned_duration_s"),
    plannedDistanceM: doublePrecision("planned_distance_m"),
    plannedTss: real("planned_tss"),
    plannedIf: real("planned_if"),
    activityId: uuid("activity_id").references(() => activities.id, { onDelete: "set null" }),
    rpe: real("rpe"),
    feel: integer("feel"),
    athleteNotes: text("athlete_notes"),
    /** Vídeo del entreno (YouTube, TikTok, Instagram u otro enlace). */
    videoUrl: text("video_url"),
    /** Lo hecho en el modo «Iniciar entrenamiento» (series, repeticiones y cargas). */
    strengthResult: jsonb("strength_result").$type<StrengthResult>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("workouts_user_date_idx").on(t.userId, t.date)],
);

/**
 * Biblioteca de entrenos: plantillas que se ponen en el calendario sin volver a construirlas.
 * Las intensidades van relativas al umbral, así que duración y TSS se recalculan al usarlas.
 */
export const workoutTemplates = pgTable(
  "workout_templates",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Carpeta (texto libre; null = sin carpeta). */
    folder: text("folder"),
    sport: text("sport").$type<Sport>().notNull(),
    title: text("title").notNull(),
    description: text("description"),
    coachNotes: text("coach_notes"),
    structure: jsonb("structure").$type<WorkoutStructure>(),
    strength: jsonb("strength").$type<StrengthWorkout>(),
    videoUrl: text("video_url"),
    /** Valores fijados a mano (solo cuentan si no hay estructura ni fuerza). */
    plannedDurationS: doublePrecision("planned_duration_s"),
    plannedDistanceM: doublePrecision("planned_distance_m"),
    plannedTss: real("planned_tss"),
    /** Veces que se ha puesto en el calendario. */
    uses: integer("uses").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("workout_templates_user_idx").on(t.userId)],
);

/** Carpetas de la biblioteca: existen aunque estén vacías (las plantillas guardan el nombre en `folder`). */
export const templateFolders = pgTable(
  "template_folders",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("template_folders_user_name_idx").on(t.userId, t.name)],
);

export const events = pgTable(
  "events",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    name: text("name").notNull(),
    type: text("type").$type<"race" | "test" | "camp" | "other">().notNull().default("race"),
    priority: text("priority").$type<"A" | "B" | "C">(),
    sport: text("sport").$type<Sport>(),
    /** Subtipo de EVENT_KINDS (5k, half, triathlon…). */
    subtype: text("subtype"),
    distanceM: doublePrecision("distance_m"),
    location: text("location"),
    goal: text("goal"),
    notes: text("notes"),
    /** Plan de avituallamiento (ajustes; el plan se calcula). Null: propuesto. */
    fueling: jsonb("fueling").$type<FuelingSettings>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("events_user_date_idx").on(t.userId, t.date)],
);

/** Notas del calendario (para el atleta, la entrenadora o la IA que lee el calendario). */
export const notes = pgTable(
  "notes",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    title: text("title").notNull(),
    body: text("body"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("notes_user_date_idx").on(t.userId, t.date)],
);

/** Pesajes (báscula o a mano). La composición se calcula al leer, con la altura y la edad del perfil. */
export const weighIns = pgTable(
  "weigh_ins",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
    weightKg: real("weight_kg").notNull(),
    /** Bioimpedancia en ohmios (null: a mano o con calcetines). */
    impedance: real("impedance"),
    source: text("source").$type<WeighInSource>().notNull(),
    /** Peso del perfil antes del primer pesaje, para recuperarlo si se borra. */
    previousKg: real("previous_kg"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("weigh_ins_user_time_idx").on(t.userId, t.measuredAt)],
);

/**
 * Alimentos con sus valores por 100 g o ml: compartidos (`ownerId` null: los genéricos de Ciqual
 * y los productos de Open Food Facts ya leídos por su código) o propios del atleta.
 */
export const foods = pgTable(
  "foods",
  {
    id: id(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
    source: text("source").$type<FoodSource>().notNull(),
    barcode: text("barcode"),
    name: text("name").notNull(),
    brand: text("brand"),
    unit: text("unit").$type<FoodUnit>().notNull(),
    per100: jsonb("per_100").$type<Nutrients>().notNull(),
    portions: jsonb("portions").$type<FoodPortion[]>().notNull().default([]),
    /** Nombre, marca y sinónimos sin tildes, para buscar. */
    searchText: text("search_text").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("foods_shared_barcode_idx").on(t.barcode).where(sql`${t.ownerId} is null`),
    uniqueIndex("foods_owner_barcode_idx").on(t.ownerId, t.barcode).where(sql`${t.ownerId} is not null`),
  ],
);

/** Plan de nutrición de cada semana: el que está en marcha y el propuesto que falta por aceptar. */
export const nutritionWeeks = pgTable(
  "nutrition_weeks",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    active: jsonb("active").$type<NutritionWeekPlan>(),
    proposal: jsonb("proposal").$type<NutritionWeekPlan>(),
    /** Cuándo se empezó a preparar (null si no se está preparando). */
    generatingSince: timestamp("generating_since", { withTimezone: true }),
    /** Cambios pedidos a la propuesta, con su respuesta. */
    revisions: jsonb("revisions").$type<{ message: string; reply: string }[]>().notNull().default([]),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("nutrition_weeks_user_week_idx").on(t.userId, t.weekStart)],
);

/** Menú de cada semana: los platos de casa y lo que se pone alrededor (`MenuItem`). */
export const nutritionMenus = pgTable(
  "nutrition_menus",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    /** El menú tal como se pasó, para usarlo otra vez. */
    text: text("text").notNull().default(""),
    people: integer("people").notNull().default(2),
    items: jsonb("items").$type<MenuItem[]>().notNull().default([]),
    generatingSince: timestamp("generating_since", { withTimezone: true }),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("nutrition_menus_user_week_idx").on(t.userId, t.weekStart)],
);

/** Recetas del atleta. Los valores salen de sus ingredientes, guardados con los datos de cuando se añadieron. */
export const recipes = pgTable(
  "recipes",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    servings: real("servings").notNull(),
    items: jsonb("items").$type<RecipeItem[]>().notNull(),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("recipes_user_idx").on(t.userId)],
);

/** Diario de comidas. Guarda los valores de entonces: cambiar o borrar el alimento no toca lo apuntado. */
export const foodEntries = pgTable(
  "food_entries",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    meal: text("meal").$type<Meal>().notNull(),
    foodId: uuid("food_id").references(() => foods.id, { onDelete: "set null" }),
    recipeId: uuid("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    brand: text("brand"),
    amount: real("amount").notNull(),
    unit: text("unit").$type<EntryUnit>().notNull(),
    /** Por 100 g o ml; con `unit` serving, por ración. */
    per: jsonb("per").$type<Nutrients>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 6 }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [index("food_entries_user_date_idx").on(t.userId, t.date)],
);

/** Catálogo de ejercicios de fuerza: global (`ownerId` null) o del usuario. */
export const exercises = pgTable(
  "exercises",
  {
    id: text("id").primaryKey(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category").$type<ExerciseCategory>().notNull(),
    primaryMuscles: jsonb("primary_muscles").$type<MuscleGroup[]>().notNull(),
    secondaryMuscles: jsonb("secondary_muscles").$type<MuscleGroup[]>().notNull().default([]),
    equipment: jsonb("equipment").$type<Equipment[]>().notNull(),
    unilateral: boolean("unilateral").notNull().default(false),
    defaultMeasure: text("default_measure").$type<"reps" | "time" | "distance">().notNull().default("reps"),
    instructions: text("instructions"),
    videoUrl: text("video_url"),
    /** Imágenes del ejercicio (rutas de la web o URL); con dos, se alternan como un GIF. */
    images: jsonb("images").$type<string[]>().notNull().default([]),
    /** Ejercicio equivalente del catálogo de Garmin, para enviar los entrenos de fuerza al reloj. */
    garmin: jsonb("garmin").$type<GarminExercise>(),
    createdAt: createdAt(),
  },
  (t) => [index("exercises_owner_idx").on(t.ownerId)],
);

/** Conexión con Garmin Connect. Los tokens van cifrados (AES-256-GCM, ver crypto.ts). */
export const garminConnections = pgTable("garmin_connections", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  tokensEnc: text("tokens_enc").notNull(),
  displayName: text("display_name"),
  /** connected | reauth (la sesión caducó: hay que volver a conectar). */
  status: text("status").$type<"connected" | "reauth">().notNull().default("connected"),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  /** Última vez que se pidieron las métricas diarias (sueño, Body Battery, VFC). */
  lastWellnessAt: timestamp("last_wellness_at", { withTimezone: true }),
  /** FC máxima, en reposo y umbral de lactato por deporte según Garmin, y cuándo se pidieron. */
  hrThresholds: jsonb("hr_thresholds").$type<GarminHrThresholds>(),
  hrFetchedAt: timestamp("hr_fetched_at", { withTimezone: true }),
  /** VO₂máx, estado y carga de entrenamiento según Garmin, y cuándo se pidieron. */
  fitness: jsonb("fitness").$type<GarminFitness>(),
  fitnessFetchedAt: timestamp("fitness_fetched_at", { withTimezone: true }),
  /** Enviar los entrenos estructurados de los próximos días al calendario de Garmin (reloj). */
  pushWorkouts: boolean("push_workouts").notNull().default(false),
  /** Enviar también lo importado de TrainerPlan (si TrainerPlan deja de enviarlo él al reloj). */
  pushTrainerPlan: boolean("push_trainerplan").notNull().default(false),
  workoutsPushedAt: timestamp("workouts_pushed_at", { withTimezone: true }),
  workoutsError: text("workouts_error"),
  /** Subir a Garmin la fuerza y movilidad completadas en Trainiq, y desde cuándo (no se sube lo anterior). */
  pushActivities: boolean("push_activities").notNull().default(false),
  pushActivitiesSince: timestamp("push_activities_since", { withTimezone: true }),
  activitiesError: text("activities_error"),
  lastError: text("last_error"),
  importedCount: integer("imported_count").notNull().default(0),
});

/**
 * Entrenos que Trainiq ha creado en Garmin Connect (solo se tocan estos). `hash` es el del
 * JSON enviado más la fecha: si cambia (el entreno o los umbrales), se vuelve a enviar.
 * Si se borra el entreno, `workoutId` queda a null y se borra también en Garmin.
 */
export const garminWorkouts = pgTable(
  "garmin_workouts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workoutId: uuid("workout_id").references(() => workouts.id, { onDelete: "set null" }),
    garminWorkoutId: text("garmin_workout_id").notNull(),
    garminScheduleId: text("garmin_schedule_id"),
    date: date("date", { mode: "string" }).notNull(),
    hash: text("hash").notNull(),
    pushedAt: timestamp("pushed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("garmin_workouts_workout_idx").on(t.workoutId), index("garmin_workouts_user_idx").on(t.userId)],
);

/**
 * Sesiones de fuerza y movilidad que Trainiq ha subido a Garmin como actividad (solo se tocan
 * estas). Sirve para no volver a importarlas y para quitarlas si después llega la del reloj.
 * Si se borra la actividad en Trainiq, `activityId` queda a null y la de Garmin se conserva.
 */
export const garminUploads = pgTable(
  "garmin_uploads",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id").references(() => activities.id, { onDelete: "set null" }),
    /** Inicio tal como va en el .fit (al segundo): reconoce la subida si Garmin no dio su id. */
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    garminActivityId: text("garmin_activity_id"),
    attempts: integer("attempts").notNull().default(0),
    /** null = pendiente (falló y se reintentará). */
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("garmin_uploads_activity_idx").on(t.activityId), index("garmin_uploads_user_idx").on(t.userId)],
);

/**
 * Strava como aviso de actividades nuevas (webhook): solo el atleta de Strava de cada
 * usuario, sin tokens ni datos de actividades.
 */
export const stravaConnections = pgTable("strava_connections", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  athleteId: text("athlete_id").notNull().unique(),
  athleteName: text("athlete_name"),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  lastEventAt: timestamp("last_event_at", { withTimezone: true }),
});

/**
 * Curva de potencia y mejores tiempos de cada actividad, para estimar CP, FTP y VDOT
 * de los últimos 90 días sin volver a leer las series.
 */
export const activityBests = pgTable(
  "activity_bests",
  {
    activityId: uuid("activity_id")
      .primaryKey()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    family: text("family").$type<"bike" | "run" | "swim" | "none">().notNull(),
    power: jsonb("power").$type<PowerPoint[]>().notNull(),
    efforts: jsonb("efforts").$type<BestEffort[]>().notNull(),
  },
  (t) => [index("activity_bests_user_date_idx").on(t.userId, t.date)],
);

/**
 * Métricas diarias de Garmin (tarjeta «Métricas» del calendario): el sueño es el de la
 * noche que acaba ese día.
 */
export const dailyMetrics = pgTable(
  "daily_metrics",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    sleepSeconds: integer("sleep_seconds"),
    deepSleepSeconds: integer("deep_sleep_seconds"),
    lightSleepSeconds: integer("light_sleep_seconds"),
    remSleepSeconds: integer("rem_sleep_seconds"),
    awakeSleepSeconds: integer("awake_sleep_seconds"),
    sleepScore: integer("sleep_score"),
    /** Hora local de acostarse y levantarse («23:12», «07:05»). */
    sleepStart: text("sleep_start"),
    sleepEnd: text("sleep_end"),
    bodyBatteryHigh: integer("body_battery_high"),
    bodyBatteryLow: integer("body_battery_low"),
    restingHr: integer("resting_hr"),
    hrvLastNight: real("hrv_last_night"),
    hrvWeeklyAvg: real("hrv_weekly_avg"),
    /** BALANCED, UNBALANCED, LOW… (estado de VFC de Garmin). */
    hrvStatus: text("hrv_status"),
    /** El resto de lo que da Garmin (pasos, estrés, respiración, SpO2, disposición…). */
    details: jsonb("details").$type<DailyMetricsDetails>(),
    /** Series de la noche (cada 5 min) y del día (cada 15 min): solo en el detalle del día. */
    series: jsonb("series").$type<DailyMetricsSeries>(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
);

/** Vídeo que cada usuario pone a un ejercicio (también a los del catálogo). */
export const exerciseVideos = pgTable(
  "exercise_videos",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: text("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    videoUrl: text("video_url"),
    /** Imagen o GIF que el usuario pone a un ejercicio (también a los del catálogo). */
    imageUrl: text("image_url"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.exerciseId] })],
);

/**
 * Repositorio «cerebro» del usuario en GitHub (wiki y operaciones en Markdown), solo
 * lectura. El token (fine-grained, contents:read de ese repo) va cifrado.
 */
export const cerebroConnections = pgTable("cerebro_connections", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** owner/nombre */
  repo: text("repo").notNull(),
  branch: text("branch").notNull().default("main"),
  tokenEnc: text("token_enc").notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * TrainerPlan (app de la entrenadora): clave de su API (del atleta, cifrada) y qué se
 * importa (disciplinas y días de la semana).
 */
export const trainerplanConnections = pgTable("trainerplan_connections", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  athleteId: text("athlete_id").notNull(),
  athleteName: text("athlete_name"),
  keyEnc: text("key_enc").notNull(),
  rules: jsonb("rules").$type<TrainerPlanRules>().notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
});

/**
 * Entrenos importados de TrainerPlan. `key` = fecha|actividad|título (la copia del plan y
 * la del atleta comparten clave); `hash` del contenido para actualizar si la entrenadora
 * lo cambia. Si el atleta borra el entreno en Trainiq, `workoutId` queda a null y no se
 * vuelve a importar.
 */
export const trainerplanWorkouts = pgTable(
  "trainerplan_workouts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    tpId: text("tp_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    workoutId: uuid("workout_id").references(() => workouts.id, { onDelete: "set null" }),
    hash: text("hash").notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("trainerplan_workouts_key_idx").on(t.userId, t.key)],
);

/**
 * Avisos push al móvil (Expo Push): un dispositivo por token. `dailyTime` (HH:MM en la zona
 * horaria del usuario) es la hora del aviso diario con lo que toca ese día; null = apagado.
 */
export const pushSettings = pgTable("push_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  dailyTime: text("daily_time"),
  /** Último día (local) en que se envió el aviso diario. */
  lastDailyOn: date("last_daily_on", { mode: "string" }),
  /** Último día (local) en que se miraron los avisos inteligentes y las claves ya avisadas. */
  lastAlertsOn: date("last_alerts_on", { mode: "string" }),
  alertsSent: jsonb("alerts_sent").$type<string[]>(),
});

export const pushDevices = pgTable(
  "push_devices",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    platform: text("platform").notNull().default("ios"),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("push_devices_token_idx").on(t.token), index("push_devices_user_idx").on(t.userId)],
);

/**
 * Invitaciones para crear cuenta (Trainiq es cerrado: solo entra quien invita el admin).
 * El enlace lleva el id y una firma HMAC con el secreto del servidor: no se guarda ningún
 * token y el admin puede volver a copiarlo. Sirve una vez y caduca.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    email: text("email").notNull(),
    /** Para el saludo del correo y como nombre propuesto. */
    name: text("name"),
    message: text("message"),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    /** Último envío del correo (null: solo se creó el enlace). */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedUserId: uuid("accepted_user_id").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("invitations_email_idx").on(t.email)],
);

/** Enlaces para cambiar la contraseña que crea el admin (mismo esquema de firma). */
export const passwordResets = pgTable("password_resets", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Historial de sincronizaciones de Garmin y TrainerPlan (las últimas 20 por usuario y servicio). */
export const syncRuns = pgTable(
  "sync_runs",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    service: text("service").$type<"garmin" | "trainerplan">().notNull(),
    at: createdAt(),
    ok: boolean("ok").notNull(),
    /** «3 importadas», «2 nuevos, 1 cambiado»… */
    summary: text("summary"),
    error: text("error"),
    durationMs: integer("duration_ms"),
  },
  (t) => [index("sync_runs_user_service_idx").on(t.userId, t.service, t.at)],
);

/**
 * Copias de seguridad de la base de datos. Las apunta el CronJob de copias de helm
 * (charts/trainiq/templates/backup.yaml) al terminar cada una; Trainiq solo las enseña.
 */
export const backupRuns = pgTable("backup_runs", {
  id: id(),
  at: createdAt(),
  ok: boolean("ok").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }),
  durationS: integer("duration_s"),
  file: text("file"),
  error: text("error"),
});

/** Registro de las acciones de admin (invitaciones, roles, cuentas, pruebas…). */
export const adminEvents = pgTable(
  "admin_events",
  {
    id: id(),
    at: createdAt(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    /** Nombre del admin en ese momento (sigue aunque se borre la cuenta). */
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    /** A quién o qué afecta (correo, nombre del usuario…). */
    target: text("target"),
    detail: text("detail"),
  },
  (t) => [index("admin_events_at_idx").on(t.at)],
);
