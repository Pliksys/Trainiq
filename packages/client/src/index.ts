import type { AdjustDayInput, LogMenuInput, MenuInput, MenuItemPatch, MenuWeekView, Relief, BarcodeResult, CopyMeals, DiaryEntry, EntriesInput, EntryPatch, Food, FoodInput, FoodPatch, LabelDraft, Meal, NutritionDay, NutritionDaySummary, NutritionGoalInput, NutritionPlanView, NutritionSuggestions, NutritionTargets, Recipe, RecipeInput, RecipePatch, ActivityPatch, AiLine, AlertSettings, AlertSettingsPatch, FuelingSettings, FuelProduct, AutoThresholds, GearInput, GearPatch, PlanContent, PlanRequest, EmailDailyInput, EventInput, NoteInput, ManualActivityInput, ProfilePatch, ExerciseHistory, StrengthAnalysis, StrengthResult, WorkoutInput, WorkoutPatch, TemplateInput, TemplatePatch, WeighInInput, WeighInPatch, ZoneTimeReport } from "@trainiq/core";
import type {
  AlertsResponse,
  FuelingView,
  PlaceResult,
  WeatherResponse,
  DailyMetricsDay,
  Activity,
  AiAnalysis,
  AiPlan,
  PlanPrep,
  AiKind,
  AiStatus,
  FormReport,
  WeekReport,
  ActivityPeaks,
  ApiToken,
  OAuthAuthorizeParams,
  OAuthConnection,
  CalendarNote,
  CalendarResponse,
  Season,
  CerebroConnection,
  CerebroImport,
  Gear,
  CerebroOverview,
  CerebroSearch,
  CerebroStatus,
  CerebroVersion,
  Dashboard,
  HomeDetail,
  Exercise,
  FitnessDay,
  GarminConnectResult,
  GarminSessionStatus,
  GarminStatus,
  GarminAutoSyncResult,
  GarminBackfill,
  GarminSyncResult,
  GarminWorkoutsPush,
  StravaStatus,
  Performance,
  SearchResults,
  PeriodSummary,
  Streams,
  PushStatus,
  CalendarFeedStatus,
  WorkoutTemplate,
  TemplateFolder,
  TrainerPlanConnection,
  TrainerPlanStatus,
  TrainerPlanSyncResult,
  TrainingEvent,
  UploadResult,
  User,
  UserRole,
  AdminSummary,
  AdminConnection,
  AdminEvent,
  AdminSystem,
  SyncRun,
  AdminUser,
  Invitation,
  InvitationInfo,
  InvitationInput,
  EmailDailyStatus,
  WeighIn,
  WeightReport,
  Workout,
} from "./types.js";

export * from "./home.js";
export * from "./terrainGl.js";
export * from "./types.js";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
  }
}

export interface ClientOptions {
  /** URL base de la API ("" = mismo origen, en la web). */
  baseUrl: string;
  getToken: () => string | null | undefined;
  /** Se llama con 401 (p. ej. para volver al login). */
  onUnauthorized?: () => void;
  /** Se llama tras cada petición: true si llegó al servidor, false si falló la red (modo sin conexión de la app). */
  onNetwork?: (ok: boolean) => void;
}

/** Cliente de la API de Trainiq para la web y la app móvil. */
export function createClient(opts: ClientOptions) {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const token = opts.getToken();
    if (token) headers.authorization = `Bearer ${token}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    let res: Response;
    try {
      res = await fetch(opts.baseUrl + path, { method, headers, body: payload });
    } catch (e) {
      opts.onNetwork?.(false);
      throw e;
    }
    // Cloudflare responde 52x si no llega al clúster: para la app es como no tener conexión.
    opts.onNetwork?.(!(res.status >= 520 && res.status <= 530));
    if (res.status === 401) opts.onUnauthorized?.();
    if (res.status === 204) return undefined as T;
    const type = res.headers.get("content-type") ?? "";
    // Descargas (p. ej. el .zip del cerebro) llegan como Blob.
    if (res.ok && type.includes("zip")) return (await res.blob()) as T;
    const data = type.includes("json") ? await res.json() : await res.text();
    if (!res.ok) {
      const msg = (data as { error?: string })?.error ?? `Error ${res.status}`;
      throw new ApiError(res.status, msg, data);
    }
    return data as T;
  }

  const q = (params: Record<string, string | number | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
    const str = s.toString();
    return str ? `?${str}` : "";
  };

  return {
    auth: {
      status: () => request<{ signupOpen: boolean }>("GET", "/api/auth/status"),
      login: (email: string, password: string) => request<{ user: User; token: string }>("POST", "/api/auth/login", { email, password }),
      register: (name: string, email: string, password: string) =>
        request<{ user: User; token: string }>("POST", "/api/auth/register", { name, email, password }),
      /** Página pública de una invitación (410 si ya no vale). */
      invitation: (token: string) => request<InvitationInfo>("GET", `/api/auth/invitations/${encodeURIComponent(token)}`),
      acceptInvitation: (token: string, name: string, password: string) =>
        request<{ user: User; token: string }>("POST", "/api/auth/register", { invite: token, name, password }),
      passwordReset: (token: string) => request<{ email: string; name: string }>("GET", `/api/auth/password-resets/${encodeURIComponent(token)}`),
      resetPassword: (token: string, password: string) =>
        request<{ user: User; token: string }>("POST", `/api/auth/password-resets/${encodeURIComponent(token)}`, { password }),
    },
    /** Panel de admin (solo rol admin). */
    admin: {
      summary: () => request<AdminSummary>("GET", "/api/admin/summary"),
      invitations: () => request<Invitation[]>("GET", "/api/admin/invitations"),
      invite: (input: InvitationInput) => request<Invitation & { sent: boolean; sendError: string | null }>("POST", "/api/admin/invitations", input),
      resend: (id: string) => request<Invitation>("POST", `/api/admin/invitations/${id}/resend`),
      revoke: (id: string) => request<Invitation>("POST", `/api/admin/invitations/${id}/revoke`),
      users: () => request<AdminUser[]>("GET", "/api/admin/users"),
      setRole: (id: string, role: UserRole) => request<AdminUser>("PATCH", `/api/admin/users/${id}`, { role }),
      passwordReset: (id: string, send = false) =>
        request<{ url: string; expiresAt: string; sent: boolean; email: string }>("POST", `/api/admin/users/${id}/password-reset`, { send }),
      deleteUser: (id: string, confirmEmail: string) => request<void>("POST", `/api/admin/users/${id}/delete`, { confirmEmail }),
      connections: () => request<AdminConnection[]>("GET", "/api/admin/connections"),
      syncRuns: (userId: string, service: "garmin" | "trainerplan") => request<SyncRun[]>("GET", `/api/admin/users/${userId}/sync-runs${q({ service })}`),
      retrySync: (userId: string, service: "garmin" | "trainerplan") => request<{ ok: boolean; summary: string }>("POST", `/api/admin/users/${userId}/sync`, { service }),
      notifyReconnect: (userId: string, service: "garmin" | "trainerplan") =>
        request<{ sent: boolean; to: string }>("POST", `/api/admin/users/${userId}/notify-reconnect`, { service }),
      system: () => request<AdminSystem>("GET", "/api/admin/system"),
      testEmail: (to?: string | null) => request<{ sent: boolean; to: string }>("POST", "/api/admin/test-email", { to: to || null }),
      testPush: () => request<{ sent: number }>("POST", "/api/admin/test-push", {}),
      events: () => request<AdminEvent[]>("GET", "/api/admin/events"),
      /** Prueba de los vídeos 3D de MoveKit, solo para el admin que la activa. */
      movekitPreview: () => request<{ enabled: boolean }>("GET", "/api/admin/movekit-preview"),
      setMovekitPreview: (enabled: boolean) => request<{ enabled: boolean }>("PUT", "/api/admin/movekit-preview", { enabled }),
    },
    me: {
      get: () => request<User>("GET", "/api/me"),
      update: (patch: ProfilePatch) => request<User>("PATCH", "/api/me", patch),
      recomputeTss: () => request<{ updated: number }>("POST", "/api/me/recompute-tss"),
      setAvatar: (dataUrl: string) => request<{ avatar: string }>("PUT", "/api/me/avatar", { dataUrl }),
      removeAvatar: () => request<void>("DELETE", "/api/me/avatar"),
      /** Icono redondo (PNG de 90 px) de la foto, para la pestaña del perfil en iOS. */
      avatarIcon: () => request<{ icon: string | null }>("GET", "/api/me/avatar/icon"),
    },
    emailDaily: {
      get: () => request<EmailDailyStatus>("GET", "/api/email-daily"),
      update: (input: EmailDailyInput) => request<EmailDailyStatus>("PUT", "/api/email-daily", input),
      test: () => request<{ sent: boolean; to: string }>("POST", "/api/email-daily/test"),
    },
    tokens: {
      list: () => request<ApiToken[]>("GET", "/api/tokens"),
      create: (name: string) => request<ApiToken & { token: string }>("POST", "/api/tokens", { name }),
      remove: (id: string) => request<void>("DELETE", `/api/tokens/${id}`),
    },
    oauth: {
      client: (clientId: string, redirectUri: string) =>
        request<{ name: string; redirectHost: string }>("GET", `/api/oauth/client${q({ client_id: clientId, redirect_uri: redirectUri })}`),
      authorize: (params: OAuthAuthorizeParams, approve: boolean) =>
        request<{ redirect: string }>("POST", "/api/oauth/authorize", { ...params, approve }),
      connections: () => request<OAuthConnection[]>("GET", "/api/oauth/connections"),
      revoke: (clientId: string) => request<void>("DELETE", `/api/oauth/connections/${encodeURIComponent(clientId)}`),
    },
    /** Recorrido y perfil de lo de hoy, la noche, el Body Battery y la constancia. */
    home: () => request<HomeDetail>("GET", "/api/home"),
    dashboard: () => request<Dashboard>("GET", "/api/dashboard"),
    form: () => request<FormReport>("GET", "/api/form"),
    week: (from?: string) => request<WeekReport>("GET", `/api/week${q({ from })}`),
    ai: {
      status: () => request<AiStatus>("GET", "/api/ai"),
      setEnabled: (enabled: boolean) => request<AiStatus>("PUT", "/api/ai", { enabled }),
      /** Familia de modelos de cada tarea (null = la del servidor). */
      setModels: (m: { analysisModel?: AiLine | null; planModel?: AiLine | null }) => request<AiStatus>("PUT", "/api/ai", m),
      setKey: (key: string) => request<AiStatus>("PUT", "/api/ai/key", { key }),
      removeKey: () => request<AiStatus>("DELETE", "/api/ai/key"),
      /** Análisis guardado (sin llamar a la IA) y si los datos han cambiado desde entonces. */
      get: (kind: AiKind, ref?: string) => request<{ analysis: AiAnalysis | null; stale: boolean }>("GET", `/api/ai/analysis${q({ kind, ref })}`),
      /** Genera el análisis (o lo rehace con `force`). */
      generate: (kind: AiKind, ref?: string, force?: boolean) => request<AiAnalysis>("POST", "/api/ai/analysis", { kind, ref, force }),
      plans: {
        list: () => request<{ nextWeekStart: string; defaultWeekStart: string; plans: AiPlan[] }>("GET", "/api/ai/plans"),
        /** Antes de preparar: semanas, deportes por defecto, si la entrenadora ha publicado en TrainerPlan y el cerebro. */
        prep: (weekStart?: string) => request<PlanPrep>("GET", `/api/ai/plans/prep${q({ weekStart })}`),
        /** Empieza a preparar la propuesta (tarda ~1 min): consultarla con `get` hasta que deje de estar `generating`. */
        start: (input: Partial<PlanRequest>) => request<AiPlan>("POST", "/api/ai/plans", input),
        get: (id: string) => request<AiPlan>("GET", `/api/ai/plans/${id}`),
        /** Aplica los entrenos marcados (`indexes`) y quita lo marcado de lo ya planificado (`removals`). */
        apply: (id: string, indexes: number[], saveToCerebro?: boolean, removals?: number[]) =>
          request<{ created: number; replaced: number; removed: number; workoutIds: string[]; cerebro: PlanContent["cerebro"] }>("POST", `/api/ai/plans/${id}/apply`, { indexes, saveToCerebro, removals }),
        /** Ajusta la propuesta con lo que dice el atleta (otra vuelta de la IA, en segundo plano). */
        revise: (id: string, message: string) => request<AiPlan>("POST", `/api/ai/plans/${id}/revise`, { message }),
        discard: (id: string) => request<AiPlan>("POST", `/api/ai/plans/${id}/discard`),
      },
    },
    fitness: (from: string, to: string) => request<FitnessDay[]>("GET", `/api/fitness${q({ from, to })}`),
    summary: (from: string, to: string) => request<PeriodSummary>("GET", `/api/summary${q({ from, to })}`),
    season: (date?: string) => request<Season>("GET", `/api/season${q({ date })}`),
    calendar: (from: string, to: string) => request<CalendarResponse>("GET", `/api/calendar${q({ from, to })}`),
    /** Métricas diarias de Garmin: el detalle de un día (series y 28 días de tendencia). */
    metrics: {
      day: (date: string) => request<DailyMetricsDay>("GET", `/api/metrics/${date}`),
      /** Las vuelve a pedir a Garmin y devuelve el detalle. */
      refresh: (date: string) => request<DailyMetricsDay>("POST", `/api/metrics/${date}/refresh`),
    },
    /** Peso y composición: pesajes de la báscula o a mano. */
    weight: {
      report: (from?: string) => request<WeightReport>("GET", `/api/weight${q({ from })}`),
      add: (input: WeighInInput) => request<WeighIn>("POST", "/api/weight", input),
      update: (id: string, patch: WeighInPatch) => request<WeighIn>("PATCH", `/api/weight/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/weight/${id}`),
    },
    /** Diario de comidas, objetivos y recetas. */
    nutrition: {
      day: (date?: string) => request<NutritionDay>("GET", `/api/nutrition/day${q({ date })}`),
      range: (from: string, to: string) => request<NutritionDaySummary[]>("GET", `/api/nutrition/range${q({ from, to })}`),
      /** null vuelve a los propuestos. */
      setTargets: (t: NutritionTargets | null) => request<NutritionDay["targets"]>("PUT", "/api/nutrition/targets", t),
      /** Plan de la semana (por defecto la de hoy; el domingo, la siguiente). */
      plan: (week?: string) => request<NutritionPlanView>("GET", `/api/nutrition/plan${q({ week })}`),
      /** null deja el plan y vuelve a los objetivos fijos. */
      setGoal: (g: NutritionGoalInput | null) => request<NutritionPlanView>("PUT", "/api/nutrition/goal", g),
      /** Prepara la propuesta o, con `message`, la cambia. Con IA, en segundo plano. */
      preparePlan: (input: { week?: string; message?: string }) => request<NutritionPlanView>("POST", "/api/nutrition/plan", input),
      acceptPlan: (week: string) => request<NutritionPlanView>("POST", "/api/nutrition/plan/accept", { week }),
      discardPlan: (week: string) => request<NutritionPlanView>("POST", "/api/nutrition/plan/discard", { week }),
      menu: (week?: string) => request<MenuWeekView>("GET", `/api/nutrition/menu${q({ week })}`),
      /** Pide a la IA que lea el menú (texto o foto); se prepara en segundo plano. */
      prepareMenu: (input: MenuInput) => request<MenuWeekView>("POST", "/api/nutrition/menu", input),
      updateMenuItem: (id: string, patch: MenuItemPatch) => request<void>("PATCH", `/api/nutrition/menu/${id}`, patch),
      removeMenuItem: (id: string) => request<void>("DELETE", `/api/nutrition/menu/${id}`),
      /** Apunta lo previsto de una comida, o solo un plato. */
      logMenu: (input: LogMenuInput) => request<NutritionDay>("POST", "/api/nutrition/menu/log", input),
      adjustDay: (input: AdjustDayInput) => request<{ reply: string; day: NutritionDay }>("POST", "/api/nutrition/menu/adjust", input),
      suggestions: (meal: Meal, date: string) => request<NutritionSuggestions>("GET", `/api/nutrition/suggestions${q({ meal, date })}`),
      add: (input: EntriesInput) => request<DiaryEntry[]>("POST", "/api/nutrition/entries", input),
      update: (id: string, patch: EntryPatch) => request<DiaryEntry>("PATCH", `/api/nutrition/entries/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/nutrition/entries/${id}`),
      copy: (input: CopyMeals) => request<DiaryEntry[]>("POST", "/api/nutrition/copy", input),
    },
    foods: {
      search: (text: string) => request<Food[]>("GET", `/api/foods${q({ q: text })}`),
      /** Los propios del atleta. */
      mine: () => request<Food[]>("GET", "/api/foods"),
      get: (id: string) => request<Food>("GET", `/api/foods/${id}`),
      barcode: (code: string) => request<BarcodeResult>("GET", `/api/foods/barcode/${encodeURIComponent(code)}`),
      /** Lee la foto de una etiqueta (data URL) con la IA; hay que revisarlo antes de guardar. */
      readLabel: (image: string) => request<LabelDraft>("POST", "/api/foods/label", { image }),
      create: (input: FoodInput) => request<Food>("POST", "/api/foods", input),
      update: (id: string, patch: FoodPatch) => request<Food>("PATCH", `/api/foods/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/foods/${id}`),
    },
    recipes: {
      list: () => request<Recipe[]>("GET", "/api/recipes"),
      get: (id: string) => request<Recipe>("GET", `/api/recipes/${id}`),
      create: (input: RecipeInput) => request<Recipe>("POST", "/api/recipes", input),
      update: (id: string, patch: RecipePatch) => request<Recipe>("PATCH", `/api/recipes/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/recipes/${id}`),
    },
    workouts: {
      get: (id: string) => request<Workout>("GET", `/api/workouts/${id}`),
      /** Avituallamiento propuesto (null si dura menos de 90'). */
      fueling: (id: string) => request<FuelingView | null>("GET", `/api/workouts/${id}/fueling`),
      create: (input: WorkoutInput) => request<Workout>("POST", "/api/workouts", input),
      update: (id: string, patch: WorkoutPatch) => request<Workout>("PATCH", `/api/workouts/${id}`, patch),
      copy: (id: string, date: string) => request<Workout>("POST", `/api/workouts/${id}/copy`, { date }),
      /** Fin del modo «Iniciar entrenamiento»: guarda lo hecho y lo marca como hecho. */
      /** Análisis de la sesión de fuerza: series hechas, volumen, músculos, rangos y récords. */
      strength: (id: string) => request<StrengthAnalysis>("GET", `/api/workouts/${id}/strength`),
      /** Si la sesión de fuerza hecha está en Garmin, y enviarla ya. */
      garminStatus: (id: string) => request<GarminSessionStatus>("GET", `/api/workouts/${id}/garmin`),
      sendToGarmin: (id: string) => request<GarminSessionStatus>("POST", `/api/workouts/${id}/garmin`),
      complete: (id: string, body: { result: StrengthResult; rpe?: number | null; feel?: number | null; athleteNotes?: string | null; hr?: (number | null)[] | null }) =>
        request<Workout>("POST", `/api/workouts/${id}/complete`, body),
      remove: (id: string) => request<void>("DELETE", `/api/workouts/${id}`),
    },
    templates: {
      list: () => request<WorkoutTemplate[]>("GET", "/api/templates"),
      get: (id: string) => request<WorkoutTemplate>("GET", `/api/templates/${id}`),
      create: (input: TemplateInput) => request<WorkoutTemplate>("POST", "/api/templates", input),
      /** Guarda en la biblioteca una copia de un entreno del calendario. */
      fromWorkout: (workoutId: string, opts: { title?: string; folder?: string | null } = {}) =>
        request<WorkoutTemplate>("POST", "/api/templates", { workoutId, ...opts }),
      update: (id: string, patch: TemplatePatch) => request<WorkoutTemplate>("PATCH", `/api/templates/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/templates/${id}`),
      /** Pone la plantilla en el calendario ese día. */
      schedule: (id: string, date: string) => request<Workout>("POST", `/api/templates/${id}/schedule`, { date }),
      /** Carpetas (también las vacías) con cuántas plantillas tiene cada una. */
      folders: () => request<TemplateFolder[]>("GET", "/api/template-folders"),
      createFolder: (name: string) => request<TemplateFolder>("POST", "/api/template-folders", { name }),
      renameFolder: (from: string, to: string) => request<TemplateFolder>("PATCH", "/api/template-folders", { from, to }),
      /** `move`: sus plantillas pasan a «Sin carpeta»; `delete`: se borran también. */
      deleteFolder: (name: string, templates: "move" | "delete" = "move") =>
        request<{ deleted: string; templatesMoved: number; templatesDeleted: number }>("DELETE", `/api/template-folders${q({ name, templates })}`),
    },
    /** Tiempo en zonas por semana (hecho y planificado, por deporte); se amplía a semanas enteras. */
    zoneTime: (from: string, to: string) => request<ZoneTimeReport>("GET", `/api/zone-time${q({ from, to })}`),
    events: {
      list: (from: string, to: string) => request<TrainingEvent[]>("GET", `/api/events${q({ from, to })}`),
      get: (id: string) => request<TrainingEvent>("GET", `/api/events/${id}`),
      create: (input: EventInput) => request<TrainingEvent>("POST", "/api/events", input),
      update: (id: string, patch: Partial<EventInput>) => request<TrainingEvent>("PATCH", `/api/events/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/events/${id}`),
      /** Plan de avituallamiento (guardado o propuesto). */
      fueling: (id: string) => request<FuelingView>("GET", `/api/events/${id}/fueling`),
      /** Guarda los ajustes del plan (null vuelve al propuesto). */
      setFueling: (id: string, settings: FuelingSettings | null) => request<FuelingView>("PUT", `/api/events/${id}/fueling`, { settings }),
    },
    /** Tiempo (Open-Meteo): el día en la localidad del atleta y las carreras de los próximos 14 días. */
    weather: {
      get: (date?: string) => request<WeatherResponse>("GET", `/api/weather${q({ date })}`),
      places: (query: string) => request<PlaceResult[]>("GET", `/api/weather/places${q({ q: query })}`),
    },
    /** Productos propios para el avituallamiento (null vuelve a los de ejemplo). */
    fuelProducts: {
      get: () => request<{ products: FuelProduct[]; custom: boolean }>("GET", "/api/fuel-products"),
      set: (products: FuelProduct[] | null) => request<{ products: FuelProduct[]; custom: boolean }>("PUT", "/api/fuel-products", { products }),
    },
    /** Avisos inteligentes y sus ajustes. */
    alerts: {
      list: () => request<AlertsResponse>("GET", "/api/alerts"),
      setSettings: (patch: AlertSettingsPatch) => request<AlertSettings>("PATCH", "/api/alerts/settings", patch),
    },
    notes: {
      get: (id: string) => request<CalendarNote>("GET", `/api/notes/${id}`),
      create: (input: NoteInput) => request<CalendarNote>("POST", "/api/notes", input),
      update: (id: string, patch: Partial<NoteInput>) => request<CalendarNote>("PATCH", `/api/notes/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/notes/${id}`),
    },
    /** Material: zapatillas y neumáticos con sus km. */
    gear: {
      list: () => request<Gear[]>("GET", "/api/gear"),
      create: (input: GearInput) => request<Gear>("POST", "/api/gear", input),
      update: (id: string, patch: GearPatch) => request<Gear>("PATCH", `/api/gear/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/gear/${id}`),
      /** Ponerla en actividades ya hechas de su deporte desde una fecha (dryRun: solo contar). */
      backfill: (id: string, input: { from: string; to?: string; dryRun?: boolean }) =>
        request<{ activities: number; km: number; sports: string[]; gear: Gear }>("POST", `/api/gear/${id}/backfill`, input),
    },
    activities: {
      list: (params: { from?: string; to?: string; sport?: string; limit?: number } = {}) =>
        request<Activity[]>("GET", `/api/activities${q(params)}`),
      get: (id: string) => request<Activity>("GET", `/api/activities/${id}`),
      /** Material de la actividad (zapatillas o neumáticos). */
      gear: (id: string) => request<Gear[]>("GET", `/api/activities/${id}/gear`),
      setGear: (id: string, gearIds: string[]) => request<Gear[]>("PUT", `/api/activities/${id}/gear`, { gearIds }),
      streams: (id: string, points = 1500) => request<Streams | null>("GET", `/api/activities/${id}/streams${q({ points })}`),
      /** Relieve de la zona de la actividad (null sin GPS o si no se pudo pedir). */
      relief: (id: string) => request<{ relief: Relief | null }>("GET", `/api/activities/${id}/relief`).then((r) => r.relief),
      /** La imagen del relieve para la app (con la cabecera de la sesión), con una de sus dos luces. */
      reliefImage: (id: string, theme: "light" | "dark", light: 0 | 1) => ({
        uri: `${opts.baseUrl}/api/activities/${id}/relief.png${q({ theme, light })}`,
        headers: { authorization: `Bearer ${opts.getToken() ?? ""}` },
      }),
      peaks: (id: string) => request<ActivityPeaks | null>("GET", `/api/activities/${id}/peaks`),
      createManual: (input: ManualActivityInput) => request<{ activity: Activity }>("POST", "/api/activities", input),
      upload: (files: Blob[] | FormData) => {
        let form: FormData;
        if (files instanceof FormData) form = files;
        else {
          form = new FormData();
          for (const f of files) form.append("file", f, (f as File).name ?? "actividad.fit");
        }
        return request<UploadResult>("POST", "/api/activities/upload", form);
      },
      update: (id: string, patch: ActivityPatch) =>
        request<Activity>("PATCH", `/api/activities/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/api/activities/${id}`),
    },
    garmin: {
      status: () => request<GarminStatus>("GET", "/api/garmin"),
      connect: (email: string, password: string) => request<GarminConnectResult>("POST", "/api/garmin/connect", { email, password }),
      mfa: (mfaSession: string, code: string) => request<GarminConnectResult>("POST", "/api/garmin/mfa", { mfaSession, code }),
      sync: (days?: number) => request<GarminSyncResult>("POST", "/api/garmin/sync", days ? { days } : {}),
      /** Al abrir la app o la web: sincroniza solo si hace más de 2 min de la última vez. */
      /** Histórico largo en segundo plano; el progreso llega en status().backfill. */
      backfill: (days: number) => request<GarminBackfill>("POST", "/api/garmin/backfill", { days }),
      autoSync: () => request<GarminAutoSyncResult>("POST", "/api/garmin/sync", { auto: true }),
      disconnect: () => request<void>("DELETE", "/api/garmin"),
      /** Activa o desactiva el envío de entrenos al calendario de Garmin (y sincroniza). */
      setPushWorkouts: (pushWorkouts: boolean, pushTrainerPlan?: boolean) => request<GarminWorkoutsPush>("PATCH", "/api/garmin/settings", { pushWorkouts, pushTrainerPlan }),
      /** Activa o desactiva la subida a Garmin de la fuerza y movilidad completadas en Trainiq. */
      setPushActivities: (pushActivities: boolean) => request<GarminWorkoutsPush>("PATCH", "/api/garmin/settings", { pushActivities }),
      /** Envía ya los entrenos pendientes. */
      pushWorkouts: () => request<GarminWorkoutsPush>("POST", "/api/garmin/workouts"),
    },
    search: (text: string) => request<SearchResults>("GET", `/api/search${q({ q: text })}`),
    performance: {
      get: () => request<Performance>("GET", "/api/performance"),
      setAuto: (patch: AutoThresholds) => request<Performance>("PATCH", "/api/performance/auto", patch),
      /** Valor a mano (deja de actualizarse solo ese umbral). */
      setManual: (values: { runCp?: number; bikeFtp?: number; runPace?: number }) => request<Performance>("PATCH", "/api/performance/manual", values),
    },
    strava: {
      status: () => request<StravaStatus>("GET", "/api/strava"),
      /** URL de Strava para dar permiso; `app` vuelve a la app de iOS en vez de a la web. */
      authorize: (app = false) => request<{ url: string }>("POST", "/api/strava/authorize", { app }),
      disconnect: () => request<void>("DELETE", "/api/strava"),
    },
    calendarFeed: {
      get: () => request<CalendarFeedStatus>("GET", "/api/calendar-feed"),
      /** Crea el enlace o lo cambia por otro (el anterior deja de funcionar). */
      rotate: () => request<CalendarFeedStatus>("POST", "/api/calendar-feed"),
      disable: () => request<CalendarFeedStatus>("DELETE", "/api/calendar-feed"),
    },
    push: {
      status: () => request<PushStatus>("GET", "/api/push"),
      register: (token: string, platform: "ios" | "android" = "ios") => request<PushStatus>("PUT", "/api/push/devices", { token, platform }),
      unregister: (token: string) => request<PushStatus>("POST", "/api/push/devices/remove", { token }),
      setDailyTime: (dailyTime: string | null) => request<PushStatus>("PATCH", "/api/push", { dailyTime }),
      test: () => request<{ sent: number; message: { title: string; body: string } }>("POST", "/api/push/test"),
    },
    trainerplan: {
      status: () => request<TrainerPlanStatus>("GET", "/api/trainerplan"),
      /** Clave de la API de TrainerPlan del atleta (solo lectura) y reglas opcionales. */
      connect: (key: string, rules?: TrainerPlanConnection["rules"]) => request<TrainerPlanConnection>("PUT", "/api/trainerplan", { key, rules }),
      setRules: (rules: TrainerPlanConnection["rules"]) => request<TrainerPlanConnection>("PATCH", "/api/trainerplan/rules", rules),
      sync: () => request<TrainerPlanSyncResult>("POST", "/api/trainerplan/sync"),
      disconnect: () => request<void>("DELETE", "/api/trainerplan"),
    },
    cerebro: {
      status: () => request<CerebroStatus>("GET", "/api/cerebro"),
      /** Repo «propietario/nombre» y token fine-grained de GitHub con Contents: read. */
      connect: (input: { repo: string; branch?: string | null; token: string }) => request<CerebroConnection>("PUT", "/api/cerebro", input),
      disconnect: () => request<void>("DELETE", "/api/cerebro"),
      overview: () => request<CerebroOverview>("GET", "/api/cerebro/overview"),
      file: (path: string) => request<{ path: string; content: string }>("GET", `/api/cerebro/file${q({ path })}`),
      // Cerebro en Trainiq
      create: (answers: Record<string, string>, useAi: boolean) => request<{ running: boolean; error: string | null }>("POST", "/api/cerebro/create", { answers, useAi }),
      save: (path: string, content: string, message?: string) => request<{ path: string; changed: boolean }>("PUT", "/api/cerebro/files", { path, content, message }),
      remove: (path: string) => request<void>("DELETE", `/api/cerebro/files${q({ path })}`),
      history: (path?: string) => request<CerebroVersion[]>("GET", `/api/cerebro/history${q({ path })}`),
      version: (id: string) => request<CerebroVersion & { content: string | null }>("GET", `/api/cerebro/versions/${id}`),
      restore: (id: string) => request<{ path: string; deleted: boolean }>("POST", `/api/cerebro/versions/${id}/restore`),
      deleteAll: () => request<void>("DELETE", "/api/cerebro/local", { confirm: "BORRAR" }),
      /** Copia los .md del cerebro de GitHub a Trainiq y quita la conexión (el repo no se toca). */
      importFromGithub: () => request<CerebroImport>("POST", "/api/cerebro/import"),
      /** Todo el cerebro (GitHub o Trainiq) en un .zip. */
      download: () => request<Blob>("GET", "/api/cerebro/export.zip"),
      search: (text: string) => request<CerebroSearch>("GET", `/api/cerebro/search${q({ q: text })}`),
    },
    exercises: {
      search: (params: { q?: string; category?: string; muscle?: string; equipment?: string; limit?: number } = {}) =>
        request<Exercise[]>("GET", `/api/exercises${q(params)}`),
      create: (input: Omit<Exercise, "id" | "ownerId" | "images" | "movekit">) => request<Exercise>("POST", "/api/exercises", input),
      remove: (id: string) => request<void>("DELETE", `/api/exercises/${id}`),
      /** Vídeo de un ejercicio (también del catálogo) para este usuario; null lo quita. */
      setVideo: (id: string, videoUrl: string | null) => request<Exercise>("PUT", `/api/exercises/${id}/video`, { videoUrl }),
      /** Imagen o GIF de un ejercicio para este usuario (URL); null lo quita. */
      setImage: (id: string, imageUrl: string | null) => request<Exercise>("PUT", `/api/exercises/${id}/image`, { imageUrl }),
      setGarmin: (id: string, garmin: { category: string; name: string } | null) => request<Exercise>("PUT", `/api/exercises/${id}/garmin`, { garmin }),
      garminSearch: (query: string) => request<{ category: string; name: string }[]>("GET", `/api/garmin/exercises${q({ q: query })}`),
      /** Animaciones de ExerciseDB para ponerle a un ejercicio (búsqueda en inglés). */
      gifSearch: (query: string) => request<{ name: string; gifUrl: string; targetMuscles: string[]; equipments: string[] }[]>("GET", `/api/exercises/gif-search${q({ q: query })}`),
      /** Sesiones hechas de un ejercicio, con sus series y sus récords. */
      history: (id: string) => request<ExerciseHistory>("GET", `/api/exercises/${id}/history`),
      /** Varios ejercicios por id (catálogo y propios), con el vídeo de este usuario. */
      byIds: (ids: string[]) => request<Exercise[]>("GET", `/api/exercises/by-ids${q({ ids: ids.join(",") })}`),
      /** Vídeos de varios ejercicios: id → URL. */
      videos: (ids: string[]) => request<Record<string, string>>("GET", `/api/exercises/videos${q({ ids: ids.join(",") })}`),
    },
  };
}

export type TrainiqClient = ReturnType<typeof createClient>;
