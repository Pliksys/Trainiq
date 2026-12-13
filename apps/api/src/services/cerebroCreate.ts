import { CEREBRO_AI_SCHEMA, CEREBRO_QUESTIONS, CEREBRO_STRUCTURE, addDays, cerebroTemplate, startOfWeek, today as todayIn, type CerebroCreateInput } from "@trainiq/core";
import { HttpError } from "../errors.js";
import { athleteContext, type AiService } from "./ai.js";
import { cleanCerebroPath, type CerebroService } from "./cerebro.js";
import type { Ctx } from "./context.js";
import { formReport, weekReport } from "./insights.js";
import { getUser, zonesSummary } from "./profile.js";

/**
 * Asistente «Crear mi cerebro» (cerebro en Trainiq): con las respuestas del atleta y sus
 * datos de Trainiq, Atleta IA escribe los archivos iniciales; sin IA, una plantilla con las
 * respuestas. Con IA tarda en torno a un minuto: se hace en segundo plano.
 */

const jobs = new Map<string, { running: boolean; error: string | null; startedAt: number }>();

export function creationState(userId: string) {
  const j = jobs.get(userId);
  if (!j) return null;
  // Lo terminado se olvida a los 10 minutos.
  if (!j.running && Date.now() - j.startedAt > 10 * 60_000) {
    jobs.delete(userId);
    return null;
  }
  return { running: j.running, error: j.error };
}

const SYSTEM = `Eres «Atleta IA», de Trainiq. Vas a crear el «cerebro» de un atleta: un conjunto de archivos Markdown con su conocimiento de entrenamiento, que la IA (Atleta IA y Claude) leerá antes de analizar y planificar, y que el atleta podrá editar.

Escribe en español de España, claro y conciso, tuteando al atleta en las notas. Usa solo lo que te dice el atleta y sus datos de Trainiq (umbrales, eventos, últimas semanas, carga por deporte); no inventes nada: lo que falte, «_Pendiente de completar._». Separa hechos (con fecha) de lo que propones.

Crea exactamente estos archivos (path y para qué sirve):
${CEREBRO_STRUCTURE.map((f) => `- ${f.path}: ${f.purpose}`).join("\n")}

En CLAUDE.md, incluye las reglas para la IA: leer antes de opinar, Trainiq es el calendario maestro, no inventar, sin consejo médico, nada sin confirmación del atleta, y que cada semana el planificador guarda el cierre y el plan en operaciones/semanas/AAAA-Sww.md. En el bloque actual, si con los datos se puede, propone un bloque razonable hasta el próximo objetivo (marcándolo como propuesta). Cada archivo empieza con un título «# …».`;

export async function startCreate(ctx: Ctx, ai: AiService, cerebro: CerebroService, input: CerebroCreateInput, log?: (m: string) => void) {
  if (await cerebro.status(ctx)) throw new HttpError(409, "Ya tienes un cerebro");
  if (jobs.get(ctx.userId)?.running) throw new HttpError(409, "Tu cerebro ya se está creando");
  const user = await getUser(ctx);
  const answers = Object.fromEntries(CEREBRO_QUESTIONS.map((q) => [q.key, input.answers[q.key]?.trim() ?? ""]));
  if (!input.useAi) {
    await cerebro.createLocal(ctx, cerebroTemplate(answers, user), "atleta");
    return { running: false, error: null };
  }
  if (!(await ai.availableFor(ctx))) throw new HttpError(409, "Para crearlo con IA necesitas la IA activa (Configuración › IA); o créalo con la plantilla");
  jobs.set(ctx.userId, { running: true, error: null, startedAt: Date.now() });
  void (async () => {
    try {
      const today = todayIn(user.timeZone);
      const f = await formReport(ctx);
      const weeks = [];
      for (let i = 8; i >= 1; i--) {
        const w = await weekReport(ctx, addDays(startOfWeek(today), -7 * i));
        weeks.push({ from: w.from, totals: w.totals, bySport: w.bySport.map((s) => ({ sport: s.sport, durationS: s.completedDurationS, tss: s.completedTss })) });
      }
      const data = { ...(await athleteContext(ctx)), zones: zonesSummary(user), form: f.form, events: f.events, loadBySport28d: f.loadBySport, last8Weeks: weeks, answers };
      const { json } = await ai.json<{ files: { path: string; content: string }[] }>(ctx, "cerebro", {
        cerebro: null,
        system: SYSTEM,
        blocks: [`<datos_trainiq>\n${JSON.stringify(data)}\n</datos_trainiq>`, "Crea el cerebro."],
        schema: CEREBRO_AI_SCHEMA as unknown as Record<string, unknown>,
        effort: "high",
        maxTokens: 32000,
      });
      const files: { path: string; content: string }[] = [];
      for (const file of json.files ?? []) {
        try {
          if (file.content?.trim()) files.push({ path: cleanCerebroPath(file.path), content: file.content.trim() + "\n" });
        } catch {
          /* ruta rara: se descarta */
        }
      }
      // Lo que la IA no haya escrito, de la plantilla.
      for (const t of cerebroTemplate(answers, user)) if (!files.some((x) => x.path === t.path)) files.push(t);
      await cerebro.createLocal(ctx, files.slice(0, 30), "atleta-ia");
      jobs.set(ctx.userId, { running: false, error: null, startedAt: Date.now() });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log?.(`Crear cerebro ${ctx.userId}: ${msg}`);
      jobs.set(ctx.userId, { running: false, error: msg, startedAt: Date.now() });
    }
  })();
  return { running: true, error: null };
}
