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
  WorkoutInput,
  WorkoutPatch,
  ActivityPatch,
  addDays,
  summarizeStrength,
  today,
  ageOn,
  ZONE_MODELS,
} from "@trainiq/core";
import { desc, eq } from "drizzle-orm";
import { aiAnalyses } from "../db/schema.js";
import { HttpError, badRequest } from "../errors.js";
import { listPlans } from "../services/aiPlans.js";
import * as performanceSvc from "../services/performance.js";
import * as activitiesSvc from "../services/activities.js";
import type { Ctx } from "../services/context.js";
import * as dash from "../services/dashboard.js";
import * as eventsSvc from "../services/events.js";
import * as exercisesSvc from "../services/exercises.js";
import * as notesSvc from "../services/notes.js";
import type { CerebroService } from "../services/cerebro.js";
import type { GarminService } from "../services/garmin.js";
import { getUser, publicUser, updateProfile, zonesSummary } from "../services/profile.js";
import * as workoutsSvc from "../services/workouts.js";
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
export function createMcpServer(ctx: Ctx, deps: { garmin?: GarminService; cerebro?: CerebroService } = {}): McpServer {
  const server = new McpServer({ name: "trainiq", version: "0.1.0" }, { instructions: INSTRUCTIONS });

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
      description: "Cambia umbrales del atleta (por defecto: ftp en W, lthr/maxHr/restHr en lpm, thresholdPace en s/km, css en s/100 m, weightKg) y/o `zones`, que REEMPLAZA toda la configuración de zonas: listas hr/power/pace con {sport: \"default\" o deporte, method: modelo o \"custom\", umbrales propios de la disciplina}. Lee antes get_zones para no perder disciplinas. Opcionalmente recalcula el TSS de todas las actividades.",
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
    { title: "Portada", description: "Resumen actual: forma (CTL/ATL/TSB, ramp rate), semana en curso planificado vs hecho, próximos eventos y últimas actividades.", annotations: READ },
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
        "Estimaciones de los últimos 90 días: CP de carrera y FTP de ciclismo (modelo de potencia crítica, con W′), VDOT de Daniels con predicciones de 5K, 10K, media y maratón, mejores marcas por distancia, umbrales en uso, si se actualizan solos y evolución semanal del último año.",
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
        "Una actividad con sus vueltas, su análisis (mín/media/máx de potencia, pulso, cadencia —en carrera, pasos/min—, velocidad en m/s, altitud y temperatura; trabajo kJ, PN, IV, EF, desacople % Pw:Hr o Pa:Hr, W/kg, subida/bajada y VAM) y, si se pide, series temporales (pulso, potencia, velocidad, cadencia, altitud, temperatura) reducidas a `points` puntos.",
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
        "Título, notas, RPE (1-10), deporte o los datos de lo hecho si el reloj no contó bien: durationS/movingTimeS (s), distanceM, elevationGainM, calories, avgHr/maxHr, avgPower/normalizedPower y tss (a mano; null vuelve al calculado). Cambiar RPE, deporte, tiempo, pulso o potencia recalcula el TSS salvo que esté fijado a mano.",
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
  }

  return server;
}
