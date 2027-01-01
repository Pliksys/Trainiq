import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { and, asc, eq, gte, or, sql } from "drizzle-orm";
import { AI_KNOWN_MODELS, AI_LINE_HINTS, AI_LINES, AI_PRICES, DEFAULT_AI_LINE, addDays, aiCost, aiLineOf, aiModelLabel, type AiLine, estimateMonthlyCost, formStatus, isVirtualRide, startOfWeek, today as todayIn } from "@trainiq/core";
import type { Cipher } from "../crypto.js";
import { aiAnalyses, aiUsage, users, workouts } from "../db/schema.js";
import { HttpError } from "../errors.js";
import { getActivityDetail, listActivities } from "./activities.js";
import { ModelCatalog, type ListModelsFn } from "./aiModels.js";
import type { CerebroService } from "./cerebro.js";
import type { Ctx } from "./context.js";
import { calendar, fitness } from "./dashboard.js";
import { formReport, recovery, weekReport } from "./insights.js";
import { getUser } from "./profile.js";

/**
 * «Atleta IA»: análisis escritos por Claude con la API de Anthropic (clave del servidor).
 *
 * - Forma (por día), semana (por lunes), actividad (por id) y consejo del día (correo).
 * - El contexto son los mismos datos que se ven en Trainiq (insights.ts) y el cerebro del
 *   atleta (solo lectura); el modelo no tiene herramientas ni escribe nada.
 * - Cada análisis se guarda con un hash de sus datos: solo se rehace si cambian o si el
 *   atleta lo pide, y hay un límite diario de llamadas por usuario.
 */

export type AiKind = "form" | "week" | "activity" | "daily";
export const AI_KINDS: AiKind[] = ["form", "week", "activity", "daily"];

export interface AiContent {
  /** Una frase (en la actividad, la del aviso del móvil). */
  summary: string;
  /** Análisis en Markdown sencillo. */
  body: string;
  /** Actividad: una frase para la entrenadora (vacío si no aplica). */
  coachNote: string;
}

export interface AiAnalysis extends AiContent {
  kind: AiKind;
  ref: string;
  model: string;
  createdAt: string;
}

type CreateFn = (params: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.Messages.BetaMessage>;

/** Imagen que acompaña a la petición (en base64). */
export interface AiImage {
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  data: string;
}

/** Con qué se llama a la API: una clave y los modelos que ofrece. */
interface AiClient {
  create: CreateFn;
  catalog: ModelCatalog;
}

export interface AiOptions {
  apiKey?: string;
  /** Familia por defecto («opus») o un modelo suyo: se usa siempre el último de la familia. */
  model?: string;
  /** Llamadas por usuario y día (por defecto 30). */
  dailyLimit?: number;
  cerebro?: CerebroService;
  /** Para los tests: sustituye la llamada a la API. */
  create?: CreateFn;
  /** Para los tests: sustituye la consulta de modelos a la API. */
  listModels?: ListModelsFn;
  /** Para los tests: fetch del cliente de Anthropic (la llamada real, en streaming). */
  fetch?: typeof fetch;
  /** Cifra las claves propias de los atletas. */
  cipher?: Cipher;
  /** Lo mismo que `model`, para planificar. */
  planModel?: string;
  /** Correos que pueden usar la clave del servidor; vacío = solo el dueño (primer usuario). */
  serverKeyUsers?: string[];
  log?: (msg: string) => void;
}


const SYSTEM = `Eres «Atleta IA», el analista de entrenamiento de Trainiq (planificación estilo TrainingPeaks) para un atleta de resistencia (triatlón, carrera, ciclismo, natación).

Recibes sus datos reales de Trainiq en JSON y, si lo tiene, extractos de su «cerebro» (su wiki de entrenamiento: bloque actual, decisiones vigentes, objetivos, salud). Escribes análisis breves, concretos y útiles para el atleta, en español de España, tuteándole.

Reglas:
- Usa solo los datos que recibes. No inventes umbrales, marcas, molestias ni fechas. Si falta algo importante, dilo en una frase.
- Separa lo que dicen los datos de lo que interpretas; nada de relleno ni frases genéricas.
- Ten en cuenta la carga total (carrera, bici, natación, fuerza, movilidad) y las decisiones y el bloque del cerebro: si el cerebro marca una regla, respétala.
- Métricas: CTL = fitness (42 días), ATL = fatiga (7 días), TSB = forma (CTL − ATL); TSS 100 = una hora a umbral; IF = intensidad relativa al umbral. Para competir, TSB entre +5 y +25.
- No diagnostiques lesiones ni des consejo médico: ante dolor o señales raras, sugiere consultarlo.
- Las recomendaciones son propuestas: Trainiq es el calendario maestro y el atleta decide.
- Cifras redondeadas como las muestra Trainiq (TSS sin decimales, CTL/ATL/TSB enteros, coma decimal).
- Formato del campo body: Markdown sencillo (párrafos cortos y, si hace falta, una lista de 2 a 4 puntos). Sin títulos ni tablas.`;

const TASKS: Record<AiKind, string> = {
  form: `Analiza su estado de forma para la pantalla «Forma»: cómo está hoy y por qué (qué cargas lo explican), la evolución de las últimas semanas, cómo llegará a los próximos eventos (usa events[].projected y outlook), la recuperación (sueño, VFC, FC en reposo de recovery, si hay) y de 2 a 4 recomendaciones concretas para los próximos 7 días.
summary: una o dos frases cortas, de 140 caracteres como máximo en total, con el diagnóstico y qué hacer hoy o mañana (va en grande en Inicio). body: entre 120 y 220 palabras, sin repetir el summary. coachNote: vacío.`,
  week: `Analiza la semana para la pantalla «Esta semana»: cómo va frente a lo planificado (tiempo, TSS y sesiones por deporte), qué se ha desviado (sesiones saltadas, de más o no planificadas, en unplanned) y, si la semana no ha terminado, cómo afrontar lo que queda. Ten en cuenta la forma actual y el próximo evento.
summary: una frase de 140 caracteres como máximo. body: entre 90 y 180 palabras, sin repetir el summary. coachNote: vacío.`,
  activity: `Analiza la actividad terminada («Atleta IA»): qué era (si estaba planificada, compárala con lo previsto, por vueltas si hay estructura; si no, dilo), cómo fue la ejecución (intensidad, potencia o ritmo, pulso, variabilidad, desacople), si mejora o empeora frente a sesiones parecidas recientes y qué conviene hacer después según la forma y el próximo evento.
summary: una frase de 110 caracteres como máximo (va en el aviso del móvil). body: entre 90 y 180 palabras. coachNote: una frase objetiva para su entrenadora.`,
  daily: `Escribe el consejo del día para el correo de la mañana: cómo afrontar lo que toca hoy (o el descanso) según su forma, la recuperación de esta noche y lo que viene. Muy concreto.
summary: lo mismo que body. body: 2 o 3 frases, sin listas. coachNote: vacío.`,
};

const SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    body: { type: "string" },
    coachNote: { type: "string" },
  },
  required: ["summary", "body", "coachNote"],
  additionalProperties: false,
};

const MAX_CEREBRO_SECTION = 6000;

export class AiService {
  private readonly inflight = new Map<string, Promise<AiAnalysis>>();
  private readonly clients = new Map<string, AiClient>();
  private readonly serverClient: AiClient | null;
  /** Modelos conocidos, para enseñarlos a quien aún no tiene clave. */
  private readonly offline = new ModelCatalog(null);

  constructor(private readonly opts: AiOptions) {
    const fake = opts.create ? { create: opts.create, catalog: new ModelCatalog(opts.listModels ?? null, opts.log) } : null;
    this.serverClient = fake ?? (opts.apiKey ? this.clientFor(opts.apiKey) : null);
  }

  private clientFor(apiKey: string): AiClient {
    const cached = this.clients.get(apiKey);
    if (cached) return cached;
    const client = new Anthropic({ apiKey, ...(this.opts.fetch ? { fetch: this.opts.fetch, maxRetries: 0 } : {}) });
    // En streaming: con max_tokens altos (planificar, crear el cerebro) el SDK rechaza la
    // petición sin streaming por si pasa de 10 min. finalMessage() devuelve el mensaje entero.
    const create: CreateFn = (p) => client.beta.messages.stream(p).finalMessage();
    const list: ListModelsFn = async () => {
      const models: Anthropic.ModelInfo[] = [];
      for await (const m of client.models.list({ limit: 1000 }, { timeout: 5000, maxRetries: 0 })) models.push(m);
      return models;
    };
    const ai: AiClient = { create, catalog: new ModelCatalog(list, this.opts.log) };
    this.clients.set(apiKey, ai);
    if (this.clients.size > 50) this.clients.delete(this.clients.keys().next().value!);
    return ai;
  }

  /** ¿Puede este atleta usar la clave del servidor? Por defecto solo el dueño (el primero registrado). */
  private async canUseServerKey(ctx: Ctx, user: { email: string; createdAt: Date }): Promise<boolean> {
    if (!this.serverClient) return false;
    if (this.opts.serverKeyUsers?.length) return this.opts.serverKeyUsers.includes(user.email.toLowerCase());
    const [first] = await ctx.db.select({ id: users.id }).from(users).orderBy(asc(users.createdAt)).limit(1);
    return first?.id === ctx.userId;
  }

  /** Con qué clave llama a la IA este atleta: la suya o (si puede) la del servidor; null si ninguna. */
  private async access(ctx: Ctx): Promise<(AiClient & { source: "own" | "server" }) | null> {
    const user = await getUser(ctx);
    if (user.aiKeyEnc && this.opts.cipher) {
      try {
        const key = this.opts.cipher.decrypt(user.aiKeyEnc, `anthropic:${ctx.userId}`);
        return { ...(this.opts.create ? this.serverClient! : this.clientFor(key)), source: "own" };
      } catch {
        this.opts.log?.(`IA ${ctx.userId}: no se pudo descifrar su clave`);
      }
    }
    if (await this.canUseServerKey(ctx, user)) return { ...this.serverClient!, source: "server" };
    return null;
  }

  /** ¿Hay IA para este atleta (clave propia o la del servidor)? */
  async availableFor(ctx: Ctx): Promise<boolean> {
    return (await this.access(ctx)) !== null;
  }

  /**
   * Familia de cada tarea: la elegida por el atleta o la del servidor. Lo guardado antes era un
   * modelo concreto («claude-opus-5-5»): vale como su familia.
   */
  private lineFor(user: { aiPlanModel: string | null; aiAnalysisModel: string | null }, task: "analysis" | "plan"): AiLine {
    const [chosen, server] = task === "plan" ? [user.aiPlanModel, this.opts.planModel] : [user.aiAnalysisModel, this.opts.model];
    return aiLineOf(chosen) ?? aiLineOf(server) ?? DEFAULT_AI_LINE;
  }

  private get dailyLimit() {
    return this.opts.dailyLimit ?? 30;
  }

  async status(ctx: Ctx) {
    const user = await getUser(ctx);
    const today = todayIn(user.timeZone);
    const monthStart = new Date(`${today.slice(0, 8)}01T00:00:00Z`);
    const dayStart = new Date(Date.now() - 24 * 3600_000);
    const rows = await ctx.db
      .select()
      .from(aiUsage)
      .where(and(eq(aiUsage.userId, ctx.userId), gte(aiUsage.createdAt, monthStart < dayStart ? monthStart : dayStart)));
    const month = rows.filter((r) => r.createdAt >= monthStart);
    const sum = (k: "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens") => month.reduce((s, r) => s + r[k], 0);
    const cost = month.reduce((s, r) => s + aiCost(r.model, r), 0);
    // Proyección a fin de mes con el ritmo de lo que va de mes.
    const day = Number(today.slice(8, 10));
    const [y, m] = today.split("-").map(Number) as [number, number];
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const access = await this.access(ctx);
    const analysisLine = this.lineFor(user, "analysis");
    const planLine = this.lineFor(user, "plan");
    const catalog = access?.catalog ?? this.offline;
    const models = await Promise.all(
      AI_LINES.map(async (line) => {
        const id = (await catalog.candidates(line))[0]!;
        const { analyses, plans } = estimateMonthlyCost(id, id);
        return { line, id, label: aiModelLabel(id), hint: AI_LINE_HINTS[line], analyses, plans, priceKnown: id in AI_PRICES };
      }),
    );
    const idOf = (line: AiLine) => models.find((m) => m.line === line)!.id;
    const analysisModel = idOf(analysisLine);
    const planModel = idOf(planLine);
    return {
      available: access !== null,
      /** De dónde sale la clave: la suya, la del servidor o ninguna. */
      keySource: access?.source ?? null,
      hasOwnKey: !!user.aiKeyEnc,
      /** Si el servidor tiene clave pero este atleta no puede usarla (necesita la suya). */
      needsOwnKey: !access && !!this.opts.cipher,
      enabled: user.aiEnabled,
      model: analysisModel,
      analysisModel,
      planModel,
      analysisLine,
      planLine,
      /** Último modelo de cada familia, con su coste mensual estimado para cada tarea. */
      models,
      estimate: estimateMonthlyCost(analysisModel, planModel),
      dailyLimit: this.dailyLimit,
      last24h: rows.filter((r) => r.createdAt >= dayStart).length,
      month: {
        calls: month.length,
        plans: month.filter((r) => r.kind === "plan").length,
        inputTokens: sum("inputTokens"),
        outputTokens: sum("outputTokens"),
        cacheReadTokens: sum("cacheReadTokens"),
        cacheWriteTokens: sum("cacheWriteTokens"),
        costUsd: Math.round(cost * 100) / 100,
        projectedUsd: Math.round(((cost / Math.max(1, day)) * daysInMonth) * 100) / 100,
      },
    };
  }

  async setEnabled(ctx: Ctx, enabled: boolean) {
    await ctx.db.update(users).set({ aiEnabled: enabled, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
    return this.status(ctx);
  }

  /** Interruptor y familia de modelos de cada tarea (null = la del servidor). */
  async setSettings(ctx: Ctx, s: { enabled?: boolean; analysisModel?: AiLine | null; planModel?: AiLine | null }) {
    const set: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (s.enabled !== undefined) set.aiEnabled = s.enabled;
    if (s.analysisModel !== undefined) set.aiAnalysisModel = s.analysisModel;
    if (s.planModel !== undefined) set.aiPlanModel = s.planModel;
    await ctx.db.update(users).set(set).where(eq(users.id, ctx.userId));
    return this.status(ctx);
  }

  /** Guarda la clave propia del atleta (cifrada), tras comprobar que la API la acepta. */
  async setKey(ctx: Ctx, key: string) {
    if (!this.opts.cipher) throw new HttpError(503, "El servidor no puede guardar claves cifradas");
    const clean = key.trim();
    if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(clean)) throw new HttpError(400, "No parece una clave de la API de Anthropic (empieza por sk-ant-)");
    if (!this.opts.create) {
      try {
        await new Anthropic({ apiKey: clean }).models.list({ limit: 1 });
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new HttpError(400, "Anthropic rechaza esta clave");
        if (e instanceof Anthropic.APIError && /workspace/i.test(e.message)) throw new HttpError(400, "La clave no está en un workspace: créala dentro de uno en la Console");
        throw new HttpError(502, "No se pudo comprobar la clave con Anthropic; prueba otra vez");
      }
    }
    await ctx.db.update(users).set({ aiKeyEnc: this.opts.cipher.encrypt(clean, `anthropic:${ctx.userId}`), updatedAt: new Date() }).where(eq(users.id, ctx.userId));
    return this.status(ctx);
  }

  async removeKey(ctx: Ctx) {
    await ctx.db.update(users).set({ aiKeyEnc: null, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
    return this.status(ctx);
  }

  /** Referencia por defecto de cada tipo (hoy, el lunes de esta semana). */
  async defaultRef(ctx: Ctx, kind: AiKind): Promise<string> {
    const today = todayIn((await getUser(ctx)).timeZone);
    if (kind === "week") return startOfWeek(today);
    if (kind === "activity") throw new HttpError(400, "Falta la actividad");
    return today;
  }

  /** Análisis guardado y si sus datos han cambiado desde entonces (sin llamar a la IA). */
  async get(ctx: Ctx, kind: AiKind, ref: string): Promise<{ analysis: AiAnalysis | null; stale: boolean }> {
    const [row] = await ctx.db
      .select()
      .from(aiAnalyses)
      .where(and(eq(aiAnalyses.userId, ctx.userId), eq(aiAnalyses.kind, kind), eq(aiAnalyses.ref, ref)));
    if (!row) return { analysis: null, stale: true };
    const { hash } = await this.context(ctx, kind, ref);
    return { analysis: toAnalysis(row), stale: !(await this.fresh(ctx, row, hash)) };
  }

  /**
   * Si el análisis guardado sigue valiendo. Los guardados con un hash de antes (que incluía la
   * fecha de hoy y lo que Garmin va refinando durante el día) se dan por buenos una vez y se
   * les pone el hash nuevo, para no rehacerlos todos ni gastar.
   */
  private async fresh(ctx: Ctx, row: typeof aiAnalyses.$inferSelect, hash: string): Promise<boolean> {
    if (row.inputHash === hash) return true;
    if (row.inputHash.startsWith(HASH_V)) return false;
    await ctx.db.update(aiAnalyses).set({ inputHash: hash }).where(and(eq(aiAnalyses.userId, row.userId), eq(aiAnalyses.kind, row.kind), eq(aiAnalyses.ref, row.ref)));
    return true;
  }

  /** Genera (o rehace) el análisis. Sin `force`, si los datos no han cambiado devuelve el guardado. */
  async generate(ctx: Ctx, kind: AiKind, ref: string, opts: { force?: boolean } = {}): Promise<AiAnalysis> {
    const key = `${ctx.userId}:${kind}:${ref}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.doGenerate(ctx, kind, ref, opts).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /** Para los avisos y el correo: devuelve null en vez de fallar (sin IA, apagada, límite…). */
  async tryGenerate(ctx: Ctx, kind: AiKind, ref: string, timeoutMs = 60_000): Promise<AiAnalysis | null> {
    try {
      if (!(await this.availableFor(ctx))) return null;
      const user = await getUser(ctx);
      if (!user.aiEnabled) return null;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
        timer.unref();
      });
      const r = await Promise.race([this.generate(ctx, kind, ref), timeout]);
      clearTimeout(timer);
      return r;
    } catch (e) {
      this.opts.log?.(`IA ${kind} ${ref}: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  private async doGenerate(ctx: Ctx, kind: AiKind, ref: string, opts: { force?: boolean }): Promise<AiAnalysis> {
    if (!(await this.availableFor(ctx))) throw this.noAccess();
    const user = await getUser(ctx);
    if (!user.aiEnabled) throw new HttpError(409, "La IA está desactivada en Configuración › IA");
    const { data, hash } = await this.context(ctx, kind, ref);
    const [prev] = await ctx.db
      .select()
      .from(aiAnalyses)
      .where(and(eq(aiAnalyses.userId, ctx.userId), eq(aiAnalyses.kind, kind), eq(aiAnalyses.ref, ref)));
    if (prev && !opts.force && (await this.fresh(ctx, prev, hash))) return toAnalysis(prev);

    const cerebro = await this.cerebroText(ctx);
    const blocks: string[] = [`<datos_trainiq tipo="${kind}">\n${JSON.stringify(data)}\n</datos_trainiq>`, TASKS[kind]];
    const { json: j, model } = await this.json<Partial<AiContent>>(ctx, kind, { cerebro, blocks, schema: SCHEMA, effort: "medium" });
    if (typeof j.summary !== "string" || typeof j.body !== "string") throw new HttpError(502, "La respuesta de la IA no tiene el formato esperado");
    const parsed: AiContent = { summary: j.summary.trim(), body: j.body.trim(), coachNote: (j.coachNote ?? "").trim() };
    const [row] = await ctx.db
      .insert(aiAnalyses)
      .values({ userId: ctx.userId, kind, ref, inputHash: hash, content: parsed, model })
      .onConflictDoUpdate({
        target: [aiAnalyses.userId, aiAnalyses.kind, aiAnalyses.ref],
        set: { inputHash: hash, content: parsed, model, createdAt: new Date() },
      })
      .returning();
    return toAnalysis(row!);
  }

  /**
   * Una llamada con salida JSON: comprueba el límite diario, apunta el consumo, traduce
   * errores y rechazos y devuelve el JSON. El cerebro va primero y cacheado.
   */
  async json<T>(
    ctx: Ctx,
    kind: string,
    req: { cerebro: string | null; blocks: string[]; schema: Record<string, unknown>; effort: "low" | "medium" | "high"; maxTokens?: number; system?: string; images?: AiImage[] },
  ): Promise<{ json: T; model: string }> {
    const access = await this.access(ctx);
    if (!access) throw this.noAccess();
    const line = this.lineFor(await getUser(ctx), ["plan", "cerebro", "nutrition", "menu"].includes(kind) ? "plan" : "analysis");
    const wanted = (await access.catalog.candidates(line))[0]!;
    const [count] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(aiUsage)
      .where(and(eq(aiUsage.userId, ctx.userId), gte(aiUsage.createdAt, new Date(Date.now() - 24 * 3600_000))));
    if ((count?.n ?? 0) >= this.dailyLimit) throw new HttpError(429, `Has llegado al límite de ${this.dailyLimit} análisis de IA en 24 h`);

    const content: (Anthropic.Beta.Messages.BetaTextBlockParam | Anthropic.Beta.Messages.BetaImageBlockParam)[] = [];
    if (req.cerebro) content.push({ type: "text", text: `<cerebro>\n${req.cerebro}\n</cerebro>`, cache_control: { type: "ephemeral" } });
    for (const i of req.images ?? []) content.push({ type: "image", source: { type: "base64", media_type: i.mediaType, data: i.data } });
    for (const text of req.blocks) content.push({ type: "text", text });
    const params = {
      model: wanted,
      max_tokens: req.maxTokens ?? 16000,
      system: [{ type: "text" as const, text: req.system ?? SYSTEM, cache_control: { type: "ephemeral" as const } }],
      messages: [{ role: "user" as const, content }],
      output_config: { effort: req.effort, format: { type: "json_schema" as const, schema: req.schema } },
      // Si el modelo declina por sus filtros de seguridad, la API reintenta con otro.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default" as const,
    };
    const run = async (p: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming) => {
      const res = await this.call(access, line, p);
      const u = res.usage;
      const model = res.model ?? wanted;
      await ctx.db.insert(aiUsage).values({
        userId: ctx.userId,
        kind,
        model,
        inputTokens: u.input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
        cacheReadTokens: u.cache_read_input_tokens ?? 0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      });
      // Desde Opus 5.6, si la salida no llega a cumplir el esquema: se descarta y se reintenta.
      if ((res.stop_reason as string) === "schema_enforcement_failed") throw new HttpError(502, "La respuesta de la IA no cumple el formato (schema)");
      return { res, model };
    };
    let out;
    let free = false;
    try {
      out = await run(params);
    } catch (e) {
      // Si la API no admite el esquema como salida estructurada (gramática demasiado grande) o
      // la respuesta no lo cumple, se pide el mismo JSON por instrucciones y se valida aquí.
      if (!(e instanceof HttpError) || !/grammar|schema/i.test(e.message)) throw e;
      this.opts.log?.(`IA ${kind}: sin salida estructurada (${e.message}); reintento con el esquema en las instrucciones`);
      free = true;
      out = await run({
        ...params,
        output_config: { effort: req.effort },
        messages: [
          {
            role: "user",
            content: [
              ...content,
              { type: "text", text: `Responde SOLO con un objeto JSON válido (sin texto antes ni después, sin \`\`\`) que cumpla este esquema JSON:\n${JSON.stringify(req.schema)}` },
            ],
          },
        ],
      });
    }
    const { res, model } = out;
    if (res.stop_reason === "refusal") throw new HttpError(502, "La IA no ha podido analizar esto");
    if (res.stop_reason === "max_tokens") throw new HttpError(502, "La respuesta de la IA salió cortada; prueba otra vez");
    let text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    if (free) text = text.slice(Math.max(0, text.indexOf("{")), text.lastIndexOf("}") + 1);
    try {
      return { json: JSON.parse(text) as T, model };
    } catch {
      throw new HttpError(502, "La respuesta de la IA no tiene el formato esperado");
    }
  }

  /** Extractos del cerebro para el contexto (null sin cerebro). */
  cerebroForContext(ctx: Ctx) {
    return this.cerebroText(ctx);
  }

  /** Llamada a la API con los errores traducidos (lo que ve el atleta en la tarjeta). */
  private noAccess() {
    return new HttpError(this.serverClient || this.opts.cipher ? 409 : 503, this.serverClient || this.opts.cipher ? "Añade tu clave de la API de Anthropic en Configuración › IA" : "La IA no está configurada en el servidor");
  }

  private async call({ create, catalog }: AiClient, line: AiLine, params: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming) {
    try {
      try {
        return await this.createOrPlain(create, params);
      } catch (e) {
        // Si la API no acepta el último modelo (recién salido, con cambios, o esta cuenta no lo
        // tiene), se usa el anterior de la familia hasta la próxima consulta de modelos.
        const next = (await catalog.candidates(line)).find((id) => id !== params.model);
        const rejected = e instanceof Anthropic.NotFoundError || (e instanceof Anthropic.BadRequestError && !/grammar|schema|credit|balance|billing/i.test(e.message));
        if (!next || !rejected) throw e;
        const res = await this.createOrPlain(create, { ...params, model: next });
        this.opts.log?.(`IA: la API rechaza ${params.model} (${e.message}); se usa ${next}`);
        catalog.reject(params.model);
        return res;
      }
    } catch (e) {
      this.opts.log?.(`IA: ${e instanceof Error ? e.message : String(e)}`);
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new HttpError(503, "La clave de la IA no es válida o no tiene permiso");
      if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, "La IA está saturada; prueba otra vez en un rato");
      if (e instanceof Anthropic.BadRequestError && /credit|balance|billing/i.test(e.message)) throw new HttpError(503, "La cuenta de la IA no tiene saldo");
      if (e instanceof Anthropic.APIConnectionError) throw new HttpError(503, "No se pudo contactar con la IA");
      if (e instanceof Anthropic.BadRequestError) throw new HttpError(502, `La IA rechazó la petición: ${apiMessage(e)}`);
      if (e instanceof Anthropic.APIError) throw new HttpError(502, `La IA respondió con un error (${e.status ?? "?"})`);
      throw e;
    }
  }

  private async createOrPlain(create: CreateFn, params: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming) {
    try {
      return await create(params);
    } catch (e) {
      // Si la API rechaza la petición (400), se reintenta una vez sin la reserva de modelo
      // (`fallbacks`, en beta): es lo que más probablemente no admita la cuenta.
      // (No si lo rechazado es el esquema: eso no lo arregla quitar la reserva.)
      if (!(e instanceof Anthropic.BadRequestError) || !params.fallbacks || /grammar|schema/i.test(e.message)) throw e;
      this.opts.log?.(`IA: 400 con fallbacks (${e.message}); reintento sin ellos`);
      const { fallbacks: _f, betas: _b, ...plain } = params;
      return await create(plain);
    }
  }

  /** Extractos del cerebro (bloque, última revisión, decisiones, objetivos, salud). */
  private async cerebroText(ctx: Ctx): Promise<string | null> {
    if (!this.opts.cerebro) return null;
    try {
      if (!(await this.opts.cerebro.status(ctx))) return null;
      const o = await this.opts.cerebro.overview(ctx);
      // Además de lo de Seguimiento: las reglas del cerebro (CLAUDE.md) y las de planificación.
      const paths = o.files.map((f) => f.path);
      const extra = [
        paths.find((p) => p === "CLAUDE.md"),
        paths.find((p) => /(^|\/)reglas[^/]*planific[^/]*\.md$/i.test(p) || /(^|\/)planificacion[^/]*\.md$/i.test(p)),
      ].filter((p): p is string => !!p && !o.sections.some((s) => s.path === p));
      const files = [
        ...(await Promise.all(extra.map(async (p) => ({ title: p === "CLAUDE.md" ? "Reglas del cerebro" : "Reglas de planificación", ...(await this.opts.cerebro!.read(ctx, p)) })))),
        ...o.sections.map((s) => ({ title: s.title, path: s.path, content: s.content })),
      ];
      if (!files.length) return null;
      return files
        .map((s) => `## ${s.title} (${s.path})\n${s.content.length > MAX_CEREBRO_SECTION ? `${s.content.slice(0, MAX_CEREBRO_SECTION)}\n[…recortado]` : s.content}`)
        .join("\n\n");
    } catch (e) {
      this.opts.log?.(`IA: no se pudo leer el cerebro: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  /** Datos de cada análisis y su hash (si cambian, el análisis guardado está desfasado). */
  private async context(ctx: Ctx, kind: AiKind, ref: string): Promise<{ data: unknown; hash: string }> {
    const data = await buildContext(ctx, kind, ref);
    return { data, hash: HASH_V + createHash("sha256").update(JSON.stringify(hashInput(kind, data))).digest("hex") };
  }
}

/**
 * Lo que decide si un análisis guardado está desfasado. En una actividad, solo la actividad y
 * lo planificado (el contexto que la acompaña —hoy, días a la próxima carrera, forma de hoy—
 * cambia cada día y no la cambia a ella). En una semana, sus datos (sin la fecha de hoy).
 * Forma y consejo del día (uno por día): la forma en enteros, los eventos, las noches, la
 * carga y el plan.
 */
const HASH_V = "v3:";

export function hashInput(kind: AiKind, data: unknown): unknown {
  const d = data as Record<string, any>;
  if (kind === "activity") {
    // W/kg sale del peso actual del perfil: si cambia el peso, la sesión no ha cambiado.
    const a = d.activity ?? {};
    return { activity: { ...a, analysis: a.analysis ? { ...a.analysis, wattsPerKg: null } : a.analysis }, planned: d.planned };
  }
  if (kind === "week") return { week: { ...d.week, today: null } };
  // Forma y consejo del día: lo que cambia el mensaje (forma en enteros, eventos, noches,
  // carga y plan), no lo que Garmin va refinando durante el día (FC en reposo y Body
  // Battery de hoy, que se releen cada 2 h) ni la curva diaria del PMC.
  const round = (x: unknown) => (typeof x === "number" ? Math.round(x) : x ?? null);
  const form = (f: any) => (f ? { ctl: round(f.ctl), atl: round(f.atl), tsb: round(f.tsb) } : null);
  const nights = (rows: any[] | undefined) => (rows ?? []).map((r) => ({ date: r.date, sleepSeconds: r.sleepSeconds, sleepScore: r.sleepScore, hrvLastNight: r.hrvLastNight, hrvStatus: r.hrvStatus }));
  const events = (list: any[] | undefined) => (list ?? []).map((e) => ({ name: e.name, date: e.date, priority: e.priority, tsb: round(e.projected?.tsb) }));
  if (kind === "form") {
    return {
      form: form(d.form),
      events: events(d.events),
      nights: nights(d.recovery),
      load: (d.loadBySport28d ?? []).map((s: any) => ({ sport: s.sport, tss: round(s.tss) })),
      thisWeek: { plannedTss: round(d.thisWeek?.plannedTss), completedTss: round(d.thisWeek?.completedTss) },
    };
  }
  return { date: d.date, todayPlan: d.todayPlan, notes: d.notes, form: form(d.form), nights: nights(d.recoveryLastNights), events: events(d.nextEvents) };
}

/** El mensaje de error de la API, sin el identificador de la petición. */
function apiMessage(e: InstanceType<typeof Anthropic.APIError>): string {
  const body = e.error as { error?: { message?: string } } | undefined;
  const msg = body?.error?.message ?? e.message;
  return msg.replace(/\s*\(request_id:[^)]*\)/, "").slice(0, 300);
}

function toAnalysis(row: typeof aiAnalyses.$inferSelect): AiAnalysis {
  return { kind: row.kind as AiKind, ref: row.ref, model: row.model, createdAt: row.createdAt.toISOString(), ...row.content, coachNote: row.content.coachNote ?? "" };
}

const r1 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 10) / 10);

export async function athleteContext(ctx: Ctx) {
  const u = await getUser(ctx);
  return {
    today: todayIn(u.timeZone),
    athlete: {
      name: u.name,
      athleteType: u.athleteType,
      gender: u.gender,
      birthDate: u.birthDate,
      weightKg: u.weightKg,
      ftp: u.ftp,
      lthr: u.lthr,
      maxHr: u.maxHr,
      restHr: u.restHr,
      thresholdPaceSecPerKm: u.thresholdPace,
      cssSecPer100m: u.css,
    },
  };
}

async function buildContext(ctx: Ctx, kind: AiKind, ref: string): Promise<unknown> {
  const base = await athleteContext(ctx);
  if (kind === "form") {
    const f = await formReport(ctx);
    // La gráfica diaria es larga: cada 3 días en el pasado y todos los proyectados.
    const pmc = f.pmc.filter((d, i) => d.projected || i % 3 === 0 || d.date === f.today);
    const week = await weekReport(ctx);
    return { ...base, form: f.form, pmc, events: f.events, recovery: f.recovery, loadBySport28d: f.loadBySport, thisWeek: week.totals };
  }
  if (kind === "week") {
    const w = await weekReport(ctx, ref);
    const f = await formReport(ctx);
    return { ...base, week: w, form: f.form, nextEvents: f.events.slice(0, 2) };
  }
  if (kind === "daily") {
    const cal = await calendar(ctx, ref, ref);
    const day = cal.days[0];
    const f = await formReport(ctx);
    return {
      ...base,
      date: ref,
      todayPlan: day?.workouts.map((w) => ({ sport: w.sport, title: w.title, description: w.description, coachNotes: w.coachNotes, plannedDurationS: w.plannedDurationS, plannedTss: w.plannedTss, status: w.status })) ?? [],
      notes: day?.notes.map((n) => (n.body ? `${n.title}: ${n.body}` : n.title)) ?? [],
      form: f.form,
      recoveryLastNights: (await recovery(ctx, ref, 3)),
      nextEvents: f.events.slice(0, 2),
    };
  }
  // Actividad
  const a = await getActivityDetail(ctx, ref);
  const [w] = await ctx.db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, ctx.userId), a.workoutId ? or(eq(workouts.activityId, a.id), eq(workouts.id, a.workoutId)) : eq(workouts.activityId, a.id)));
  const similar = (await listActivities(ctx, { sport: a.sport, from: addDays(a.date, -60), to: a.date, limit: 12 }))
    .filter((x) => x.id !== a.id)
    .slice(0, 8)
    .map((x) => ({ date: x.date, title: x.title, durationS: Math.round(x.movingTimeS ?? x.durationS), distanceM: x.distanceM && Math.round(x.distanceM), tss: x.tss && Math.round(x.tss), intensityFactor: x.intensityFactor, avgHr: x.avgHr, avgPower: x.avgPower && Math.round(x.avgPower), normalizedPower: x.normalizedPower, avgSpeed: r1(x.avgSpeed) }));
  const pmc = await fitness(ctx, addDays(a.date, -1), a.date);
  const day = pmc.at(-1);
  const f = await formReport(ctx);
  const laps = (a.laps ?? []).slice(0, 60).map((l) => ({ durationS: Math.round(l.durationS), distanceM: l.distanceM && Math.round(l.distanceM), avgHr: l.avgHr, maxHr: l.maxHr, avgPower: l.avgPower && Math.round(l.avgPower), avgSpeed: r1(l.avgSpeed), avgCadence: l.avgCadence }));
  return {
    ...base,
    activity: {
      date: a.date,
      startTime: a.startTime.toISOString(),
      sport: a.sport,
      virtual: isVirtualRide(a),
      title: a.title,
      source: a.source,
      durationS: Math.round(a.durationS),
      movingTimeS: a.movingTimeS && Math.round(a.movingTimeS),
      distanceM: a.distanceM && Math.round(a.distanceM),
      elevationGainM: a.elevationGainM,
      avgHr: a.avgHr,
      maxHr: a.maxHr,
      avgPower: a.avgPower && Math.round(a.avgPower),
      normalizedPower: a.normalizedPower,
      avgSpeed: r1(a.avgSpeed),
      avgCadence: a.avgCadence,
      calories: a.calories,
      tss: a.tss && Math.round(a.tss),
      intensityFactor: a.intensityFactor,
      tssMethod: a.tssMethod,
      rpe: a.rpe,
      notes: a.notes,
      analysis: a.analysis,
      laps,
      // Cada paso planificado frente a lo hecho (media, % de tiempo en objetivo y nota global).
      stepCompliance: a.stepCompliance
        ? {
            method: a.stepCompliance.method,
            score: a.stepCompliance.score,
            missing: a.stepCompliance.missing,
            steps: a.stepCompliance.steps.map((x) => ({ kind: x.kind, rep: x.rep, planned: x.planned.targetLabel, plannedDurationS: x.planned.durationS, doneDurationS: Math.round(x.done.durationS), avg: x.done.avgLabel, inTargetPct: x.inTargetPct, color: x.color })),
          }
        : null,
    },
    planned: w
      ? { title: w.title, description: w.description, coachNotes: w.coachNotes, structure: w.structure, plannedDurationS: w.plannedDurationS, plannedDistanceM: w.plannedDistanceM, plannedTss: w.plannedTss }
      : null,
    similarRecent: similar,
    formThatDay: day ? { ctl: Math.round(day.ctl), atl: Math.round(day.atl), tsb: Math.round(day.tsb), status: formStatus(day.tsb) } : null,
    nextEvents: f.events.slice(0, 2).map((e) => ({ name: e.name, date: e.date, priority: e.priority, sport: e.sport, daysToGo: e.daysToGo, goal: e.goal })),
  };
}
