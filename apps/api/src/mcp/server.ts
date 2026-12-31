import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  EventInput,
  EventPatch,
  NoteInput,
  NotePatch,
  ProfilePatch,
  Sport,
  StrengthBlock,
  TemplateInput,
  TemplatePatch,
  FolderName,
  type StrengthWorkout,
  WeighInInput,
  WorkoutInput,
  WorkoutPatch,
  ActivityPatch,
  addDays,
  summarizeStrength,
  today,
  ageOn,
  ZONE_MODELS,
  type AiPlan,
  GarminExercise,
  searchGarminExercises,
  FuelingSettings,
  FuelProducts,
  EntryPatch,
  CopyMeals,
  FoodInput,
  FoodPatch,
  Meal,
  MenuItemInput,
  MenuItemPatch,
  NutritionGoal,
  NutritionPlanEdit,
  NutritionTargets,
  RecipeInput,
} from "@trainiq/core";
import { desc, eq } from "drizzle-orm";
import { aiAnalyses } from "../db/schema.js";
import { HttpError, badRequest } from "../errors.js";
import * as performanceSvc from "../services/performance.js";
import * as activitiesSvc from "../services/activities.js";
import type { Ctx } from "../services/context.js";
import * as dash from "../services/dashboard.js";
import * as eventsSvc from "../services/events.js";
import * as exercisesSvc from "../services/exercises.js";
import * as notesSvc from "../services/notes.js";
import type { CerebroService } from "../services/cerebro.js";
import type { GarminService } from "../services/garmin.js";
import type { TrainerPlanService } from "../services/trainerplan.js";
import { metricsRange } from "../services/metrics.js";
import * as weightSvc from "../services/weight.js";
import { FoodLookup, createFood, deleteFood, myFoods, searchFoods, updateFood } from "../services/foods.js";
import * as nutritionSvc from "../services/nutrition.js";
import { deleteMenuItem, logMenu, menuView, updateMenuItem, writeMenu } from "../services/nutritionMenu.js";
import { acceptPlan, discardPlan, planView, proposePlan, setNutritionGoal } from "../services/nutritionPlan.js";
import { formReport, weekReport } from "../services/insights.js";
import { applyPlan, getPlan, listPlans, planForEditing, updatePlanFromRaw } from "../services/aiPlans.js";
import { listGear } from "../services/gear.js";
import * as alertsSvc from "../services/alerts.js";
import * as fuelingSvc from "../services/fueling.js";
import * as weatherSvc from "../services/weather.js";
import { strengthAnalysis } from "../services/strength.js";
import { getUser, publicUser, updateProfile, zonesSummary } from "../services/profile.js";
import * as workoutsSvc from "../services/workouts.js";
import * as templatesSvc from "../services/templates.js";
import { weekZoneSummary } from "../services/zoneTime.js";
import { registerPrompts } from "./prompts.js";

const INSTRUCTIONS = `Trainiq: calendario de entrenamiento del atleta (estilo TrainingPeaks).
- Fechas YYYY-MM-DD en la zona horaria del atleta; unidades métricas; duraciones en segundos.
- Carga: TSS (100 = 1 h a umbral). CTL = fitness (42 d), ATL = fatiga (7 d), TSB = forma (CTL-ATL).
- Antes de crear entrenos, mira get_athlete_profile (umbrales) y get_calendar de esas fechas.
- Entrenos de resistencia: create_workout con "structure" (pasos y repeticiones). Intensidades
  relativas al umbral: pct_ftp 0.9 = 90 % FTP; pct_threshold_pace 1.0 = ritmo umbral (fracción de
  la velocidad umbral, >1 = más rápido); pace = s/km (carrera) o s/100 m (natación).
- Fuerza: busca ejercicios con search_exercises y usa sus ids en create_strength_workout. Si no
  existe, créalo con create_exercise.
- Comidas: busca con search_food (o list_recipes) y apunta con log_food; las cantidades, en g o ml.
- Crear, cambiar o borrar escribe en el calendario real del atleta: confirma con él antes.`;

type Json = Record<string, unknown> | unknown[];

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] };
}

/** Envuelve un handler: devuelve JSON y convierte errores de negocio en isError. */
function wrap<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      return ok((await fn(args)) as Json);
    } catch (e) {
      if (e instanceof HttpError || e instanceof z.ZodError) {
        return { content: [{ type: "text" as const, text: `Error: ${e.message}` }], isError: true };
      }
      throw e;
    }
  };
}

const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Fecha YYYY-MM-DD");
const idArg = z.string().uuid();
const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

/** Crea el servidor MCP ligado a un usuario (uno por petición, sin estado). */
export function createMcpServer(
  ctx: Ctx,
  deps: { garmin?: GarminService; cerebro?: CerebroService; trainerplan?: TrainerPlanService; foods?: FoodLookup } = {},
): McpServer {
  const server = new McpServer({ name: "trainiq", version: "0.1.0" }, { instructions: INSTRUCTIONS });

  // --- Informes (pantallas Forma y Esta semana) ----------------------------
  server.registerTool(
    "get_form_report",
    {
      title: "Informe de forma",
      description:
        "Lo de la pantalla Forma: CTL/ATL/TSB de hoy con su estado y resumen, rampa de CTL, próximos eventos (hasta 3) con la forma proyectada y su pronóstico, recuperación de los últimos 14 días (sueño, HRV, FC en reposo, Body Battery) y carga por deporte de las últimas 4 semanas. Con «series» añade la curva PMC diaria (90 días atrás y proyección).",
      inputSchema: { series: z.boolean().optional().describe("Incluir la serie diaria del PMC (por defecto no)") },
      annotations: READ,
    },
    wrap(async ({ series }) => {
      const r = await formReport(ctx);
      return series ? r : { ...r, pmc: undefined };
    }),
  );

  server.registerTool(
    "get_week_report",
    {
      title: "Informe de la semana",
      description:
        "Lo de la pantalla Esta semana: resumen de la semana (lunes a domingo; por defecto la actual) con TSS, horas y distancia planificado y hecho por deporte, y cada día con sus entrenos (estado y cumplimiento), lo hecho sin planificar, eventos y notas. timeInZones: por FC, potencia y ritmo, minutos por zona hecho y planificado, % en baja (Z1–Z2), media (Z3) y alta (Z4+) y el tipo de distribución (polarized, pyramidal, threshold).",
      inputSchema: { week_start: dateArg.optional().describe("Cualquier día de la semana (YYYY-MM-DD); por defecto, hoy") },
      annotations: READ,
    },
    wrap(async ({ week_start }) => {
      const r = await weekReport(ctx, week_start);
      return { ...r, timeInZones: await weekZoneSummary(ctx, r.from) };
    }),
  );

  server.registerTool(
    "apply_ai_plan",
    {
      title: "Aplicar propuesta de Planificar",
      description:
        "Pasa al calendario lo elegido de una propuesta de semana de Coach › Planificar (ids en get_ai_analyses → plans; sin id, la última pendiente): entrenos nuevos, sustituciones (modifican en su sitio lo ya planificado) y lo que quita de lo ya planificado (removals, p. ej. sesiones de la entrenadora). Con save_to_cerebro escribe además en el cerebro el cierre de la semana pasada, el bloque actual y el log. Lo normal es que el atleta la aplique desde Trainiq; úsalo solo si lo pide, tras confirmar qué se aplica.",
      inputSchema: {
        id: z.string().uuid().optional().describe("Id de la propuesta"),
        indexes: z.array(z.number().int().min(0)).max(40).optional().describe("Posiciones (desde 0) de los entrenos a aplicar; por defecto, todos"),
        removals: z.array(z.number().int().min(0)).max(40).optional().describe("Posiciones (desde 0) de lo que se quita; por defecto, todo lo que propone quitar"),
        save_to_cerebro: z.boolean().optional().describe("Guardar en el cerebro (cierre, bloque actual y log)"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    wrap(async ({ id, indexes, removals, save_to_cerebro }) => {
      const planId = id ?? (await listPlans(ctx, 20)).find((p) => p.status === "proposed")?.id;
      if (!planId) throw new HttpError(404, "No hay ninguna propuesta pendiente");
      const plan = await getPlan(ctx, planId);
      const count = ((plan.content as { workouts?: unknown[] } | null)?.workouts ?? []).length;
      return applyPlan(
        ctx,
        planId,
        { indexes: indexes ?? [...Array(count).keys()], removals, saveToCerebro: save_to_cerebro },
        { trainerplan: deps.trainerplan, cerebro: deps.cerebro },
      );
    }),
  );

  server.registerTool(
    "get_ai_plan",
    {
      title: "Leer una propuesta de Planificar",
      description:
        "Una propuesta de semana de Coach › Planificar (sin id, la última pendiente) en el formato en que se edita con update_ai_plan: proposal.workouts (cada entreno con date, sport, title, description, durationMin, distanceKm, tss, primaryMetric, items —pasos de resistencia— , exercises —fuerza y movilidad con el constructor— y replacesId si sustituye a algo ya planificado), proposal.removals (lo ya planificado que se quita), el resumen, la conversación (options.revisions), los archivos del cerebro que se escribirán al aplicarla y lo ya planificado de la semana (alreadyPlanned, con id y origen: trainerplan o trainiq).",
      inputSchema: { id: z.string().uuid().optional() },
      annotations: READ,
    },
    wrap(({ id }) => planForEditing(ctx, id)),
  );

  const PlanWorkoutEdit = z.object({
    date: dateArg,
    sport: z.string().describe("run, bike, swim… o strength (fuerza y movilidad, con el constructor)"),
    title: z.string().min(1).max(200),
    description: z.string().max(10_000).default(""),
    durationMin: z.number().min(0),
    distanceKm: z.number().min(0).nullable().default(null),
    tss: z.number().min(0),
    primaryMetric: z.enum(["power", "heart_rate", "pace", "rpe"]).nullable().default(null),
    items: z
      .array(z.record(z.string(), z.unknown()))
      .default([])
      .describe("Pasos de resistencia, como en get_ai_plan: {kind, name, durationSec|null, distanceM|null, targetMetric, targetUnit, low, high, repeat (1 = paso; >1 = repite steps), steps}"),
    exercises: z
      .array(z.object({ exerciseId: z.string(), sets: z.string(), notes: z.string().default(""), group: z.string().default("") }))
      .default([])
      .describe("Fuerza y movilidad (sport strength), un elemento por ejercicio: exerciseId de search_exercises; sets en texto («3x10 @16kg rir2 desc90», «2x45s», o «10@16kg, 8@18kg»); group: misma letra en ejercicios seguidos = superserie o circuito"),
    replacesId: z.string().nullable().default(null).describe("Id del entreno ya planificado al que sustituye (vacío o null si no sustituye nada)"),
  });

  server.registerTool(
    "update_ai_plan",
    {
      title: "Cambiar una propuesta de Planificar",
      description:
        "Guarda los cambios acordados con el atleta en una propuesta pendiente de Coach › Planificar, sin aplicarla (la aplica él desde Trainiq). workouts es la lista COMPLETA de entrenos de la propuesta (los que se mantienen también), con el formato de get_ai_plan; removals, lo ya planificado que se quita (id de alreadyPlanned y motivo). Se descartan los entrenos fuera de la semana o de días pasados y los ejercicios que no existen. Si cambia el plan, actualiza también blockFile (el bloque actual que se escribirá en el cerebro; donde va el estado, {{ESTADO}}) y logEntry. Confirma antes con el atleta.",
      inputSchema: {
        id: z.string().uuid(),
        workouts: z.array(PlanWorkoutEdit).max(40),
        removals: z.array(z.object({ workoutId: z.string().uuid(), reason: z.string().max(500) })).max(40).default([]),
        title: z.string().max(200).optional(),
        summary: z.string().max(4000).optional(),
        reply: z.string().max(4000).optional().describe("Qué se ha cambiado (se ve en la propuesta)"),
        blockFile: z.string().max(200_000).optional(),
        logEntry: z.string().max(4000).optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    wrap(({ id, workouts, removals, title, summary, reply, blockFile, logEntry }) =>
      updatePlanFromRaw(
        ctx,
        id,
        { workouts: workouts as unknown as AiPlan["workouts"], removals, title, summary, reply, blockFile, logEntry },
        { trainerplan: deps.trainerplan, cerebro: deps.cerebro },
      ),
    ),
  );

  server.registerTool(
    "list_gear",
    {
      title: "Material (zapatillas y neumáticos)",
      description:
        "Zapatillas y neumáticos del atleta con sus km (los de inicio más los de las actividades en que se usan), km máximos, aviso, deporte en que se ponen por defecto y si están retirados. Útil para recomendar cambiar unas zapatillas o elegir las de una competición.",
      inputSchema: {},
      annotations: READ,
    },
    wrap(() => listGear(ctx)),
  );

  server.registerTool(
    "get_strength_session",
    {
      title: "Análisis de una sesión de fuerza",
      description:
        "Sesión de fuerza hecha: cada ejercicio con sus series (repeticiones y kg; perDumbbell = kg de cada mancuerna, el volumen cuenta dos; perSide = repeticiones por lado), volumen, récords frente a sesiones anteriores (peso, 1RM estimado, volumen de la serie), reparto por músculo y por rangos de repeticiones, RPE y sensación. source=planned si no apuntó las series (se da por hecho lo planificado).",
      inputSchema: { workoutId: z.string().uuid() },
      annotations: READ,
    },
    wrap(({ workoutId }) => strengthAnalysis(ctx, workoutId)),
  );

  // --- Atleta -------------------------------------------------------------
  server.registerTool(
    "get_athlete_profile",
    {
      title: "Perfil y umbrales",
      description: "Nombre, zona horaria, género, tipo de atleta, fecha de nacimiento y edad, y umbrales (FTP, LTHR, ritmo umbral, CSS, peso) del atleta, y la fecha de hoy.",
      annotations: READ,
    },
    wrap(async () => {
      const u = await getUser(ctx);
      return { ...publicUser(u), age: ageOn(u.birthDate, today(u.timeZone)), today: today(u.timeZone) };
    }),
  );

  server.registerTool(
    "get_ai_analyses",
    {
      title: "Análisis de Atleta IA",
      description:
        "Análisis ya hechos por Atleta IA dentro de Trainiq (no genera ninguno nuevo ni gasta): el último de la forma, los de las últimas semanas, los de las actividades de los últimos días (con su nota para la entrenadora) y las últimas propuestas de semana de Coach › Planificar (aplicadas, descartadas o pendientes). Úsalos como punto de partida y contrástalos con los datos.",
      inputSchema: { days: z.number().int().min(1).max(60).optional().describe("Días hacia atrás para las actividades (por defecto 14)") },
      annotations: READ,
    },
    wrap(async ({ days }) => {
      const u = await getUser(ctx);
      const since = addDays(today(u.timeZone), -(days ?? 14));
      const rows = await ctx.db.select().from(aiAnalyses).where(eq(aiAnalyses.userId, ctx.userId)).orderBy(desc(aiAnalyses.createdAt)).limit(80);
      const pick = (r: (typeof rows)[number]) => ({ ref: r.ref, createdAt: r.createdAt.toISOString(), ...r.content });
      const plans = await listPlans(ctx, 3);
      return {
        form: rows.filter((r) => r.kind === "form").slice(0, 1).map(pick)[0] ?? null,
        weeks: rows.filter((r) => r.kind === "week").slice(0, 3).map(pick),
        activities: rows.filter((r) => r.kind === "activity" && r.createdAt.toISOString().slice(0, 10) >= since).slice(0, 20).map(pick),
        plans: plans.map((p) => ({ weekStart: p.weekStart, status: p.status, createdAt: p.createdAt.toISOString(), options: p.options, ...(p.content ?? {}) })),
      };
    }),
  );

  server.registerTool(
    "get_zones",
    {
      title: "Zonas de entrenamiento",
      description:
        "Zonas de FC, potencia y ritmo del atleta: las de por defecto y las de cada disciplina (p. ej. potencia de carrera con Stryd), con su modelo, umbrales y límites absolutos (lpm, W, s/km o s/100 m; en ritmo `min` es el más rápido). Úsalas para fijar objetivos al crear entrenos.",
      annotations: READ,
    },
    wrap(async () => ({
      zones: zonesSummary(await getUser(ctx)),
      models: ZONE_MODELS.map(({ id, kind, label, description }) => ({ id, kind, label, description })),
    })),
  );

  server.registerTool(
    "update_athlete_thresholds",
    {
      title: "Actualizar umbrales",
      description: "Cambia umbrales del atleta (por defecto: ftp en W, lthr/maxHr/restHr en lpm, thresholdPace en s/km, css en s/100 m, weightKg) o la altura (heightCm) y/o `zones`, que REEMPLAZA toda la configuración de zonas: listas hr/power/pace con {sport: \"default\" o deporte, method: modelo o \"custom\", umbrales propios de la disciplina}. Lee antes get_zones para no perder disciplinas. Opcionalmente recalcula el TSS de todas las actividades.",
      inputSchema: { ...ProfilePatch.shape, recomputeTss: z.boolean().optional().describe("Recalcular el TSS histórico") },
      annotations: WRITE,
    },
    wrap(async ({ recomputeTss, ...patch }) => {
      const user = await updateProfile(ctx, patch);
      const recomputed = recomputeTss ? await activitiesSvc.recomputeAllTss(ctx) : 0;
      return { user, recomputedActivities: recomputed };
    }),
  );

  // --- Análisis -----------------------------------------------------------
  server.registerTool(
    "get_dashboard",
    { title: "Portada", description: "Resumen actual: forma (CTL/ATL/TSB, ramp rate), semana en curso planificado vs hecho, próximos eventos, últimas actividades y datos de Garmin (kcal de hoy y previstas, pasos, minutos de intensidad, disposición, VO2max, estado y carga de entrenamiento).", annotations: READ },
    wrap(async () => {
      const d = await dash.dashboard(ctx);
      // El PMC completo es largo: se resume a una muestra semanal.
      return { ...d, pmc: d.pmc.filter((_, i, a) => i % 7 === 0 || i === a.length - 1) };
    }),
  );

  server.registerTool(
    "get_fitness",
    { title: "Fitness, fatiga y forma", description: "CTL, ATL, TSB y TSS diarios entre dos fechas. Los días futuros se proyectan con el TSS planificado (projected=true).", inputSchema: { from: dateArg, to: dateArg }, annotations: READ },
    wrap(({ from, to }) => dash.fitness(ctx, from, to)),
  );

  server.registerTool(
    "get_performance",
    {
      title: "Rendimiento: CP, FTP y predicciones",
      description:
        "Estimaciones de los últimos 90 días: CP de carrera y FTP de ciclismo (modelo de potencia crítica, con W′), VDOT de Daniels con predicciones de 5K, 10K, media y maratón, mejores marcas por distancia, umbrales en uso, si se actualizan solos, evolución semanal del último año y VO₂máx de Garmin (carrera y ciclismo) con la suya.",
      inputSchema: {},
      annotations: READ,
    },
    wrap(() => performanceSvc.getPerformance(ctx, { apply: false })),
  );

  server.registerTool(
    "get_period_summary",
    { title: "Resumen de un periodo", description: "Planificado vs realizado por deporte (tiempo, distancia, TSS) y cumplimiento entre dos fechas.", inputSchema: { from: dateArg, to: dateArg }, annotations: READ },
    wrap(({ from, to }) => dash.periodSummary(ctx, from, to)),
  );

  server.registerTool(
    "get_calendar",
    { title: "Calendario", description: "Entrenos (con estado y actividad vinculada), actividades sueltas, eventos, notas del día (del atleta para la entrenadora o la IA: tenlas en cuenta) y métricas diarias de Garmin (sueño, Body Battery, VFC, FC en reposo) por día, y totales por semana (por deporte y con CTL/ATL/TSB). Máximo 93 días.", inputSchema: { from: dateArg, to: dateArg }, annotations: READ },
    wrap(async ({ from, to }) => {
      if (to < from || to > addDays(from, 93)) throw badRequest("Rango inválido (máximo 93 días)");
      return dash.calendar(ctx, from, to);
    }),
  );

  server.registerTool(
    "get_daily_metrics",
    {
      title: "Métricas diarias de Garmin",
      description:
        "Todo lo que trae Garmin de cada día: sueño (fases, puntuación y sus notas, despertares, momentos inquietos, FC, estrés, respiración, SpO2, recarga de Body Battery), VFC (media nocturna, semanal, máximo de 5 min, rango personal y estado), FC en reposo, Body Battery, estrés, pasos, calorías, minutos de intensidad, pisos y disposición para entrenar con sus factores. Con series=true añade la noche cada 5 min (hipnograma, FC, VFC, respiración, SpO2, estrés, Body Battery) y el estrés y Body Battery del día cada 15 min (máximo 7 días). Máximo 93 días.",
      inputSchema: { from: dateArg, to: dateArg, series: z.boolean().optional() },
      annotations: READ,
    },
    wrap(async ({ from, to, series }) => {
      const max = series ? 7 : 93;
      if (to < from || to > addDays(from, max - 1)) throw badRequest(`Rango inválido (máximo ${max} días)`);
      return metricsRange(ctx, from, to, series ?? false);
    }),
  );

  server.registerTool(
    "get_weight",
    {
      title: "Peso y composición",
      description:
        "Pesajes del atleta (báscula o a mano) con su evolución: peso, IMC y, si la báscula midió la impedancia, grasa %, músculo kg, agua % y hueso kg ESTIMADOS (sirven para la tendencia, no como medida exacta), y la media de 7 días (avg7). `missing` dice qué falta en el perfil para estimarlos. Sin `from`, los últimos 90 días.",
      inputSchema: { from: dateArg.optional() },
      annotations: READ,
    },
    wrap(async ({ from }) => weightSvc.weightReport(ctx, from ?? addDays(today((await getUser(ctx)).timeZone), -89))),
  );

  server.registerTool(
    "log_weight",
    {
      title: "Apuntar peso",
      description: "Añade un pesaje a mano (kg). Si es el más reciente, pasa a ser el peso del perfil (W/kg, MapRide).",
      inputSchema: { weightKg: WeighInInput.shape.weightKg, measuredAt: WeighInInput.shape.measuredAt.describe("ISO con zona; por defecto, ahora") },
      annotations: WRITE,
    },
    wrap((input) => weightSvc.addWeighIn(ctx, WeighInInput.parse(input))),
  );

  server.registerTool(
    "delete_weight",
    { title: "Borrar pesaje", description: "Borra un pesaje (p. ej. si se pesó otra persona). El peso del perfil vuelve al anterior.", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await weightSvc.deleteWeighIn(ctx, id);
      return { deleted: id };
    }),
  );

  // --- Nutrición -------------------------------------------------------------
  const localToday = async () => today((await getUser(ctx)).timeZone);
  const mealArg = Meal.describe("breakfast = desayuno, midmorning = almuerzo (media mañana), lunch = comida, snack = merienda, dinner = cena");

  server.registerTool(
    "get_nutrition",
    {
      title: "Diario de comidas",
      description:
        "Lo apuntado un día (por defecto hoy) por comidas, con sus kcal y macros en gramos: objetivo (goal: la base más lo que se gasta entrenando), comido (eaten), lo que queda (left, negativo si se ha pasado), kcal del entreno (training) y quemadas según Garmin (burned). Con from y to, el resumen de cada día (máximo 92).",
      inputSchema: { date: dateArg.optional(), from: dateArg.optional(), to: dateArg.optional() },
      annotations: READ,
    },
    wrap(async ({ date, from, to }) => {
      if (!from && !to) return nutritionSvc.nutritionDay(ctx, date);
      const end = to ?? (await localToday());
      const start = from ?? addDays(end, -6);
      if (end < start || end > addDays(start, 91)) throw badRequest("Rango inválido (máximo 92 días)");
      return nutritionSvc.nutritionRange(ctx, start, end);
    }),
  );

  server.registerTool(
    "search_food",
    {
      title: "Buscar alimento",
      description:
        "Busca alimentos por nombre (genéricos, los del atleta y los productos ya leídos por su código) o por código de barras (barcode, en Open Food Facts). Devuelve id, valores por 100 g o ml, porciones habituales y la última cantidad que apuntó (lastAmount). Los productos de marca solo salen por nombre si ya se leyeron una vez. Con mine, todos los que ha creado o corregido él.",
      inputSchema: { mine: z.boolean().optional(), q: z.string().max(100).optional(), barcode: z.string().max(30).optional() },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    wrap(async ({ q, barcode, mine }) => {
      if (mine) return myFoods(ctx);
      if (barcode) return (deps.foods ?? new FoodLookup()).byBarcode(ctx, barcode);
      if (!q?.trim()) throw badRequest("Indica q, barcode o mine");
      return searchFoods(ctx, q, 15);
    }),
  );

  server.registerTool(
    "log_food",
    {
      title: "Apuntar comida",
      description:
        "Apunta alimentos en una comida del diario. Cada elemento es UNO de estos: foodId (de search_food) + amount en g o ml; recipeId (de list_recipes) + servings; o, si no hay alimento que encaje, name + kcal y macros en gramos estimados del total. Crudo y cocido son alimentos distintos. Devuelve cómo queda el día. Si la cantidad no está clara, pregunta.",
      inputSchema: {
        date: dateArg.optional().describe("Por defecto, hoy"),
        meal: mealArg,
        items: z
          .array(
            z.object({
              foodId: idArg.optional(),
              amount: z.number().positive().max(10_000).optional(),
              recipeId: idArg.optional(),
              servings: z.number().positive().max(50).optional(),
              name: z.string().max(120).optional(),
              kcal: z.number().min(0).max(10_000).optional(),
              protein: z.number().min(0).max(1000).optional(),
              carbs: z.number().min(0).max(2000).optional(),
              fat: z.number().min(0).max(1000).optional(),
            }),
          )
          .min(1)
          .max(60),
      },
      annotations: WRITE,
    },
    wrap(async ({ date, meal, items }) => {
      const day = date ?? (await localToday());
      await nutritionSvc.addEntries(ctx, { date: day, meal, items: items as nutritionSvc.EntriesItems });
      return nutritionSvc.nutritionDay(ctx, day);
    }),
  );

  server.registerTool(
    "update_food_entry",
    {
      title: "Cambiar un apunte",
      description: "Cambia la cantidad (g, ml o raciones), la comida o la fecha de algo apuntado (id de get_nutrition).",
      inputSchema: { id: idArg, amount: z.number().positive().max(10_000).optional(), meal: mealArg.optional(), date: dateArg.optional() },
      annotations: WRITE,
    },
    wrap(({ id, ...patch }) => nutritionSvc.updateEntry(ctx, id, EntryPatch.parse(patch))),
  );

  server.registerTool(
    "delete_food_entry",
    { title: "Borrar un apunte", description: "Quita algo apuntado en el diario de comidas (id de get_nutrition).", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await nutritionSvc.deleteEntry(ctx, id);
      return { deleted: id };
    }),
  );

  server.registerTool(
    "get_usual_foods",
    {
      title: "Comidas habituales",
      description: "Lo que suele tomar en una comida (usual, lo más repetido primero), esa misma comida del último día que la apuntó (repeat) y lo último apuntado (recent), con sus cantidades e ids para log_food.",
      inputSchema: { meal: mealArg, date: dateArg.optional() },
      annotations: READ,
    },
    wrap(async ({ meal, date }) => nutritionSvc.suggestions(ctx, meal, date ?? (await localToday()))),
  );

  server.registerTool(
    "copy_meals",
    {
      title: "Copiar comidas de otro día",
      description: "Copia en el diario lo apuntado otro día (from) a un día (to, por defecto hoy): una comida (meal) o, sin meal, el día entero. Se añade a lo que ya haya. Devuelve el día.",
      inputSchema: { from: dateArg, to: dateArg.optional(), meal: mealArg.optional() },
      annotations: WRITE,
    },
    wrap(async ({ from, to, meal }) => {
      const day = to ?? (await localToday());
      await nutritionSvc.copyMeals(ctx, CopyMeals.parse({ from, to: day, meal }));
      return nutritionSvc.nutritionDay(ctx, day);
    }),
  );

  server.registerTool(
    "set_nutrition_targets",
    {
      title: "Objetivos de nutrición",
      description:
        "Cambia la base diaria (gramos de protein, carbs y fat; las kcal salen de ellos: 4/4/9), si se suma lo que se gasta entrenando (addTraining) y dónde (trainingMacro: carbs = todo en hidratos, all = repartido). Lo que no se indica se queda igual. Confirma con el atleta antes.",
      inputSchema: {
        protein: NutritionTargets.shape.protein.optional(),
        carbs: NutritionTargets.shape.carbs.optional(),
        fat: NutritionTargets.shape.fat.optional(),
        addTraining: z.boolean().optional(),
        trainingMacro: NutritionTargets.shape.trainingMacro.optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    wrap(async (patch) => {
      const { suggested: _s, ...cur } = await nutritionSvc.getTargets(ctx);
      return nutritionSvc.setTargets(ctx, { ...cur, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) });
    }),
  );

  server.registerTool(
    "get_nutrition_plan",
    {
      title: "Plan de nutrición",
      description:
        "Plan de nutrición de una semana (por defecto la actual; el domingo, la siguiente): objetivo del atleta (goal), estado (none, generating, proposed = falta que lo acepte, active), kcal y macros de cada día con su entreno, por qué (note) y la revisión con el peso. Úsalo antes de proponer cambios.",
      inputSchema: { week: dateArg.optional().describe("Un día de la semana") },
      annotations: READ,
    },
    wrap(({ week }) => planView(ctx, null, week)),
  );

  server.registerTool(
    "set_nutrition_goal",
    {
      title: "Objetivo del plan de nutrición",
      description:
        "Pone si quiere bajar, mantener o subir de peso (direction: lose, maintain, gain), hasta qué peso (targetKg) y a qué ritmo (weeklyKg, sin signo; como mucho un 0,5 % del peso por semana al bajar y un 0,25 % al subir), lo que no come (avoid) y notas. Lo que no se indica vuelve a su valor vacío. No cambia el plan en marcha: después, propose_nutrition_plan. Con stop, deja el plan y vuelve a los objetivos fijos. Confirma con el atleta antes.",
      inputSchema: { stop: z.boolean().optional(), direction: NutritionGoal.shape.direction.optional(), targetKg: NutritionGoal.shape.targetKg, weeklyKg: NutritionGoal.shape.weeklyKg, avoid: NutritionGoal.shape.avoid, notes: NutritionGoal.shape.notes },
      annotations: { ...WRITE, idempotentHint: true },
    },
    wrap(async ({ stop, direction, ...rest }) => {
      if (!stop && !direction) throw badRequest("Indica direction o stop");
      await setNutritionGoal(ctx, stop ? null : { direction: direction!, ...rest });
      return planView(ctx, null);
    }),
  );

  server.registerTool(
    "propose_nutrition_plan",
    {
      title: "Proponer plan de nutrición",
      description:
        "Guarda una propuesta para la semana sin ponerla en marcha: por cada día desde hoy, adjustKcal (lo que se quita, negativo, o se suma a lo que gasta; el entreno ya se suma aparte, en hidratos), proteinPerKg (1,6 a 2,4), fatPerKg (0,8 a 1,3) y note (por qué, breve), y summary. Trainiq la mete en sus límites y devuelve cómo queda. Necesita un objetivo puesto. El atleta la acepta en Nutrición › Semana o con accept_nutrition_plan.",
      inputSchema: { week: dateArg.optional(), days: NutritionPlanEdit.shape.days, summary: NutritionPlanEdit.shape.summary, review: NutritionPlanEdit.shape.review },
      annotations: WRITE,
    },
    wrap(async ({ week, ...edit }) => {
      await proposePlan(ctx, edit, week);
      return planView(ctx, null, week ?? edit.days[0]!.date);
    }),
  );

  server.registerTool(
    "accept_nutrition_plan",
    {
      title: "Aceptar plan de nutrición",
      description: "Pone en marcha la propuesta de la semana: cambia el objetivo de kcal y macros de cada día. Solo cuando el atleta lo haya aprobado.",
      inputSchema: { week: dateArg.optional() },
      annotations: WRITE,
    },
    wrap(async ({ week }) => {
      await acceptPlan(ctx, week);
      return planView(ctx, null, week);
    }),
  );

  server.registerTool(
    "discard_nutrition_plan",
    {
      title: "Descartar propuesta de nutrición",
      description: "Descarta la propuesta de la semana que falta por aceptar. El plan que ya estuviera en marcha sigue igual.",
      inputSchema: { week: dateArg.optional() },
      annotations: DELETE,
    },
    wrap(async ({ week }) => {
      await discardPlan(ctx, week);
      return planView(ctx, null, week);
    }),
  );

  server.registerTool(
    "get_home_menu",
    {
      title: "Menú de la semana",
      description:
        "Lo previsto para comer una semana (por defecto la actual; el domingo, la siguiente): los platos del menú de casa (home) y lo demás, por día y comida, con la cantidad ajustada al objetivo de ese día, si los valores son estimados (estimated) y si ya se ha apuntado (logged).",
      inputSchema: { week: dateArg.optional().describe("Un día de la semana") },
      annotations: READ,
    },
    wrap(({ week }) => menuView(ctx, null, week)),
  );

  server.registerTool(
    "set_home_menu",
    {
      title: "Escribir el menú",
      description:
        "Escribe lo previsto para comer en los días que trae, de hoy en adelante y de una misma semana: sustituye lo previsto sin apuntar de esos días y deja los demás. Cada elemento lleva date, meal, home (true: plato del menú de casa) y una de tres: foodId con amount en g o ml, recipeId con amount en raciones, o name con per (kcal y macros de una ración, estimados). Trainiq ajusta las raciones a las kcal de cada día. No apunta nada en el diario.",
      inputSchema: { items: z.array(MenuItemInput).min(1).max(150) },
      annotations: { ...WRITE, idempotentHint: true },
    },
    wrap(async ({ items }) => menuView(ctx, null, await writeMenu(ctx, items))),
  );

  server.registerTool(
    "update_menu_item",
    {
      title: "Cambiar un plato del menú",
      description:
        "Cambia algo previsto (id de get_home_menu): cantidad (amount, en g, ml o raciones; deja de ajustarse sola), comida (meal) o nombre. Con per (kcal y macros de una ración) o recipeId, corrige los valores de ese plato en todos los días que falten y para las próximas semanas.",
      inputSchema: { id: idArg, ...MenuItemPatch.shape },
      annotations: { ...WRITE, idempotentHint: true },
    },
    wrap(async ({ id, ...patch }) => {
      await updateMenuItem(ctx, id, MenuItemPatch.parse(patch));
      return { updated: id };
    }),
  );

  server.registerTool(
    "delete_menu_item",
    { title: "Quitar un plato del menú", description: "Quita algo previsto del menú (id de get_home_menu). Lo ya apuntado en el diario se conserva.", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await deleteMenuItem(ctx, id);
      return { deleted: id };
    }),
  );

  server.registerTool(
    "log_planned_meal",
    {
      title: "Apuntar lo previsto",
      description: "Apunta en el diario lo previsto en el menú para una comida (o solo un plato, con su id de get_nutrition o get_home_menu). Devuelve el día.",
      inputSchema: { date: dateArg.optional(), meal: mealArg, id: idArg.optional() },
      annotations: WRITE,
    },
    wrap(async ({ date, ...p }) => logMenu(ctx, { ...p, date: date ?? (await localToday()) })),
  );

  server.registerTool(
    "create_food",
    {
      title: "Crear alimento",
      description: "Crea un alimento propio con sus valores por 100 g o ml (p. ej. de la etiqueta). Con barcode, el escáner lo reconoce.",
      inputSchema: FoodInput.shape,
      annotations: WRITE,
    },
    wrap((input) => createFood(ctx, input)),
  );

  server.registerTool(
    "update_food",
    {
      title: "Cambiar un alimento",
      description: "Cambia un alimento propio (own: true en search_food): solo lo que se indica; per100 y portions se sustituyen enteros. Lo ya apuntado conserva sus valores. Para corregir uno que no es suyo, crea una copia con create_food y el mismo barcode.",
      inputSchema: { id: idArg, ...FoodPatch.shape },
      annotations: { ...WRITE, idempotentHint: true },
    },
    wrap(({ id, ...patch }) => updateFood(ctx, id, patch)),
  );

  server.registerTool(
    "delete_food",
    { title: "Borrar un alimento", description: "Borra un alimento propio. Lo ya apuntado y las recetas conservan sus valores.", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await deleteFood(ctx, id);
      return { deleted: id };
    }),
  );

  server.registerTool(
    "list_recipes",
    { title: "Recetas", description: "Recetas del atleta con sus ingredientes, raciones y valores totales y por ración.", inputSchema: {}, annotations: READ },
    wrap(() => nutritionSvc.listRecipes(ctx)),
  );

  server.registerTool(
    "save_recipe",
    {
      title: "Guardar receta",
      description: "Crea una receta (sin id) o la cambia (con id; items reemplaza la lista). Ingredientes con foodId de search_food y amount en g o ml de toda la receta; servings = raciones que salen.",
      inputSchema: { id: idArg.optional(), name: RecipeInput.shape.name.optional(), servings: RecipeInput.shape.servings.optional(), items: RecipeInput.shape.items.optional(), notes: RecipeInput.shape.notes },
      annotations: WRITE,
    },
    wrap(({ id, ...r }) => (id ? nutritionSvc.updateRecipe(ctx, id, r) : nutritionSvc.createRecipe(ctx, RecipeInput.parse(r)))),
  );

  server.registerTool(
    "delete_recipe",
    { title: "Borrar receta", description: "Borra una receta. Lo ya apuntado con ella se conserva.", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await nutritionSvc.deleteRecipe(ctx, id);
      return { deleted: id };
    }),
  );

  // --- Actividades --------------------------------------------------------
  server.registerTool(
    "list_activities",
    { title: "Actividades realizadas", description: "Actividades hechas (sincronizadas o subidas), de la más reciente a la más antigua.", inputSchema: { from: dateArg.optional(), to: dateArg.optional(), sport: Sport.optional(), limit: z.number().int().min(1).max(200).optional() }, annotations: READ },
    wrap(async (args) => (await activitiesSvc.listActivities(ctx, args)).map(({ laps: _, ...a }) => a)),
  );

  server.registerTool(
    "get_activity",
    {
      title: "Detalle de actividad",
      description:
        "Una actividad con sus vueltas, su análisis (mín/media/máx de potencia, pulso, cadencia —en carrera, pasos/min—, velocidad en m/s, altitud y temperatura; trabajo kJ, PN, IV, EF, desacople % Pw:Hr o Pa:Hr, W/kg, subida/bajada y VAM) el cumplimiento por pasos si está vinculada a un entreno con pasos (`stepCompliance`: cada paso con su media, % de tiempo en objetivo y color, y una nota global `score`) y, si se pide, series temporales (pulso, potencia, velocidad, cadencia, altitud, temperatura) reducidas a `points` puntos.",
      inputSchema: { id: idArg, includeStreams: z.boolean().optional(), points: z.number().int().min(50).max(2000).optional() },
      annotations: READ,
    },
    wrap(async ({ id, includeStreams, points }) => {
      const activity = await activitiesSvc.getActivityDetail(ctx, id);
      if (!includeStreams) return activity;
      const s = await activitiesSvc.getActivityStreams(ctx, id);
      const streams = s ? activitiesSvc.downsampleStreams(s, points ?? 300) : null;
      if (streams) {
        delete streams.lat;
        delete streams.lng;
      }
      return { ...activity, streams };
    }),
  );

  server.registerTool(
    "update_activity",
    {
      title: "Editar actividad",
      description:
        "Título, notas, RPE (1-10), deporte, `virtual` (bici: true = virtual o rodillo, sin neumáticos; false = de calle) o los datos de lo hecho si el reloj no contó bien: durationS/movingTimeS (s), distanceM, elevationGainM, calories, avgHr/maxHr, avgPower/normalizedPower y tss (a mano; null vuelve al calculado). Cambiar la distancia o el tiempo recalcula el ritmo medio. Cambiar RPE, deporte, tiempo, distancia, pulso o potencia recalcula el TSS salvo que esté fijado a mano.",
      inputSchema: { id: idArg, ...ActivityPatch.shape },
      annotations: WRITE,
    },
    wrap(({ id, ...patch }) => activitiesSvc.updateActivity(ctx, id, ActivityPatch.parse(patch))),
  );

  server.registerTool(
    "sync_garmin",
    {
      title: "Sincronizar Garmin",
      description:
        "Importa las actividades nuevas de Garmin Connect (desde la última sincronización, o los últimos `days` días). Devuelve cuántas se importaron. Se hace solo cada 10 min y al abrir la app; úsalo si el atleta acaba de entrenar. Con más de 14 días se importa en segundo plano y devuelve el progreso (se puede volver a llamar para verlo).",
      inputSchema: { days: z.number().int().min(1).max(365).optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    wrap(async ({ days }) => {
      if (!deps.garmin) throw new HttpError(503, "Garmin no está configurado en el servidor");
      const status = await deps.garmin.status(ctx);
      if (!status.connected) throw new HttpError(409, "El atleta no ha conectado Garmin (Ajustes de Trainiq)");
      // Un histórico largo tarda más que el tiempo máximo de la petición: en segundo plano.
      if (days && days > 14) return { background: true, ...deps.garmin.startBackfill(ctx, days) };
      return deps.garmin.sync(ctx, { days });
    }),
  );

  // --- Entrenos -----------------------------------------------------------
  server.registerTool(
    "create_workout",
    {
      title: "Crear entreno",
      description:
        "Planifica un entreno en el calendario. Para resistencia usa `structure`: {primaryMetric, items:[{type:'step', kind, duration:{type:'time',seconds}|{type:'distance',meters}|{type:'open'}, target:{metric, unit, low, high}} | {type:'repeat', count, steps:[...]}]}. Duración, distancia y TSS se estiman solos si no se dan. Para fuerza usa create_strength_workout.",
      inputSchema: WorkoutInput.shape,
      annotations: WRITE,
    },
    wrap((input) => workoutsSvc.createWorkout(ctx, WorkoutInput.parse(input))),
  );

  server.registerTool(
    "create_strength_workout",
    {
      title: "Crear entreno de fuerza",
      description:
        "Constructor de fuerza. Bloques `single` (un ejercicio, sus series en orden), `superset` o `circuit` (en la ronda r se hace la serie r de cada ejercicio; `rounds` opcional). Series: reps | durationS | distanceM, load {type:'kg',value}|{type:'pct_1rm',value:0.75}|{type:'bodyweight'}|{type:'rir',value}, rpe, tempo '3-1-1-0', restS. Los exerciseId deben salir de search_exercises.",
      inputSchema: {
        date: dateArg,
        title: z.string().min(1).max(200),
        description: z.string().max(10000).optional(),
        blocks: z.array(StrengthBlock).min(1),
        plannedTss: z.number().nonnegative().optional(),
      },
      annotations: WRITE,
    },
    wrap(async ({ date, title, description, blocks, plannedTss }) => {
      const strength = { blocks };
      const ids = summarizeStrength(strength).exerciseIds;
      const known = await exercisesSvc.getExercises(ctx, ids);
      const names = new Map(known.map((e) => [e.id, e.name]));
      const unknown = ids.filter((id) => !names.has(id));
      if (unknown.length) throw badRequest(`Ejercicios desconocidos: ${unknown.join(", ")}. Búscalos con search_exercises.`);
      for (const b of blocks) for (const e of b.exercises) e.name ??= names.get(e.exerciseId);
      const w = await workoutsSvc.createWorkout(ctx, { date, title, description, sport: "strength", strength, plannedTss });
      return { ...w, summary: summarizeStrength(strength) };
    }),
  );

  server.registerTool(
    "update_workout",
    { title: "Editar entreno", description: "Cambia campos de un entreno (fecha para moverlo, estructura, fuerza, notas, feedback rpe/feel) o sus actividades: activityId fija la principal (null desvincula todas); si se hizo en varias partes, addActivityId vincula una más y removeActivityId quita una (el cumplimiento suma las partes).", inputSchema: { id: idArg, ...WorkoutPatch.shape }, annotations: WRITE },
    wrap(async ({ id, ...patch }) => workoutsSvc.withActivityIds(ctx, await workoutsSvc.updateWorkout(ctx, id, WorkoutPatch.parse(patch)))),
  );

  server.registerTool(
    "copy_workout",
    { title: "Copiar entreno", description: "Duplica un entreno planificado en otra fecha.", inputSchema: { id: idArg, date: dateArg }, annotations: WRITE },
    wrap(({ id, date }) => workoutsSvc.copyWorkout(ctx, id, date)),
  );

  // --- Biblioteca de entrenos ------------------------------------------------
  /** Pone el nombre a los ejercicios de fuerza y rechaza ids que no existen. */
  const checkStrength = async (strength: StrengthWorkout | null | undefined) => {
    if (!strength?.blocks.length) return;
    const ids = summarizeStrength(strength).exerciseIds;
    const known = await exercisesSvc.getExercises(ctx, ids);
    const names = new Map(known.map((e) => [e.id, e.name]));
    const unknown = ids.filter((id) => !names.has(id));
    if (unknown.length) throw badRequest(`Ejercicios desconocidos: ${unknown.join(", ")}. Búscalos con search_exercises.`);
    for (const b of strength.blocks) for (const e of b.exercises) e.name ??= names.get(e.exerciseId);
  };

  server.registerTool(
    "list_library_workouts",
    {
      title: "Biblioteca de entrenos",
      description:
        "Plantillas de la biblioteca del atleta (carpeta, deporte, título, pasos o fuerza) con duración, distancia y TSS estimados con sus umbrales actuales, y la lista de carpetas (también las vacías) con cuántas plantillas tiene cada una. Filtros opcionales: texto (título, descripción o carpeta), carpeta y deporte. Úsalas antes de construir un entreno desde cero.",
      inputSchema: {
        search: z.string().max(200).optional().describe("Texto a buscar en título, descripción o carpeta"),
        folder: z.string().max(80).optional().describe("Solo esta carpeta; cadena vacía = sin carpeta"),
        sport: Sport.optional(),
      },
      annotations: READ,
    },
    wrap(async ({ search, folder, sport }) => ({
      folders: await templatesSvc.listFolders(ctx),
      templates: await templatesSvc.listTemplates(ctx, { search, sport, folder: folder === undefined ? undefined : folder.trim() || null }),
    })),
  );

  server.registerTool(
    "create_library_workout",
    {
      title: "Crear plantilla en la biblioteca",
      description:
        "Crea una plantilla en la biblioteca, sin fecha. Resistencia: `structure` como en create_workout, con intensidades relativas al umbral (pct_ftp, pct_threshold_pace, pct_threshold_hr) para que sirva aunque cambien los umbrales. Fuerza: sport 'strength' y `strength: {blocks}` como en create_strength_workout (exerciseId de search_exercises). `folder` opcional (se crea si no existe). Confirma antes con el atleta.",
      inputSchema: TemplateInput.shape,
      annotations: WRITE,
    },
    wrap(async (input) => {
      const t = TemplateInput.parse(input);
      await checkStrength(t.strength);
      return templatesSvc.createTemplate(ctx, t);
    }),
  );

  server.registerTool(
    "update_library_workout",
    {
      title: "Cambiar plantilla de la biblioteca",
      description:
        "Cambia una plantilla (list_library_workouts): título, carpeta (null = sin carpeta), descripción, pasos (`structure`) o fuerza (`strength`). Solo se cambian los campos que pases; `structure`/`strength` se sustituyen enteros. No toca los entrenos ya puestos en el calendario. Confirma antes con el atleta.",
      inputSchema: { id: idArg.describe("Id de la plantilla"), ...TemplatePatch.shape },
      annotations: WRITE,
    },
    wrap(async ({ id, ...patch }) => {
      const p = TemplatePatch.parse(patch);
      await checkStrength(p.strength);
      return templatesSvc.updateTemplate(ctx, id, p);
    }),
  );

  server.registerTool(
    "delete_library_workout",
    {
      title: "Borrar plantilla de la biblioteca",
      description: "Borra una plantilla de la biblioteca (los entrenos ya puestos en el calendario no se tocan). Confirma antes con el atleta.",
      inputSchema: { id: idArg.describe("Id de la plantilla") },
      annotations: DELETE,
    },
    wrap(async ({ id }) => {
      await templatesSvc.deleteTemplate(ctx, id);
      return { deleted: id };
    }),
  );

  server.registerTool(
    "create_library_folder",
    {
      title: "Crear carpeta en la biblioteca",
      description: "Crea una carpeta vacía en la biblioteca de entrenos. Confirma antes con el atleta.",
      inputSchema: { name: FolderName },
      annotations: WRITE,
    },
    wrap(({ name }) => templatesSvc.createFolder(ctx, name)),
  );

  server.registerTool(
    "rename_library_folder",
    {
      title: "Cambiar el nombre de una carpeta",
      description: "Cambia el nombre de una carpeta de la biblioteca y de todas sus plantillas; si ya hay otra con el nombre nuevo, se juntan. Confirma antes con el atleta.",
      inputSchema: { from: FolderName.describe("Nombre actual"), to: FolderName.describe("Nombre nuevo") },
      annotations: WRITE,
    },
    wrap(({ from, to }) => templatesSvc.renameFolder(ctx, from, to)),
  );

  server.registerTool(
    "delete_library_folder",
    {
      title: "Borrar carpeta de la biblioteca",
      description:
        "Borra una carpeta de la biblioteca. `templates`: 'move' (por defecto) deja sus plantillas en «Sin carpeta»; 'delete' las borra también. Confirma antes con el atleta, diciéndole cuántas plantillas tiene.",
      inputSchema: { name: FolderName, templates: z.enum(["move", "delete"]).optional() },
      annotations: DELETE,
    },
    wrap(({ name, templates }) => templatesSvc.deleteFolder(ctx, { name, templates })),
  );

  server.registerTool(
    "schedule_library_workout",
    {
      title: "Poner una plantilla en el calendario",
      description: "Crea en el calendario, en la fecha dada, un entreno a partir de una plantilla de la biblioteca (list_library_workouts). Confirma antes con el atleta.",
      inputSchema: { id: idArg.describe("Id de la plantilla"), date: dateArg },
      annotations: WRITE,
    },
    wrap(({ id, date }) => templatesSvc.scheduleTemplate(ctx, id, date)),
  );

  server.registerTool(
    "save_library_workout",
    {
      title: "Guardar un entreno en la biblioteca",
      description: "Guarda en la biblioteca una copia de un entreno del calendario (pasos o fuerza, descripción y notas), con título y carpeta opcionales. Confirma antes con el atleta.",
      inputSchema: {
        workout_id: idArg.describe("Id del entreno del calendario"),
        title: z.string().min(1).max(200).optional(),
        folder: z.string().min(1).max(80).optional().describe("Carpeta (se crea si no existe)"),
      },
      annotations: WRITE,
    },
    wrap(({ workout_id, title, folder }) => templatesSvc.templateFromWorkout(ctx, { workoutId: workout_id, title, folder })),
  );

  server.registerTool(
    "delete_workout",
    { title: "Borrar entreno", description: "Borra un entreno planificado (la actividad vinculada se conserva).", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await workoutsSvc.deleteWorkout(ctx, id);
      return { deleted: id };
    }),
  );

  // --- Ejercicios ---------------------------------------------------------
  server.registerTool(
    "search_exercises",
    { title: "Buscar ejercicios", description: "Busca en la base de datos de ejercicios de fuerza por texto (español), categoría, músculo o material.", inputSchema: exercisesSvc.ExerciseQuery.shape, annotations: READ },
    wrap((q) => exercisesSvc.searchExercises(ctx, exercisesSvc.ExerciseQuery.parse(q))),
  );

  server.registerTool(
    "create_exercise",
    { title: "Crear ejercicio", description: "Añade un ejercicio propio del atleta a la base de datos.", inputSchema: exercisesSvc.ExerciseInput.shape, annotations: WRITE },
    wrap((input) => exercisesSvc.createExercise(ctx, exercisesSvc.ExerciseInput.parse(input))),
  );

  server.registerTool(
    "search_garmin_exercises",
    {
      title: "Buscar ejercicios de Garmin",
      description:
        "Busca en el catálogo de ejercicios de Garmin Connect por palabras en inglés («hip flexor», «band», «goblet squat»). Devuelve pares category/name para set_exercise_garmin o create_exercise (garmin). name vacío = solo la categoría.",
      inputSchema: { q: z.string().min(1).max(100) },
      annotations: READ,
    },
    wrap(async ({ q }) => searchGarminExercises(q, 50)),
  );

  server.registerTool(
    "set_exercise_garmin",
    {
      title: "Ejercicio de Garmin de un ejercicio propio",
      description:
        "Fija el ejercicio de Garmin (de search_garmin_exercises) de un ejercicio propio del atleta, para que los entrenos de fuerza lleguen al reloj con ese ejercicio y su animación. null = el genérico de su categoría. Los del catálogo de Trainiq ya lo traen.",
      inputSchema: { exerciseId: z.string(), garmin: GarminExercise.nullable() },
      annotations: { ...WRITE, idempotentHint: true },
    },
    wrap(({ exerciseId, garmin }) => exercisesSvc.setExerciseGarmin(ctx, exerciseId, garmin)),
  );

  // --- Eventos ------------------------------------------------------------
  server.registerTool(
    "list_events",
    { title: "Eventos", description: "Competiciones y otros eventos entre dos fechas (prioridad A/B/C).", inputSchema: { from: dateArg, to: dateArg }, annotations: READ },
    wrap(({ from, to }) => eventsSvc.listEvents(ctx, from, to)),
  );

  server.registerTool(
    "create_event",
    { title: "Crear evento", description: "Añade una competición u otro evento al calendario.", inputSchema: EventInput.shape, annotations: WRITE },
    wrap((input) => eventsSvc.createEvent(ctx, EventInput.parse(input))),
  );

  server.registerTool(
    "update_event",
    { title: "Editar evento", description: "Cambia un evento.", inputSchema: { id: idArg, ...EventPatch.shape }, annotations: WRITE },
    wrap(({ id, ...patch }) => eventsSvc.updateEvent(ctx, id, EventPatch.parse(patch))),
  );

  server.registerTool(
    "delete_event",
    { title: "Borrar evento", description: "Borra un evento.", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await eventsSvc.deleteEvent(ctx, id);
      return { deleted: id };
    }),
  );

  // --- Tiempo, avituallamiento y avisos ----------------------------------------------
  server.registerTool(
    "get_weather",
    {
      title: "Tiempo",
      description:
        "Previsión de Open-Meteo en la localidad del atleta (Ajustes → Perfil) para un día de los próximos 14 (por horas de 6 a 22, con consejos si tiene entrenos de fuera: lluvia, calor, frío, viento) y la previsión diaria de las carreras de los próximos 14 días en su lugar. day = null si no hay localidad o el día cae fuera de la previsión.",
      inputSchema: { date: dateArg.optional().describe("Día (por defecto hoy)") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    wrap(async ({ date }) => {
      const u = await getUser(ctx);
      return { place: u.weatherPlace, day: await weatherSvc.dayWeather(ctx, date), events: await weatherSvc.eventsWeather(ctx) };
    }),
  );

  server.registerTool(
    "get_fueling_plan",
    {
      title: "Plan de avituallamiento",
      description:
        "Plan de avituallamiento de una carrera (eventId) o de un entreno largo de más de 90' (workoutId): hidratos (g/h), líquido (ml/h) y sodio (mg/h), tramos (en triatlón, natación/bici/carrera con sus g/h), plan minuto a minuto con los productos del atleta (atS = segundos desde la salida; negativo = antes), totales y lo que hay que llevar. suggested = true si son los valores propuestos (no guardados). Son pautas generales de deporte, no consejo médico.",
      inputSchema: { eventId: idArg.optional(), workoutId: idArg.optional() },
      annotations: READ,
    },
    wrap(async ({ eventId, workoutId }) => {
      if (eventId) return fuelingSvc.eventFueling(ctx, eventId);
      if (workoutId) return (await fuelingSvc.workoutFueling(ctx, workoutId)) ?? { plan: null, reason: "El entreno dura menos de 90' o no lleva avituallamiento" };
      throw badRequest("Indica eventId o workoutId");
    }),
  );

  server.registerTool(
    "set_fueling_plan",
    {
      title: "Guardar plan de avituallamiento",
      description:
        "Guarda los ajustes del plan de avituallamiento de una carrera (los de get_fueling_plan cambiados): segments (sport swim|bike|run|other, durationS, carbsPerHour opcional por tramo), carbsPerHour, fluidMlPerHour, sodiumMgPerHour, productIds (ids de los productos del atleta; vacío = todos), intervalMin (10–45) y notes. settings = null vuelve al propuesto. Para cambiar los productos del atleta, products (lista completa: id, name, kind gel|drink|bar|chew|other, carbsG, sodiumMg, fluidMl, caffeineMg). Confirma con el atleta antes.",
      inputSchema: { eventId: idArg.optional(), settings: FuelingSettings.nullable().optional(), products: FuelProducts.nullable().optional() },
      annotations: WRITE,
    },
    wrap(async ({ eventId, settings, products }) => {
      if (products !== undefined) await fuelingSvc.setFuelProducts(ctx, products);
      if (eventId && settings !== undefined) return fuelingSvc.setEventFueling(ctx, eventId, settings);
      if (eventId) return fuelingSvc.eventFueling(ctx, eventId);
      if (products !== undefined) return fuelingSvc.getFuelProducts(ctx);
      throw badRequest("Indica eventId con settings, o products");
    }),
  );

  server.registerTool(
    "get_alerts",
    {
      title: "Avisos",
      description:
        "Avisos activos del atleta (los mismos que salen arriba en Inicio y en el móvil): fatiga alta (TSB < −30 dos días), carga subiendo rápido (+7 CTL en 7 días), afinar antes de la carrera A (14 días o menos), entrenos clave sin hacer esta semana, tiempo para el entreno de fuera de mañana, material en sus km de aviso y Garmin sin sincronizar (> 36 h). Con los ajustes (avisos apagados y hora del aviso del móvil).",
      inputSchema: {},
      annotations: READ,
    },
    wrap(() => alertsSvc.alerts(ctx)),
  );

  registerPrompts(server);

  // --- Notas del calendario -------------------------------------------------------
  server.registerTool(
    "create_note",
    {
      title: "Crear nota",
      description: "Añade una nota a un día del calendario (para el atleta, la entrenadora o la IA). Las notas salen en get_calendar (days[].notes).",
      inputSchema: NoteInput.shape,
      annotations: WRITE,
    },
    wrap((input) => notesSvc.createNote(ctx, NoteInput.parse(input))),
  );

  server.registerTool(
    "update_note",
    { title: "Editar nota", description: "Cambia la fecha, el título o el texto de una nota.", inputSchema: { id: idArg, ...NotePatch.shape }, annotations: WRITE },
    wrap(({ id, ...patch }) => notesSvc.updateNote(ctx, id, NotePatch.parse(patch))),
  );

  server.registerTool(
    "delete_note",
    { title: "Borrar nota", description: "Borra una nota del calendario.", inputSchema: { id: idArg }, annotations: DELETE },
    wrap(async ({ id }) => {
      await notesSvc.deleteNote(ctx, id);
      return { deleted: id };
    }),
  );

  // --- Cerebro (repo de conocimiento del atleta, solo lectura) -----------------
  const cerebro = deps.cerebro;
  if (cerebro) {
    server.registerTool(
      "list_cerebro_files",
      {
        title: "Archivos del cerebro",
        description:
          "Lista los archivos Markdown del «cerebro» del atleta (repo de GitHub con su wiki: perfil, zonas, objetivos, reglas de planificación, decisiones vigentes, salud; y operaciones: bloque actual, revisiones semanales, sesiones clave, decisiones). Error si no tiene cerebro conectado.",
        annotations: READ,
      },
      wrap(async () => ({ ...(await cerebro.status(ctx)), files: await cerebro.files(ctx) })),
    );

    server.registerTool(
      "read_cerebro_file",
      {
        title: "Leer archivo del cerebro",
        description: "Devuelve el contenido de un archivo Markdown del cerebro (ruta de list_cerebro_files, p. ej. operaciones/bloques/bloque_actual.md). Empieza por CLAUDE.md si existe: son sus reglas.",
        inputSchema: { path: z.string().min(1).max(300) },
        annotations: READ,
      },
      wrap(({ path }) => cerebro.read(ctx, path)),
    );

    server.registerTool(
      "write_cerebro_file",
      {
        title: "Escribir archivo del cerebro",
        description:
          "Crea o reescribe entero un archivo Markdown del cerebro guardado en Trainiq (p. ej. la revisión de la semana en operaciones/semanas/AAAA-Sww.md o las decisiones vigentes). Guarda la versión anterior en el historial (se puede restaurar). Solo para el cerebro en Trainiq: si está en GitHub, se cambia allí con un PR. Confirma antes con el atleta.",
        inputSchema: {
          path: z.string().min(4).max(200).describe("Ruta del archivo .md"),
          content: z.string().max(200_000).describe("Contenido completo del archivo"),
          message: z.string().max(300).describe("Qué cambia y por qué (queda en el historial)"),
        },
        annotations: { ...WRITE, idempotentHint: true },
      },
      wrap(({ path, content, message }) => cerebro.writeFile(ctx, path, content, { author: "claude", message })),
    );

    server.registerTool(
      "search_cerebro",
      {
        title: "Buscar en el cerebro",
        description:
          "Busca un texto en todos los archivos del cerebro (sin distinguir mayúsculas ni tildes) y devuelve archivo, línea y texto de cada coincidencia (línea 0 = coincide el nombre del archivo). Útil para encontrar dónde se habla de una lesión, una carrera o una decisión antes de leer o editar.",
        inputSchema: {
          query: z.string().min(2).max(200),
          limit: z.number().int().min(1).max(200).optional().describe("Máximo de coincidencias (por defecto 40)"),
        },
        annotations: READ,
      },
      wrap(({ query, limit }) => cerebro.search(ctx, query, limit)),
    );

    server.registerTool(
      "edit_cerebro_file",
      {
        title: "Editar un fragmento del cerebro",
        description:
          "Sustituye un fragmento exacto de un archivo del cerebro en Trainiq por otro (old_text debe aparecer una sola vez: incluye contexto si se repite). Más seguro que reescribir el archivo entero con write_cerebro_file. Guarda la versión anterior en el historial. Confirma antes con el atleta.",
        inputSchema: {
          path: z.string().min(4).max(200),
          old_text: z.string().min(1).max(50_000).describe("Texto exacto a sustituir"),
          new_text: z.string().max(100_000).describe("Texto nuevo (vacío para quitarlo)"),
          message: z.string().max(300).describe("Qué cambia y por qué (queda en el historial)"),
        },
        annotations: WRITE,
      },
      wrap(({ path, old_text, new_text, message }) => cerebro.editFile(ctx, path, old_text, new_text, { author: "claude", message })),
    );

    server.registerTool(
      "move_cerebro_file",
      {
        title: "Mover o renombrar un archivo del cerebro",
        description: "Mueve o renombra un archivo del cerebro en Trainiq (falla si el destino ya existe). Confirma antes con el atleta.",
        inputSchema: {
          from: z.string().min(4).max(200),
          to: z.string().min(4).max(200),
          message: z.string().max(300).optional(),
        },
        annotations: WRITE,
      },
      wrap(({ from, to, message }) => cerebro.moveFile(ctx, from, to, { author: "claude", message: message ?? `Movido de ${from} a ${to}` })),
    );

    server.registerTool(
      "delete_cerebro_file",
      {
        title: "Borrar un archivo del cerebro",
        description:
          "Borra un archivo del cerebro en Trainiq. Su última versión queda en el historial (cerebro_history) y se puede restaurar desde la app. Confirma antes con el atleta.",
        inputSchema: { path: z.string().min(4).max(200), message: z.string().max(300).optional() },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      },
      wrap(async ({ path, message }) => {
        await cerebro.deleteFile(ctx, path, { author: "claude", message: message ?? `Borrado ${path}` });
        return { deleted: path };
      }),
    );

    server.registerTool(
      "cerebro_history",
      {
        title: "Historial del cerebro",
        description:
          "Últimos cambios del cerebro en Trainiq (quién: atleta, atleta-ia o claude; qué archivo; mensaje y fecha), de todo el cerebro o de un archivo. Con version_id devuelve el contenido de esa versión (lo que había antes del cambio).",
        inputSchema: {
          path: z.string().max(200).optional().describe("Solo los cambios de este archivo"),
          version_id: z.string().uuid().optional().describe("Devolver el contenido de esta versión"),
        },
        annotations: READ,
      },
      wrap(({ path, version_id }) => (version_id ? cerebro.version(ctx, version_id) : cerebro.history(ctx, path))),
    );
  }

  return server;
}
