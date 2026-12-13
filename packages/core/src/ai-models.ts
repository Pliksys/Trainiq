/**
 * Modelos de Claude que se pueden elegir para Atleta IA, sus precios (API de Anthropic) y el
 * coste mensual aproximado con un uso normal, para enseñarlo al elegir.
 */

export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", short: "Opus 5.5", hint: "El mejor criterio" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", short: "Sonnet 5.5", hint: "Muy bueno, la mitad de precio" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", short: "Haiku 5.5", hint: "Muy barato; flojo para planificar" },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]["id"];
export const AI_MODEL_IDS = AI_MODELS.map((m) => m.id) as [AiModelId, ...AiModelId[]];
export const DEFAULT_AI_MODEL: AiModelId = "claude-opus-5-5";

/** USD por millón de tokens. */
export const AI_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export function aiCost(model: string, t: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number }): number {
  const p = AI_PRICES[model] ?? AI_PRICES[DEFAULT_AI_MODEL]!;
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
