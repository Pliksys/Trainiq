import { and, desc, eq } from "drizzle-orm";
import {
  PLAN_AI_SCHEMA,
  addDays,
  defaultPlanSports,
  isoWeekLabel,
  computePmc,
  planWorkoutsFromAi,
  startOfWeek,
  today as todayIn,
  type AiPlan,
  type PlanContent,
  type PlanRequest,
} from "@trainiq/core";
import { aiAnalyses, aiPlans } from "../db/schema.js";
import { HttpError, notFound } from "../errors.js";
import { dailyTss } from "./activities.js";
import { athleteContext, type AiService } from "./ai.js";
import type { CerebroService } from "./cerebro.js";
import type { Ctx } from "./context.js";
import type { TrainerPlanService } from "./trainerplan.js";
import { formReport, weekReport } from "./insights.js";
import { getUser, thresholdsOf, zonesSummary } from "./profile.js";
import { createWorkout, deleteWorkout, listWorkouts, planFields } from "./workouts.js";

/**
 * Coach › Planificar: Atleta IA propone la semana (entrenos estructurados día a día) y el
 * atleta la revisa y aplica los que quiera. La propuesta se genera en segundo plano (tarda
 * en torno a un minuto) y la web y la app la consultan hasta que está lista.
 */

export type AiPlanRow = typeof aiPlans.$inferSelect;

const PLAN_SYSTEM = `Eres «Atleta IA», el entrenador de Trainiq (planificación estilo TrainingPeaks) de un atleta de resistencia (triatlón, carrera, ciclismo, natación). Propones su semana de entrenamiento.

Recibes sus datos reales de Trainiq en JSON (umbrales y zonas, forma CTL/ATL/TSB, eventos, recuperación, las últimas semanas, lo ya planificado en la semana y los análisis de Atleta IA) y, si lo tiene, extractos de su «cerebro» (bloque actual, decisiones vigentes, objetivos, salud y molestias). Respeta el cerebro: si fija reglas (días de descanso, cargas máximas, sesiones fijas como la natación con el equipo), cúmplelas.

Reglas de planificación:
- Usa solo los datos que recibes; no inventes umbrales, marcas ni molestias. Ante dolor o señales raras, prudencia y sin consejo médico.
- Carga total: carrera, bici, natación, fuerza y movilidad suman. Progresión razonable (fitness +3 a +6 CTL/semana como mucho) salvo que el cerebro diga otra cosa.
- Deportes: planifica solo los de «sports» (más fuerza y movilidad si «includeStrength»). Cada atleta es distinto: a quien solo corre no le pongas bici ni natación.
- Disponibilidad: minutos por día (0 = descanso obligatorio; null = sin límite, pero sé realista). Como mucho dos sesiones por día.
- Entrenadora o entrenador (coachPlan, de TrainerPlan): si hay plan publicado para la semana, es la referencia; lo que ya está importado al calendario aparece también en alreadyPlanned. No lo repitas ni lo contradigas: completa alrededor (lo que no se importa, como su fuerza, tenlo en cuenta como carga). Si coachPlan es [] es que aún no lo ha publicado.
- Cierre: antes de planificar, mira cómo va o cómo fue la semana anterior a la planificada (closingWeek: hecho frente a planificado, sensaciones, notas) y tenlo en cuenta.
- Solo días desde «firstDay» (no se planifica el pasado).
- Competiciones de la semana: no crees un entreno para la carrera (ya está como evento); planifica la descarga y una activación corta el día anterior. Para un evento A o B, llega con forma (TSB) entre +5 y +25 (B: 0 a +20).
- Si «respectExisting» es true, lo ya planificado se queda: no lo repitas ni lo contradigas, solo añade lo que falte. Si es false, propón la semana entera (lo pendiente se sustituirá).
- Si «includeStrength» es false, nada de fuerza ni movilidad.
- Fechas YYYY-MM-DD, solo de la semana pedida.

Formato de cada entreno (campo items, pasos en orden):
- Cada item es un paso (repeat = 1, steps vacío) o un bloque que repite sus steps (repeat > 1).
- kind: warmup, active, recovery, rest, cooldown u other. Duración con durationSec o distanceM (el otro a null).
- Objetivo con targetMetric + targetUnit + low/high, relativo al umbral del atleta: bici pct_ftp (0.65 = 65 % FTP); carrera pct_threshold_pace (fracción de la velocidad umbral: 0.85 suave, 1.0 umbral, 1.05 más rápido); natación pct_css (igual que el ritmo); pulso pct_lthr; o rpe (1-10). Sin objetivo, los tres a null.
- primaryMetric: power (bici con potencia), pace (carrera y natación), heart_rate o rpe.
- Fuerza y movilidad: items vacío y los ejercicios con series y repeticiones en description.
- durationMin, distanceKm (o null) y tss estimados del entreno.
- description: el propósito y cómo hacerlo, breve, en español de España.

title: el nombre de la semana (p. ej. «Semana de descarga para Aspe»). summary: por qué esta semana, entre 50 y 120 palabras, Markdown sencillo, tuteando.
review: el cierre de closingWeek en 60 a 150 palabras (hecho frente a lo planificado, lo que se saltó o se hizo de más, carga y sensaciones, qué se arrastra a la semana siguiente).
weekFile: si hay cerebro, el Markdown completo del archivo de la semana planificada para su repo (ruta en cerebroWeekFile), con el MISMO formato, títulos e idioma que la última revisión semanal del cerebro (si no la hay, uno sencillo: cierre de la semana anterior, objetivo de la semana, plan día a día con los entrenos propuestos y lo de la entrenadora, notas). Sin cerebro, cadena vacía.`;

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
export async function nextWeekStart(ctx: Ctx): Promise<string> {
  return addDays(startOfWeek(todayIn((await getUser(ctx)).timeZone)), 7);
}

/** Crea la propuesta y la genera en segundo plano. */
export interface PlanDeps {
  trainerplan?: TrainerPlanService;
  cerebro?: CerebroService;
  log?: (m: string) => void;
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
    cerebro: cerebro ? { connected: true, kind: (await deps.cerebro!.status(ctx))!.kind, path: cerebroWeekPath(ws) } : null,
  };
}

const cerebroWeekPath = (weekStart: string) => `operaciones/semanas/${isoWeekLabel(weekStart)}.md`;

export async function startPlan(ctx: Ctx, ai: AiService, req: PlanRequest, deps: PlanDeps = {}): Promise<AiPlanRow> {
  const log = deps.log;
  if (!(await ai.availableFor(ctx))) throw new HttpError(409, "Añade tu clave de la API de Anthropic en Configuración › IA");
  const user = await getUser(ctx);
  if (!user.aiEnabled) throw new HttpError(409, "La IA está desactivada en Configuración › IA");
  const today = todayIn(user.timeZone);
  const weekStart = startOfWeek(req.weekStart ?? addDays(startOfWeek(today), 7));
  if (addDays(weekStart, 6) < today) throw new HttpError(400, "Esa semana ya ha pasado");
  const running = (await listPlans(ctx, 3)).find((p) => p.status === "generating" && Date.now() - p.createdAt.getTime() < 10 * 60_000);
  if (running) throw new HttpError(409, "Ya hay una propuesta preparándose");
  const [row] = await ctx.db.insert(aiPlans).values({ userId: ctx.userId, weekStart, options: { ...req, weekStart } }).returning();
  void generate(ctx, ai, row!.id, { ...req, weekStart }, deps).catch(async (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    log?.(`Propuesta ${row!.id}: ${msg}`);
    await ctx.db.update(aiPlans).set({ status: "error", error: msg.slice(0, 500), updatedAt: new Date() }).where(eq(aiPlans.id, row!.id));
  });
  return row!;
}

/** Datos con los que se planifica (lo mismo que se ve en Trainiq). */
async function planContext(ctx: Ctx, req: PlanRequest & { weekStart: string }, deps: PlanDeps) {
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
      })),
    });
  }
  const target = await weekReport(ctx, req.weekStart);
  // Plan de la entrenadora en TrainerPlan para la semana (todas las disciplinas).
  let coachPlan: unknown = null;
  if (deps.trainerplan) {
    try {
      coachPlan = await deps.trainerplan.planFor(ctx, req.weekStart, addDays(req.weekStart, 6));
    } catch (e) {
      deps.log?.(`Planificar: TrainerPlan no responde: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const cerebro = deps.cerebro ? !!(await deps.cerebro.status(ctx).catch(() => null)) : false;
  const analyses = await ctx.db
    .select()
    .from(aiAnalyses)
    .where(eq(aiAnalyses.userId, ctx.userId))
    .orderBy(desc(aiAnalyses.createdAt))
    .limit(12);
  const latest = (kind: string) => analyses.find((a) => a.kind === kind);
  return {
    ...base,
    zones: zonesSummary(user),
    form: f.form,
    events: f.events,
    recoveryLast7: f.recovery.slice(0, 7),
    loadBySport28d: f.loadBySport,
    today,
    firstDay: req.weekStart > today ? req.weekStart : today,
    previousWeeks: weeks,
    closingWeek: weeks.at(-1) ?? null,
    coachPlan,
    cerebroWeekFile: cerebro ? cerebroWeekPath(req.weekStart) : null,
    targetWeek: {
      from: target.from,
      to: target.to,
      alreadyPlanned: target.days.flatMap((d) =>
        d.workouts.map((x) => ({ date: d.date, sport: x.sport, title: x.title, plannedDurationS: x.plannedDurationS, plannedTss: x.plannedTss, status: x.status })),
      ),
      events: target.days.flatMap((d) => d.events.map((e) => ({ date: d.date, ...e }))),
      notes: target.days.flatMap((d) => d.notes.map((n) => ({ date: d.date, note: n }))),
    },
    atletaIa: {
      form: latest("form") ? { date: latest("form")!.ref, ...latest("form")!.content } : null,
      week: latest("week") ? { week: latest("week")!.ref, ...latest("week")!.content } : null,
    },
    request: {
      availabilityMinutes: Object.fromEntries(Array.from({ length: 7 }, (_, i) => addDays(req.weekStart, i)).map((d) => [d, req.availability?.find((a) => a.date === d)?.minutes ?? null])),
      note: req.note ?? null,
      respectExisting: req.respectExisting,
      includeStrength: req.includeStrength,
      sports: req.sports?.length ? req.sports : defaultPlanSports(user.athleteType),
    },
  };
}

async function generate(ctx: Ctx, ai: AiService, id: string, req: PlanRequest & { weekStart: string }, deps: PlanDeps) {
  const data = await planContext(ctx, req, deps);
  const cerebro = await ai.cerebroForContext(ctx);
  const weekEnd = addDays(req.weekStart, 6);
  const { json, model } = await ai.json<AiPlan>(ctx, "plan", {
    cerebro,
    system: PLAN_SYSTEM,
    blocks: [`<datos_trainiq>\n${JSON.stringify(data)}\n</datos_trainiq>`, `Propón la semana del ${req.weekStart} al ${weekEnd}.`],
    schema: PLAN_AI_SCHEMA as unknown as Record<string, unknown>,
    effort: "high",
    maxTokens: 32000,
  });
  // TSS, tiempo y distancia como los calcula Trainiq a partir de la estructura (lo que se verá al aplicarla).
  const t = thresholdsOf(await getUser(ctx));
  const workouts = planWorkoutsFromAi(json, data.firstDay, weekEnd).map((w) => {
    if (!w.structure) return w;
    const f = planFields({ sport: w.sport, structure: w.structure }, t);
    return { ...w, plannedDurationS: f.plannedDurationS ?? w.plannedDurationS, plannedDistanceM: f.plannedDistanceM ?? w.plannedDistanceM, plannedTss: f.plannedTss != null ? Math.round(f.plannedTss) : w.plannedTss };
  });
  const content: PlanContent = {
    title: (json.title || "Propuesta de semana").slice(0, 200),
    summary: (json.summary ?? "").trim(),
    review: (json.review ?? "").trim(),
    weekFile: data.cerebroWeekFile ? (json.weekFile ?? "").trim() : "",
    cerebro: data.cerebroWeekFile ? { path: data.cerebroWeekFile } : null,
    workouts,
    totals: { tss: Math.round(workouts.reduce((s, w) => s + (w.plannedTss ?? 0), 0)), durationS: workouts.reduce((s, w) => s + (w.plannedDurationS ?? 0), 0) },
    formAt: await projectedForm(ctx, req, workouts, data.targetWeek.events),
  };
  await ctx.db.update(aiPlans).set({ status: "proposed", content: content as unknown as Record<string, unknown>, model, updatedAt: new Date() }).where(eq(aiPlans.id, id));
}

/** Forma prevista el día del evento de la semana (o el domingo) si se aplica la propuesta. */
async function projectedForm(
  ctx: Ctx,
  req: PlanRequest & { weekStart: string },
  proposed: PlanContent["workouts"],
  events: { date: string; name: string; priority: string | null }[],
): Promise<PlanContent["formAt"]> {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const weekEnd = addDays(req.weekStart, 6);
  const ev = events.find((e) => e.priority === "A" || e.priority === "B") ?? events[0];
  const until = ev?.date ?? weekEnd;
  const start = addDays(today, -180);
  const tss = new Map(await dailyTss(ctx, start, today));
  // Lo planificado hasta la semana (y, si se respeta, lo pendiente de la semana) más la propuesta.
  for (const w of await listWorkouts(ctx, addDays(today, 1), until)) {
    if (w.date >= req.weekStart && !req.respectExisting) continue;
    tss.set(w.date, (tss.get(w.date) ?? 0) + (w.plannedTss ?? 0));
  }
  for (const w of proposed) if (w.date > today && w.date <= until) tss.set(w.date, (tss.get(w.date) ?? 0) + (w.plannedTss ?? 0));
  const day = computePmc(tss, start, until).at(-1);
  return day ? { date: until, ctl: r1(day.ctl), atl: r1(day.atl), tsb: r1(day.tsb), event: ev?.name ?? null } : null;
}

/** Aplica los entrenos marcados. Si la propuesta no respetaba lo planificado, quita lo pendiente de la semana. */
export async function applyPlan(ctx: Ctx, id: string, input: { indexes: number[]; saveToCerebro?: boolean }, deps: PlanDeps = {}) {
  const indexes = input.indexes;
  const p = await getPlan(ctx, id);
  if (p.status !== "proposed") throw new HttpError(409, p.status === "applied" ? "Esta propuesta ya se aplicó" : "La propuesta no está lista");
  const content = p.content as unknown as PlanContent;
  const chosen = [...new Set(indexes)].filter((i) => i < content.workouts.length).map((i) => content.workouts[i]!);
  if (!chosen.length) throw new HttpError(400, "Marca al menos un entreno");
  const respect = (p.options as { respectExisting?: boolean }).respectExisting !== false;
  let removed = 0;
  if (!respect) {
    const user = await getUser(ctx);
    const today = todayIn(user.timeZone);
    for (const w of await listWorkouts(ctx, p.weekStart, addDays(p.weekStart, 6))) {
      if (w.activityId || w.date < today) continue;
      await deleteWorkout(ctx, w.id);
      removed++;
    }
  }
  const created: string[] = [];
  for (const w of chosen) {
    const row = await createWorkout(ctx, {
      date: w.date,
      sport: w.sport,
      title: w.title,
      description: w.description || undefined,
      structure: w.structure,
      plannedDurationS: w.structure ? undefined : w.plannedDurationS,
      plannedDistanceM: w.structure ? undefined : w.plannedDistanceM,
      plannedTss: w.structure ? undefined : w.plannedTss,
    });
    created.push(row.id);
  }
  // La semana al cerebro, con un PR (si se pide y el token puede escribir). Un fallo aquí no
  // deshace lo aplicado: queda anotado en la propuesta.
  let cerebro = content.cerebro ?? null;
  if (input.saveToCerebro && deps.cerebro && content.weekFile && cerebro) {
    const label = isoWeekLabel(p.weekStart);
    try {
      const { kind, prUrl } = await deps.cerebro.saveWeekFile(ctx, {
        path: cerebro.path,
        content: content.weekFile.endsWith("\n") ? content.weekFile : `${content.weekFile}\n`,
        title: `Semana ${label}: ${content.title}`,
        body: `Propuesta de Atleta IA (Trainiq), aplicada al calendario.\n\n${content.summary}\n\n${content.review ? `**Cierre de la semana anterior**\n\n${content.review}\n` : ""}`,
        branch: `trainiq/semana-${label.toLowerCase()}-${Date.now().toString(36)}`,
      });
      cerebro = { ...cerebro, kind, saved: true, prUrl, error: null };
    } catch (e) {
      cerebro = { ...cerebro, prUrl: null, error: e instanceof Error ? e.message : String(e) };
    }
  }
  await ctx.db
    .update(aiPlans)
    .set({ status: "applied", appliedWorkoutIds: created, content: { ...content, cerebro } as unknown as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(aiPlans.id, id));
  return { created: created.length, removed, workoutIds: created, cerebro };
}

export async function discardPlan(ctx: Ctx, id: string) {
  const p = await getPlan(ctx, id);
  if (p.status === "applied") throw new HttpError(409, "Esta propuesta ya se aplicó");
  await ctx.db.update(aiPlans).set({ status: "discarded", updatedAt: new Date() }).where(eq(aiPlans.id, id));
  return getPlan(ctx, id);
}
