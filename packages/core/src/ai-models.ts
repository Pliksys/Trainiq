/**
 * Modelos de Claude de Atleta IA. El atleta elige una familia (Opus, Sonnet o Haiku) y Trainiq
 * usa siempre su último modelo: el servidor lo pregunta a la API de Anthropic
 * (`apps/api/src/services/aiModels.ts`). Aquí están los últimos conocidos (por si no se puede
 * preguntar), sus precios y el coste mensual aproximado con un uso normal.
 */

export const AI_LINES = ["opus", "sonnet", "haiku"] as const;
export type AiLine = (typeof AI_LINES)[number];
export const DEFAULT_AI_LINE: AiLine = "opus";

/** Modelos conocidos de cada familia, del más nuevo al más antiguo. */
export const AI_KNOWN_MODELS: Record<AiLine, readonly [string, ...string[]]> = {
  opus: ["claude-opus-5-6", "claude-opus-5-5"],
  sonnet: ["claude-sonnet-5-6", "claude-sonnet-5-5"],
  haiku: ["claude-haiku-5-5"],
};
export const AI_LINE_HINTS: Record<AiLine, string> = {
  opus: "El mejor criterio",
  sonnet: "Muy bueno, la mitad de precio",
  haiku: "Muy barato; flojo para planificar",
};

/** Familia de un modelo («claude-opus-5-5») o de la propia familia («opus»); null si no es ninguna. */
export function aiLineOf(model: string | null | undefined): AiLine | null {
  return AI_LINES.find((l) => model === l || model?.startsWith(`claude-${l}-`)) ?? null;
}

/** Versión de un id («claude-opus-5-6» → [5, 6]), o null si no es un modelo normal de una familia. */
export function aiModelVersion(id: string): [number, number] | null {
  const m = /^claude-[a-z]+-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  return m ? [Number(m[1]), Number(m[2] ?? 0)] : null;
}

/** «claude-opus-5-6» → «Opus 5.6». */
export function aiModelLabel(id: string): string {
  const line = aiLineOf(id);
  const v = aiModelVersion(id);
  return line && v ? `${line[0]!.toUpperCase()}${line.slice(1)} ${v[0]}${v[1] ? `.${v[1]}` : ""}` : id;
}

/** USD por millón de tokens. Al salir un modelo nuevo, añadirlo aquí (la API no da precios). */
export const AI_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

/** Precio de un modelo; si aún no se conoce, el del último conocido de su familia. */
function aiPrice(model: string) {
  return AI_PRICES[model] ?? AI_PRICES[AI_KNOWN_MODELS[aiLineOf(model) ?? DEFAULT_AI_LINE][0]]!;
}

export function aiCost(model: string, t: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number }): number {
  const p = aiPrice(model);
  return (t.inputTokens * p.input + t.outputTokens * p.output + (t.cacheReadTokens ?? 0) * p.cacheRead + (t.cacheWriteTokens ?? 0) * p.cacheWrite) / 1e6;
}

/**
 * Uso típico de un mes y tokens de cada llamada (medidos a ojo con datos reales): una
 * actividad y un análisis de forma al día, uno de semana por semana, el consejo del correo
 * cada día y una propuesta de semana por semana.
 */
export const AI_MONTHLY_USAGE = {
  analyses: { calls: 68, inputTokens: 12_000, outputTokens: 1_500 },
  tips: { calls: 30, inputTokens: 6_000, outputTokens: 500 },
  plans: { calls: 4, inputTokens: 40_000, outputTokens: 12_000 },
} as const;

/** Coste mensual aproximado (USD) con un modelo para analizar y otro para planificar. */
export function estimateMonthlyCost(analysisModel: string, planModel: string) {
  const u = AI_MONTHLY_USAGE;
  const c = (model: string, x: { calls: number; inputTokens: number; outputTokens: number }) => x.calls * aiCost(model, x);
  const analyses = c(analysisModel, u.analyses) + c(analysisModel, u.tips);
  const plans = c(planModel, u.plans);
  const r = (x: number) => Math.round(x * 100) / 100;
  return { analyses: r(analyses), plans: r(plans), total: r(analyses + plans) };
}
