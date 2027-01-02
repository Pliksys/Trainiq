import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import {
  PLAN_AI_SCHEMA,
  PLAN_STATUS_MARK,
  addDays,
  blockArchiveName,
  defaultPlanSports,
  insertLogEntry,
  isoWeekLabel,
  computePmc,
  planRemovalsFromAi,
  planWorkoutsFromAi,
  requestedSports,
  startOfWeek,
  today as todayIn,
  type AiPlan,
  type PlanContent,
  type PlanRequest,
  entryDefaults,
} from "@trainiq/core";
import { aiAnalyses, aiPlans, trainerplanWorkouts } from "../db/schema.js";
import { HttpError, notFound } from "../errors.js";
import { dailyTss } from "./activities.js";
import { athleteContext, type AiService } from "./ai.js";
import type { CerebroService } from "./cerebro.js";
import type { Ctx } from "./context.js";
import type { TrainerPlanService } from "./trainerplan.js";
import { formReport, weekReport } from "./insights.js";
import { getUser, thresholdsOf, zonesSummary } from "./profile.js";
import { isMovekitExercise, searchExercises } from "./exercises.js";
import { createWorkout, deleteWorkout, listWorkouts, planFields, updateWorkout } from "./workouts.js";

/**
 * Coach › Planificar: Atleta IA propone la semana (entrenos estructurados día a día) y el
 * atleta la revisa y aplica los que quiera. La propuesta se genera en segundo plano (tarda
 * en torno a un minuto) y la web y la app la consultan hasta que está lista.
 */

export type AiPlanRow = typeof aiPlans.$inferSelect;

const PLAN_SYSTEM = `Eres «Atleta IA», el entrenador de Trainiq (planificación estilo TrainingPeaks) de un atleta de resistencia (triatlón, carrera, ciclismo, natación). Propones su semana de entrenamiento y la ajustas con él hasta que le convence.

Recibes sus datos reales de Trainiq en JSON (umbrales y zonas, forma CTL/ATL/TSB, eventos, recuperación, las últimas semanas, lo ya planificado en la semana con su id y origen, el catálogo de ejercicios, sus últimas sesiones de fuerza y movilidad y los análisis de Atleta IA) y, si lo tiene, su «cerebro»: extractos (bloque actual, decisiones vigentes, objetivos, salud) y, para planificar, el bloque actual entero, su rutina de fuerza y movilidad, la última revisión semanal y el principio de log.md. Respeta el cerebro: si fija reglas (días de descanso, cargas máximas, sesiones fijas como la natación con el equipo, la progresión de fuerza), cúmplelas.

Reglas de planificación:
- Usa solo los datos que recibes; no inventes umbrales, marcas ni molestias. Ante dolor o señales raras, prudencia y sin consejo médico.
- Carga total: carrera, bici, natación, fuerza y movilidad suman. Progresión razonable (fitness +3 a +6 CTL/semana como mucho) salvo que el cerebro diga otra cosa.
- Deportes: planifica solo los de request.sports ("strength" = fuerza, "mobility" = movilidad). Cada atleta es distinto: a quien solo corre no le pongas bici ni natación. Sin "strength" ni "mobility", nada de gimnasio ni movilidad.
- Indicaciones del atleta (request.note y, al ajustar, la conversación): mandan sobre tus preferencias, salvo que choquen con su salud o con una regla del cerebro (entonces dilo en reply).
- Disponibilidad: minutos por día (0 = descanso obligatorio; null = sin límite, pero sé realista). Como mucho dos sesiones por día.
- Entrenadora o entrenador (coachPlan, de TrainerPlan): si hay plan publicado para la semana, es la referencia. Lo que ya está importado al calendario aparece en targetWeek.alreadyPlanned con source "trainerplan". Si coachPlan es [] es que aún no lo ha publicado.
- Lo ya planificado (targetWeek.alreadyPlanned, con id): por defecto se queda. Si hay que quitar algo (p. ej. una calidad de la entrenadora en semana de descarga, porque lo pide el atleta), ponlo en removals con su id y el motivo. Si hay que cambiarlo (acortarlo, otra intensidad, otro día), crea el entreno nuevo con replacesId = id del que sustituye (se modifica en su sitio); si no sustituye nada, replacesId = "". Nunca lo dejes solo dicho en el texto: lo que no esté en removals o replacesId no cambia. No repitas lo que se queda.
- Esbozo del atleta: si el bloque actual (cerebroFiles.currentBlock) trae notas o un esbozo para la semana pedida (p. ej. una sección «Pasa a la semana …» con datos declarados, citas, disponibilidad o propuestas sin decidir), úsalo como punto de partida junto con coachPlan: lo declarado por el atleta manda; lo que esté «sin decidir», decídelo tú con los datos y dilo en summary.
- Cierre: antes de planificar, mira cómo fue la semana anterior a la planificada (closingWeek: hecho frente a planificado, sensaciones, notas) y tenlo en cuenta.
- Solo días desde «firstDay» (no se planifica el pasado).
- Competiciones de la semana: no crees un entreno para la carrera (ya está como evento); planifica la descarga y una activación corta el día anterior. Para un evento A o B, llega con forma (TSB) entre +5 y +25 (B: 0 a +20).
- Fechas YYYY-MM-DD, solo de la semana pedida.

Formato de cada entreno de resistencia (campo items, pasos en orden):
- Cada item es un paso (repeat = 1, steps vacío) o un bloque que repite sus steps (repeat > 1).
- kind: warmup, active, recovery, rest, cooldown u other. Duración con durationSec o distanceM (el otro a null).
- Objetivo con targetMetric + targetUnit + low/high, relativo al umbral del atleta: bici pct_ftp (0.65 = 65 % FTP); carrera pct_threshold_pace (fracción de la velocidad umbral: 0.85 suave, 1.0 umbral, 1.05 más rápido); natación pct_css (igual que el ritmo); pulso pct_lthr; o rpe (1-10). Sin objetivo, los tres a null.
- primaryMetric: power (bici con potencia), pace (carrera y natación), heart_rate o rpe. exercises = [].

Fuerza y movilidad (constructor de fuerza, obligatorio):
- sport "strength" para las dos (la movilidad se titula «Movilidad …»), items vacío y primaryMetric null.
- exercises: un elemento por ejercicio, en orden, con exerciseId del catálogo («exercises» en los datos; usa los mismos que en sus últimas sesiones y en su rutina del cerebro; si un ejercicio de la rutina no está en el catálogo, elige el más parecido y dilo en notes).
- sets, en texto: «3x10» (series x repeticiones), «2x45s» (segundos, para isométricos y estiramientos), «@16kg» si lleva peso (según sus últimas cargas y la progresión de su rutina), «rir2» si se pauta por reserva, «desc90» el descanso en segundos; p. ej. «3x8 @20kg desc90», «2x10 rir2», «2x30s». Si cambian serie a serie, separadas por comas: «10@16kg, 10@16kg, 8@18kg». Con mancuernas, @kg es el peso de cada mancuerna; en ejercicios unilaterales, las repeticiones son por lado.
- group: "" para un ejercicio suelto; la misma letra en ejercicios seguidos para una superserie (A, A) o un circuito (B, B, B, B).
- Sigue la fase y la dosis de su rutina (desarrollo, mantenimiento, descarga…) y la evolución de sus últimas sesiones; en semana de descarga, menos series y sin pierna pesada.
- description: el propósito, breve.

Para todos: durationMin, distanceKm (o null) y tss estimados; description breve en español de España, tuteando.

title: el nombre de la semana (p. ej. «Semana de descarga para Aspe»). summary: por qué esta semana, entre 50 y 120 palabras, Markdown sencillo, tuteando.
reply: al ajustar, contesta a lo que pregunta o pide el atleta y di qué has cambiado (Markdown sencillo, 30 a 150 palabras); en la primera propuesta, cadena vacía.
review: el cierre de closingWeek en 60 a 150 palabras (hecho frente a lo planificado, lo que se saltó o se hizo de más, carga y sensaciones, qué se arrastra).

Cerebro (si cerebroFiles no es null; si es null, los cuatro campos siguientes vacíos):
- weekReview: el Markdown completo de la revisión de la semana cerrada (cerebroFiles.weekReviewPath) con el MISMO formato, títulos y estilo que cerebroFiles.lastReview; si cerebroFiles.weekReviewExists es true, cadena vacía (ya está escrita).
- blockFile: el nuevo bloque actual (cerebroFiles.blockPath) con la semana planificada, con el MISMO formato, títulos y estilo que cerebroFiles.currentBlock (sesiones clave día a día con lo que se queda, lo nuevo, lo sustituido y lo quitado, fuerza y movilidad con sus ejercicios, riesgos, pendientes…). Donde ponga el estado escribe exactamente {{ESTADO}} (se sustituye por la fecha en que el atleta la aplique). Si no hay bloque actual, uno sencillo con esa estructura.
- archiveSlug: dos o tres palabras sobre la semana que se cierra para archivar su bloque (p. ej. «ruta 091»).
- logEntry: una entrada para log.md con el mismo formato que las de cerebroFiles.logHead (p. ej. «## [AAAA-MM-DD] planificación | Semana AAAA-Sww» y sus viñetas), sin inventar.`;

const r1 = (x: number) => Math.round(x * 10) / 10;

export async function listPlans(ctx: Ctx, limit = 10) {
  return ctx.db.select().from(aiPlans).where(eq(aiPlans.userId, ctx.userId)).orderBy(desc(aiPlans.createdAt)).limit(limit);
}

export async function getPlan(ctx: Ctx, id: string): Promise<AiPlanRow> {
  const [p] = await ctx.db.select().from(aiPlans).where(and(eq(aiPlans.id, id), eq(aiPlans.userId, ctx.userId)));
  if (!p) throw notFound("Propuesta");
  return p;
}

/** Lunes de la semana que viene. */
/** Semana que se propone al abrir Planificar: la actual de lunes a sábado; el domingo, la siguiente. */
export async function defaultWeekStart(ctx: Ctx): Promise<string> {
  const today = todayIn((await getUser(ctx)).timeZone);
  const monday = startOfWeek(today);
  return today === addDays(monday, 6) ? addDays(monday, 7) : monday;
}

export async function nextWeekStart(ctx: Ctx): Promise<string> {
  return addDays(startOfWeek(todayIn((await getUser(ctx)).timeZone)), 7);
}

/** Crea la propuesta y la genera en segundo plano. */
export interface PlanDeps {
  trainerplan?: TrainerPlanService;
  cerebro?: CerebroService;
  log?: (m: string) => void;
  /** Aviso al móvil cuando una propuesta que esperaba a TrainerPlan está lista. */
  notify?: (ctx: Ctx, msg: { title: string; body: string; data?: Record<string, unknown> }) => Promise<unknown>;
}

/** Lo que la pantalla necesita antes de preparar: deportes por defecto, TrainerPlan y cerebro. */
export async function planPrep(ctx: Ctx, weekStart: string | undefined, deps: PlanDeps) {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const ws = startOfWeek(weekStart ?? addDays(startOfWeek(today), 7));
  let trainerplan: { connected: boolean; published: number } | null = null;
  if (deps.trainerplan) {
    try {
      const list = await deps.trainerplan.planFor(ctx, ws, addDays(ws, 6));
      trainerplan = list ? { connected: true, published: list.length } : null;
    } catch {
      trainerplan = { connected: true, published: -1 };
    }
  }
  const cerebro = deps.cerebro ? !!(await deps.cerebro.status(ctx).catch(() => null)) : false;
  return {
    weekStart: ws,
    thisWeek: startOfWeek(today),
    nextWeek: addDays(startOfWeek(today), 7),
    isoWeek: isoWeekLabel(ws),
    sports: defaultPlanSports(user.athleteType),
    trainerplan,
    cerebro: cerebro ? { connected: true, kind: (await deps.cerebro!.status(ctx))!.kind, path: BLOCK_PATH } : null,
  };
}


export async function startPlan(ctx: Ctx, ai: AiService, req: PlanRequest, deps: PlanDeps = {}): Promise<AiPlanRow> {
  if (!(await ai.availableFor(ctx))) throw new HttpError(409, "Añade tu clave de la API de Anthropic en Configuración › IA");
  const user = await getUser(ctx);
  if (!user.aiEnabled) throw new HttpError(409, "La IA está desactivada en Configuración › IA");
  const today = todayIn(user.timeZone);
  const weekStart = startOfWeek(req.weekStart ?? addDays(startOfWeek(today), 7));
  if (addDays(weekStart, 6) < today) throw new HttpError(400, "Esa semana ya ha pasado");
  const running = (await listPlans(ctx, 3)).find((p) => p.status === "generating" && Date.now() - p.updatedAt.getTime() < 10 * 60_000);
  if (running) throw new HttpError(409, "Ya hay una propuesta preparándose");
  let wait = false;
  if (req.waitForTrainerplan) {
    const list = deps.trainerplan ? await deps.trainerplan.planFor(ctx, weekStart, addDays(weekStart, 6)) : null;
    if (!list) throw new HttpError(400, "Para esperar a TrainerPlan, conéctalo en Configuración › Conexiones");
    wait = list.length === 0; // si ya ha publicado, se prepara ya
  }
  // Una propuesta nueva sustituye a la que esperaba a TrainerPlan esa semana.
  await ctx.db
    .update(aiPlans)
    .set({ status: "discarded", updatedAt: new Date() })
    .where(and(eq(aiPlans.userId, ctx.userId), eq(aiPlans.weekStart, weekStart), eq(aiPlans.status, "waiting")));
  const options = { ...req, weekStart };
  const [row] = await ctx.db
    .insert(aiPlans)
    .values({ userId: ctx.userId, weekStart, options, status: wait ? "waiting" : "generating" })
    .returning();
  if (!wait) runInBackground(ctx, row!.id, () => generate(ctx, ai, row!.id, options, deps), deps, null);
  return row!;
}

/**
 * Propuestas que esperan a TrainerPlan: en cuanto la entrenadora publica la semana (y ya se ha
 * importado al calendario), se preparan y se avisa al móvil. Lo llama el planificador de
 * TrainerPlan después de cada importación. Si la semana termina sin que publique, error.
 */
export async function launchWaitingPlans(db: Db, ai: AiService, deps: PlanDeps): Promise<number> {
  if (!deps.trainerplan) return 0;
  const waiting = await db.select().from(aiPlans).where(eq(aiPlans.status, "waiting"));
  let launched = 0;
  for (const p of waiting) {
    const ctx: Ctx = { db, userId: p.userId };
    const fail = (error: string) => db.update(aiPlans).set({ status: "error", error, updatedAt: new Date() }).where(and(eq(aiPlans.id, p.id), eq(aiPlans.status, "waiting")));
    try {
      const user = await getUser(ctx);
      if (addDays(p.weekStart, 6) < todayIn(user.timeZone)) {
        await fail("La semana terminó sin que tu entrenador/a la publicara en TrainerPlan");
        continue;
      }
      const list = await deps.trainerplan.planFor(ctx, p.weekStart, addDays(p.weekStart, 6));
      if (!list) {
        await fail("TrainerPlan se desconectó antes de que llegara la semana");
        continue;
      }
      if (!list.length) continue;
      if (!user.aiEnabled || !(await ai.availableFor(ctx))) {
        await fail("La IA no está disponible: revisa Configuración › IA y prepárala a mano");
        continue;
      }
      // Solo una pasada se la queda (si otra ya la lanzó, no hay fila que cambiar).
      const [row] = await db
        .update(aiPlans)
        .set({ status: "generating", updatedAt: new Date() })
        .where(and(eq(aiPlans.id, p.id), eq(aiPlans.status, "waiting")))
        .returning();
      if (!row) continue;
      launched++;
      const options = p.options as unknown as PlanOptions;
      runInBackground(
        ctx,
        p.id,
        async () => {
          await generate(ctx, ai, p.id, options, deps);
          await deps.notify?.(ctx, {
            title: "✦ Propuesta de la semana lista",
            body: `Tu entrenador/a ha publicado la semana ${isoWeekLabel(p.weekStart)} en TrainerPlan y Atleta IA ya tiene la propuesta para revisar.`,
            data: { url: "/coach?t=planificar" },
          }).catch(() => {});
        },
        deps,
        null,
      );
    } catch (e) {
      deps.log?.(`Propuesta ${p.id} (esperando a TrainerPlan): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return launched;
}

/** Genera en segundo plano; si falla, la propuesta queda en error (o, al ajustar, como estaba). */
function runInBackground(ctx: Ctx, id: string, job: () => Promise<void>, deps: PlanDeps, restore: "proposed" | null) {
  void job().catch(async (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    deps.log?.(`Propuesta ${id}: ${msg}`);
    await ctx.db
      .update(aiPlans)
      .set({ status: restore ?? "error", error: msg.slice(0, 500), updatedAt: new Date() })
      .where(eq(aiPlans.id, id));
  });
}

type PlanOptions = PlanRequest & { weekStart: string; revisions?: { message: string; reply?: string; at: string }[] };

/** Lo ya planificado de la semana que la propuesta puede quitar o sustituir (sin hacer, desde hoy). */
async function editableWorkouts(ctx: Ctx, weekStart: string, firstDay: string) {
  const list = await listWorkouts(ctx, weekStart, addDays(weekStart, 6));
  const tp = new Set(
    (await ctx.db.select({ workoutId: trainerplanWorkouts.workoutId }).from(trainerplanWorkouts).where(eq(trainerplanWorkouts.userId, ctx.userId)))
      .map((r) => r.workoutId)
      .filter((x): x is string => !!x),
  );
  return list.map((w) => ({ ...w, source: tp.has(w.id) ? ("trainerplan" as const) : ("trainiq" as const), editable: !w.activityId && w.date >= firstDay }));
}

/** Ejercicios del catálogo y propios del atleta (id → nombre). */
async function exerciseMap(ctx: Ctx): Promise<Map<string, string>> {
  const rows = await searchExercises(ctx, { limit: 5000 });
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Cómo se apunta cada ejercicio (kg por mancuerna, repeticiones por lado), según el catálogo. */
async function exerciseDefaultsMap(ctx: Ctx) {
  const rows = await searchExercises(ctx, { limit: 5000 });
  return new Map(rows.map((r) => [r.id, entryDefaults(r)]));
}

const BLOCK_PATH = "operaciones/bloques/bloque_actual.md";
const MAX_DOC = 30_000;
const cut = (s: string | null, n = MAX_DOC) => (s && s.length > n ? `${s.slice(0, n)}\n[…recortado]` : s);

/** Archivos del cerebro con los que planificar y cuyo formato copiar (null sin cerebro). */
async function cerebroDocs(ctx: Ctx, weekStart: string, deps: PlanDeps) {
  if (!deps.cerebro || !(await deps.cerebro.status(ctx).catch(() => null))) return null;
  const files = (await deps.cerebro.files(ctx).catch(() => [])).map((f) => f.path);
  const closingLabel = isoWeekLabel(addDays(weekStart, -7));
  const weekReviewPath = `operaciones/semanas/${closingLabel}.md`;
  const reviews = files.filter((p) => /^operaciones\/semanas\/\d{4}-S\d{2}\.md$/.test(p)).sort();
  const lastReviewPath = reviews.filter((p) => p !== weekReviewPath && p < `operaciones/semanas/${isoWeekLabel(weekStart)}.md`).at(-1) ?? null;
  const routinePath = files.find((p) => /^wiki\/.*(fuerza|strength).*\.md$/i.test(p)) ?? files.find((p) => /movilidad/i.test(p)) ?? null;
  const read = (p: string | null) => (p ? deps.cerebro!.tryRead(ctx, p) : Promise.resolve(null));
  const [currentBlock, lastReview, routine, log, closing] = await Promise.all([
    read(files.includes(BLOCK_PATH) ? BLOCK_PATH : null),
    read(lastReviewPath),
    read(routinePath),
    read(files.includes("log.md") ? "log.md" : null),
    read(files.includes(weekReviewPath) ? weekReviewPath : null),
  ]);
  return {
    blockPath: BLOCK_PATH,
    currentBlock: cut(currentBlock),
    weekReviewPath,
    weekReviewExists: closing != null,
    lastReviewPath,
    lastReview: cut(closing ?? lastReview, 15_000),
    routinePath,
    routine: cut(routine),
    logHead: log ? log.slice(0, 3000) : null,
    archiveDir: "operaciones/bloques/",
  };
}

/** Datos con los que se planifica (lo mismo que se ve en Trainiq). */
async function planContext(ctx: Ctx, req: PlanOptions, deps: PlanDeps) {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const base = await athleteContext(ctx);
  const f = await formReport(ctx);
  const weeks = [];
  for (let i = 3; i >= 1; i--) {
    const w = await weekReport(ctx, addDays(req.weekStart, -7 * i));
    weeks.push({
      from: w.from,
      totals: w.totals,
      bySport: w.bySport,
      compliance: w.compliance,
      days: w.days.map((d) => ({
        date: d.date,
        done: [...d.workouts.filter((x) => x.activity).map((x) => `${x.sport}: ${x.title} (${Math.round(x.activity!.tss ?? 0)} TSS)`), ...d.unplanned.map((a) => `${a.sport}: ${a.title ?? ""} (${Math.round(a.tss ?? 0)} TSS, no planificada)`)],
        missed: d.workouts.filter((x) => x.status === "missed").map((x) => x.title),
        notes: d.notes,
      })),
    });
  }
  const firstDay = req.weekStart > today ? req.weekStart : today;
  const target = await weekReport(ctx, req.weekStart);
  const editable = await editableWorkouts(ctx, req.weekStart, firstDay);
  // Plan de la entrenadora en TrainerPlan para la semana (todas las disciplinas).
  let coachPlan: unknown = null;
  if (deps.trainerplan) {
    try {
      coachPlan = await deps.trainerplan.planFor(ctx, req.weekStart, addDays(req.weekStart, 6));
    } catch (e) {
      deps.log?.(`Planificar: TrainerPlan no responde: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const sports = requestedSports(req, user.athleteType);
  const gym = sports.includes("strength") || sports.includes("mobility");
  // Últimas sesiones de fuerza y movilidad (planificadas y hechas), para seguir su evolución.
  const recentGym = gym
    ? (await listWorkouts(ctx, addDays(req.weekStart, -28), addDays(req.weekStart, -1)))
        .filter((w) => w.sport === "strength" && w.strength?.blocks.length)
        .slice(-8)
        .map((w) => ({
          date: w.date,
          title: w.title,
          done: !!w.activityId || !!w.strengthResult,
          rpe: w.rpe,
          blocks: w.strength!.blocks.map((b) => ({
            type: b.type,
            exercises: b.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, notes: e.notes, sets: e.sets.map((x) => [x.reps ? `${x.reps}${e.perSide ? "/lado" : ""}` : x.durationS ? `${x.durationS}s` : "", x.load?.type === "kg" ? `@${x.load.value}kg${e.perDumbbell ? " por mancuerna" : ""}` : x.load?.type === "rir" ? `RIR${x.load.value}` : ""].join("")).join(" ") })),
          })),
        }))
    : [];
  // De los de MoveKit, solo los que ya usa: el catálogo entero alargaría mucho los datos.
  const used = new Set(recentGym.flatMap((w) => w.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))));
  const exercises = gym ? [...(await exerciseMap(ctx))].filter(([id]) => !isMovekitExercise(id) || used.has(id)).map(([id, name]) => `${id}: ${name}`) : [];
  const analyses = await ctx.db
    .select()
    .from(aiAnalyses)
    .where(eq(aiAnalyses.userId, ctx.userId))
    .orderBy(desc(aiAnalyses.createdAt))
    .limit(12);
  const latest = (kind: string) => analyses.find((a) => a.kind === kind);
  return {
    data: {
      ...base,
      zones: zonesSummary(user),
      form: f.form,
      events: f.events,
      recoveryLast7: f.recovery.slice(0, 7),
      loadBySport28d: f.loadBySport,
      today,
      firstDay,
      previousWeeks: weeks,
      closingWeek: weeks.at(-1) ?? null,
      coachPlan,
      targetWeek: {
        from: target.from,
        to: target.to,
        alreadyPlanned: editable.map((w) => ({
          id: w.id,
          date: w.date,
          sport: w.sport,
          title: w.title,
          source: w.source,
          canChange: w.editable,
          description: w.description ? w.description.slice(0, 400) : null,
          plannedDurationS: w.plannedDurationS,
          plannedTss: w.plannedTss,
          strength: w.strength?.blocks.flatMap((b) => b.exercises.map((e) => e.name ?? e.exerciseId)) ?? null,
        })),
        events: target.days.flatMap((d) => d.events.map((e) => ({ date: d.date, ...e }))),
        notes: target.days.flatMap((d) => d.notes.map((n) => ({ date: d.date, note: n }))),
      },
      exercises,
      recentStrengthAndMobility: recentGym,
      atletaIa: {
        form: latest("form") ? { date: latest("form")!.ref, ...latest("form")!.content } : null,
        week: latest("week") ? { week: latest("week")!.ref, ...latest("week")!.content } : null,
      },
      request: {
        availabilityMinutes: Object.fromEntries(Array.from({ length: 7 }, (_, i) => addDays(req.weekStart, i)).map((d) => [d, req.availability?.find((a) => a.date === d)?.minutes ?? null])),
        note: req.note ?? null,
        sports,
      },
    },
    firstDay,
    editable,
  };
}

/** Respuesta de la IA (o la editada con Claude) → contenido de la propuesta. */
async function buildContent(
  ctx: Ctx,
  req: PlanOptions,
  raw: AiPlan,
  info: { firstDay: string; editable: Awaited<ReturnType<typeof editableWorkouts>>; cerebro: Awaited<ReturnType<typeof cerebroDocs>> | null; previous?: PlanContent | null },
): Promise<PlanContent> {
  const weekEnd = addDays(req.weekStart, 6);
  const existing = new Map(info.editable.filter((w) => w.editable).map((w) => [w.id, { date: w.date, sport: w.sport, title: w.title }]));
  const exercises = await exerciseMap(ctx);
  const exerciseDefaults = await exerciseDefaultsMap(ctx);
  // TSS, tiempo y distancia como los calcula Trainiq a partir de la estructura (lo que se verá al aplicarla).
  const t = thresholdsOf(await getUser(ctx));
  const workouts = planWorkoutsFromAi(raw, info.firstDay, weekEnd, { exercises, exerciseDefaults, existing }).map((w) => {
    if (!w.structure && !w.strength) return w;
    const f = planFields({ sport: w.sport, structure: w.structure, strength: w.strength }, t);
    return { ...w, plannedDurationS: f.plannedDurationS ?? w.plannedDurationS, plannedDistanceM: f.plannedDistanceM ?? w.plannedDistanceM, plannedTss: f.plannedTss != null ? Math.round(f.plannedTss) : w.plannedTss };
  });
  const replaced = new Set(workouts.map((w) => w.replaces?.id).filter((x): x is string => !!x));
  const removals = planRemovalsFromAi(raw, existing, replaced);
  const c = info.cerebro;
  const prevFiles = info.previous?.files ?? null;
  const files: PlanContent["files"] = c
    ? {
        weekReview: !c.weekReviewExists && raw.weekReview?.trim() ? { path: c.weekReviewPath, content: raw.weekReview.trim() } : (prevFiles?.weekReview ?? null),
        block: raw.blockFile?.trim() ? { path: c.blockPath, content: raw.blockFile.trim() } : (prevFiles?.block ?? null),
        archivePath: c.currentBlock ? `${c.archiveDir}${blockArchiveName(isoWeekLabel(addDays(req.weekStart, -7)), raw.archiveSlug)}` : null,
        logEntry: raw.logEntry?.trim() || prevFiles?.logEntry || null,
      }
    : null;
  return {
    title: (raw.title || "Propuesta de semana").slice(0, 200),
    summary: (raw.summary ?? "").trim(),
    reply: (raw.reply ?? "").trim(),
    review: (raw.review ?? "").trim() || info.previous?.review || "",
    files,
    cerebro: files ? { path: c!.blockPath } : null,
    workouts,
    removals,
    raw,
    totals: { tss: Math.round(workouts.reduce((s, w) => s + (w.plannedTss ?? 0), 0)), durationS: workouts.reduce((s, w) => s + (w.plannedDurationS ?? 0), 0) },
    formAt: await projectedForm(ctx, req, workouts, removals, replaced),
  };
}

async function generate(ctx: Ctx, ai: AiService, id: string, req: PlanOptions, deps: PlanDeps, previous?: PlanContent | null) {
  const { data, firstDay, editable } = await planContext(ctx, req, deps);
  const docs = await cerebroDocs(ctx, req.weekStart, deps);
  const cerebro = await ai.cerebroForContext(ctx);
  const weekEnd = addDays(req.weekStart, 6);
  const blocks = [`<datos_trainiq>\n${JSON.stringify(data)}\n</datos_trainiq>`, `<cerebroFiles>\n${JSON.stringify(docs)}\n</cerebroFiles>`];
  const revisions = req.revisions ?? [];
  if (previous?.raw && revisions.length) {
    const talk = revisions.map((r, i) => `Atleta (${i + 1}): ${r.message}${r.reply ? `\nCoach: ${r.reply}` : ""}`).join("\n\n");
    blocks.push(
      `<propuesta_actual>\n${JSON.stringify(previous.raw)}\n</propuesta_actual>`,
      `<conversacion>\n${talk}\n</conversacion>`,
      `Ajusta la propuesta de la semana del ${req.weekStart} al ${weekEnd} con lo que pide el atleta en su último mensaje (y lo ya hablado). Devuelve la propuesta completa (los entrenos que se mantienen, también) y en reply contesta a sus preguntas y di qué has cambiado. Actualiza blockFile y logEntry con la propuesta nueva.`,
    );
  } else {
    blocks.push(`Propón la semana del ${req.weekStart} al ${weekEnd}.`);
  }
  const { json, model } = await ai.json<AiPlan>(ctx, "plan", {
    cerebro,
    system: PLAN_SYSTEM,
    blocks,
    schema: PLAN_AI_SCHEMA as unknown as Record<string, unknown>,
    effort: "high",
    maxTokens: 64000,
  });
  const content = await buildContent(ctx, req, json, { firstDay, editable, cerebro: docs, previous });
  if (revisions.length) revisions[revisions.length - 1]!.reply = content.reply;
  await ctx.db
    .update(aiPlans)
    .set({ status: "proposed", error: null, content: content as unknown as Record<string, unknown>, options: req as unknown as Record<string, unknown>, model, updatedAt: new Date() })
    .where(eq(aiPlans.id, id));
}

/** Ajustar una propuesta pendiente con lo que dice el atleta (otra vuelta de la IA). */
export async function revisePlan(ctx: Ctx, ai: AiService, id: string, message: string, deps: PlanDeps = {}): Promise<AiPlanRow> {
  const p = await getPlan(ctx, id);
  if (p.status !== "proposed") throw new HttpError(409, p.status === "generating" ? "La propuesta se está preparando" : "Solo se puede ajustar una propuesta pendiente");
  if (!(await ai.availableFor(ctx))) throw new HttpError(409, "Añade tu clave de la API de Anthropic en Configuración › IA");
  const content = p.content as unknown as PlanContent;
  if (!content.raw) throw new HttpError(409, "Esta propuesta es de una versión anterior: prepara una nueva");
  const options = p.options as unknown as PlanOptions;
  const req: PlanOptions = { ...options, revisions: [...(options.revisions ?? []), { message, at: new Date().toISOString() }].slice(-10) };
  const [row] = await ctx.db.update(aiPlans).set({ status: "generating", error: null, options: req as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(aiPlans.id, id)).returning();
  runInBackground(ctx, id, () => generate(ctx, ai, id, req, deps, content), deps, "proposed");
  return row!;
}

/** La propuesta en el formato de la IA, para editarla con Claude por el conector (get_ai_plan). */
export async function planForEditing(ctx: Ctx, id?: string) {
  const p = id ? await getPlan(ctx, id) : (await listPlans(ctx, 20)).find((x) => x.status === "proposed");
  if (!p) throw new HttpError(404, "No hay ninguna propuesta pendiente");
  const content = p.content as unknown as PlanContent | null;
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const editable = await editableWorkouts(ctx, p.weekStart, p.weekStart > today ? p.weekStart : today);
  return {
    id: p.id,
    weekStart: p.weekStart,
    status: p.status,
    options: p.options,
    title: content?.title ?? null,
    summary: content?.summary ?? null,
    reply: content?.reply ?? null,
    review: content?.review ?? null,
    proposal: content?.raw ?? null,
    removals: content?.removals ?? [],
    files: content?.files ?? null,
    alreadyPlanned: editable.map((w) => ({ id: w.id, date: w.date, sport: w.sport, title: w.title, source: w.source, canChange: w.editable })),
  };
}

/** Guarda la propuesta editada con Claude (update_ai_plan): no aplica nada. */
export async function updatePlanFromRaw(ctx: Ctx, id: string, edit: Partial<AiPlan> & { workouts: AiPlan["workouts"] }, deps: PlanDeps = {}) {
  const p = await getPlan(ctx, id);
  if (p.status !== "proposed") throw new HttpError(409, "Solo se puede cambiar una propuesta pendiente");
  const prev = p.content as unknown as PlanContent;
  const req = p.options as unknown as PlanOptions;
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const firstDay = req.weekStart > today ? req.weekStart : today;
  const raw: AiPlan = {
    ...(prev.raw ?? { title: prev.title, summary: prev.summary, workouts: [] }),
    ...Object.fromEntries(Object.entries(edit).filter(([, v]) => v !== undefined)),
    workouts: edit.workouts,
  } as AiPlan;
  const editable = await editableWorkouts(ctx, req.weekStart, firstDay);
  const docs = await cerebroDocs(ctx, req.weekStart, deps);
  const content = await buildContent(ctx, req, raw, { firstDay, editable, cerebro: docs, previous: prev });
  const dropped = edit.workouts.length - content.workouts.length;
  await ctx.db.update(aiPlans).set({ content: content as unknown as Record<string, unknown>, updatedAt: new Date() }).where(eq(aiPlans.id, id));
  return { id, workouts: content.workouts.length, removals: content.removals?.length ?? 0, dropped, totals: content.totals, formAt: content.formAt };
}

/** Forma prevista el día del evento de la semana (o el domingo) si se aplica la propuesta. */
async function projectedForm(
  ctx: Ctx,
  req: PlanOptions,
  proposed: PlanContent["workouts"],
  removals: PlanContent["removals"],
  replaced: Set<string>,
): Promise<PlanContent["formAt"]> {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const weekEnd = addDays(req.weekStart, 6);
  const target = await weekReport(ctx, req.weekStart);
  const events = target.days.flatMap((d) => d.events.map((e) => ({ date: d.date, name: e.name, priority: e.priority })));
  const ev = events.find((e) => e.priority === "A" || e.priority === "B") ?? events[0];
  const until = ev?.date ?? weekEnd;
  const start = addDays(today, -180);
  const tss = new Map(await dailyTss(ctx, start, today));
  const gone = new Set([...(removals ?? []).map((r) => r.workoutId), ...replaced]);
  // Lo planificado hasta la semana (menos lo que la propuesta quita o sustituye) más la propuesta.
  for (const w of await listWorkouts(ctx, addDays(today, 1), until)) {
    if (w.date >= req.weekStart && (req.respectExisting === false || gone.has(w.id))) continue;
    tss.set(w.date, (tss.get(w.date) ?? 0) + (w.plannedTss ?? 0));
  }
  for (const w of proposed) if (w.date > today && w.date <= until) tss.set(w.date, (tss.get(w.date) ?? 0) + (w.plannedTss ?? 0));
  const day = computePmc(tss, start, until).at(-1);
  return day ? { date: until, ctl: r1(day.ctl), atl: r1(day.atl), tsb: r1(day.tsb), event: ev?.name ?? null } : null;
}

/**
 * Aplica lo marcado: entrenos nuevos, sustituciones (se modifican en su sitio) y lo que se
 * quita de lo ya planificado. Con el cerebro: cierre de la semana pasada, bloque actual
 * (archivando el anterior) y una entrada en el log.
 */
export async function applyPlan(ctx: Ctx, id: string, input: { indexes: number[]; removals?: number[]; saveToCerebro?: boolean }, deps: PlanDeps = {}) {
  const p = await getPlan(ctx, id);
  if (p.status !== "proposed") throw new HttpError(409, p.status === "applied" ? "Esta propuesta ya se aplicó" : "La propuesta no está lista");
  const content = p.content as unknown as PlanContent;
  const chosenIdx = [...new Set(input.indexes)].filter((i) => i < content.workouts.length);
  const chosen = chosenIdx.map((i) => content.workouts[i]!);
  const allRemovals = content.removals ?? [];
  const removalIdx = input.removals ? [...new Set(input.removals)].filter((i) => i < allRemovals.length) : allRemovals.map((_, i) => i);
  if (!chosen.length && !removalIdx.length) throw new HttpError(400, "Marca al menos un entreno o un cambio");
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const respect = (p.options as { respectExisting?: boolean }).respectExisting !== false;
  let removed = 0;
  let replacedCount = 0;
  if (!respect) {
    for (const w of await listWorkouts(ctx, p.weekStart, addDays(p.weekStart, 6))) {
      if (w.activityId || w.date < today) continue;
      await deleteWorkout(ctx, w.id);
      removed++;
    }
  }
  const stillThere = async (wid: string) => {
    const [w] = await listWorkouts(ctx, p.weekStart, addDays(p.weekStart, 6)).then((l) => l.filter((x) => x.id === wid));
    return w && !w.activityId ? w : null;
  };
  const created: string[] = [];
  for (const w of chosen) {
    const fields = {
      date: w.date,
      sport: w.sport,
      title: w.title,
      description: w.description || undefined,
      structure: w.structure,
      strength: w.strength ?? null,
      plannedDurationS: w.structure || w.strength ? undefined : w.plannedDurationS,
      plannedDistanceM: w.structure || w.strength ? undefined : w.plannedDistanceM,
      plannedTss: w.structure || w.strength ? undefined : w.plannedTss,
    };
    if (respect && w.replaces && (await stillThere(w.replaces.id))) {
      // Se modifica en su sitio (si venía de TrainerPlan, la sincronización no lo pisa salvo que la entrenadora lo cambie).
      await updateWorkout(ctx, w.replaces.id, {
        ...fields,
        description: w.description ?? "",
        plannedDurationS: fields.plannedDurationS ?? null,
        plannedDistanceM: fields.plannedDistanceM ?? null,
        plannedTss: fields.plannedTss ?? null,
      });
      created.push(w.replaces.id);
      replacedCount++;
      continue;
    }
    const row = await createWorkout(ctx, fields);
    created.push(row.id);
  }
  if (respect) {
    for (const i of removalIdx) {
      const r = allRemovals[i]!;
      if (!(await stillThere(r.workoutId))) continue;
      await deleteWorkout(ctx, r.workoutId); // si venía de TrainerPlan, no se vuelve a importar
      removed++;
    }
  }

  // El cerebro: un fallo aquí no deshace lo aplicado (queda anotado en la propuesta).
  let cerebro = content.cerebro ?? null;
  if (input.saveToCerebro && deps.cerebro && cerebro) {
    const label = isoWeekLabel(p.weekStart);
    const meta = {
      author: "atleta-ia",
      title: `Semana ${label}: ${content.title}`,
      body: `Propuesta de Atleta IA (Trainiq), aplicada al calendario.\n\n${content.summary}\n\n${content.review ? `**Cierre de la semana anterior**\n\n${content.review}\n` : ""}`,
      branch: `trainiq/semana-${label.toLowerCase()}-${Date.now().toString(36)}`,
    };
    try {
      const files = content.files
        ? await cerebroFilesToWrite(ctx, deps.cerebro, content, { today, skipped: content.workouts.filter((_, i) => !chosenIdx.includes(i)), keptRemovals: allRemovals.filter((_, i) => !removalIdx.includes(i)) })
        : content.weekFile
          ? [{ path: cerebro.path, content: content.weekFile.endsWith("\n") ? content.weekFile : `${content.weekFile}\n` }]
          : [];
      const r = await deps.cerebro.saveFiles(ctx, files, meta);
      cerebro = { ...cerebro, kind: r.kind, saved: true, prUrl: r.prUrl, error: null, written: r.written };
    } catch (e) {
      cerebro = { ...cerebro, prUrl: null, error: e instanceof Error ? e.message : String(e) };
    }
  }
  await ctx.db
    .update(aiPlans)
    .set({ status: "applied", appliedWorkoutIds: created, content: { ...content, cerebro } as unknown as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(aiPlans.id, id));
  return { created: created.length - replacedCount, replaced: replacedCount, removed, workoutIds: created, cerebro };
}

/** Archivos que se escriben al aplicar: cierre (si no existe), archivo del bloque anterior, bloque nuevo y log. */
async function cerebroFilesToWrite(
  ctx: Ctx,
  cerebro: CerebroService,
  content: PlanContent,
  info: { today: string; skipped: PlanContent["workouts"]; keptRemovals: NonNullable<PlanContent["removals"]> },
) {
  const f = content.files!;
  const out: { path: string; content: string }[] = [];
  const nl = (s: string) => (s.endsWith("\n") ? s : `${s}\n`);
  if (f.weekReview && (await cerebro.tryRead(ctx, f.weekReview.path)) == null) out.push({ path: f.weekReview.path, content: nl(f.weekReview.content) });
  if (f.block) {
    const current = await cerebro.tryRead(ctx, f.block.path);
    if (current && f.archivePath && (await cerebro.tryRead(ctx, f.archivePath)) == null) out.push({ path: f.archivePath, content: current });
    let block = f.block.content.split(PLAN_STATUS_MARK).join(`aplicada por el usuario el ${info.today}`);
    const notes = [
      ...info.skipped.map((w) => `- No se pasó al calendario: ${w.title} (${w.date}).`),
      ...info.keptRemovals.map((r) => `- Se mantiene (la propuesta lo quitaba): ${r.title} (${r.date}).`),
    ];
    if (notes.length) block = `${block.replace(/\s*$/, "")}\n\n## Al aplicar (${info.today})\n\n${notes.join("\n")}\n`;
    out.push({ path: f.block.path, content: nl(block) });
  }
  if (f.logEntry) {
    const log = await cerebro.tryRead(ctx, "log.md");
    out.push({ path: "log.md", content: insertLogEntry(log, f.logEntry) });
  }
  return out;
}

export async function discardPlan(ctx: Ctx, id: string) {
  const p = await getPlan(ctx, id);
  if (p.status === "applied") throw new HttpError(409, "Esta propuesta ya se aplicó");
  await ctx.db.update(aiPlans).set({ status: "discarded", updatedAt: new Date() }).where(eq(aiPlans.id, id));
  return getPlan(ctx, id);
}
