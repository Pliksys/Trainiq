/** Duración, distancia y carga de una sesión. */
export interface Load {
  durationS: number;
  distanceM: number;
  tss: number;
}
type PartialLoad = { [K in keyof Load]?: number | null };

/**
 * Lo previsto con una sesión: lo planificado y, si no había plan (o le falta un dato), lo hecho.
 * Sumado por semanas da un total que se puede comparar con lo hecho: lo que se entrena sin plan
 * cuenta en los dos lados y no parece que adelante lo que aún queda.
 */
export function expectedLoad(plan: PartialLoad | null, done: PartialLoad | null): Load {
  const pick = (k: keyof Load) => plan?.[k] ?? done?.[k] ?? 0;
  return { durationS: pick("durationS"), distanceM: pick("distanceM"), tss: pick("tss") };
}
