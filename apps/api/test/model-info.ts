import type Anthropic from "@anthropic-ai/sdk";

/** Modelo como lo devuelve la API de Anthropic (lo que mira Trainiq). */
export const modelInfo = (id: string, extra: Partial<Anthropic.ModelInfo> = {}) =>
  ({ id, type: "model", display_name: id, lifecycle: "active", line: id.split("-")[1], capabilities: null, ...extra }) as Anthropic.ModelInfo;
