/**
 * Entreno hecho en varias partes (varias actividades vinculadas) como una sola: tiempos,
 * distancia, TSS, desnivel y calorías sumados; pulso y potencia medios ponderados por el
 * tiempo; PN por la media de cuartas potencias; IF a partir del TSS y el tiempo total.
 * El resto de campos (id, título, hora…) son los de la primera parte.
 */
export interface PartLike {
  durationS: number;
  movingTimeS?: number | null;
  distanceM?: number | null;
  elevationGainM?: number | null;
  calories?: number | null;
  tss?: number | null;
  intensityFactor?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  avgPower?: number | null;
  normalizedPower?: number | null;
  avgSpeed?: number | null;
}

export function combineParts<T extends PartLike>(parts: readonly T[]): T {
  if (parts.length === 0) throw new Error("Sin partes");
  if (parts.length === 1) return parts[0]!;
  const t = (a: T) => a.movingTimeS ?? a.durationS;
  const total = parts.reduce((s, a) => s + t(a), 0);
  const sum = (f: (a: T) => number | null | undefined) => {
    const v = parts.map(f).filter((x): x is number => x != null);
    return v.length ? v.reduce((x, y) => x + y, 0) : null;
  };
  const weighted = (f: (a: T) => number | null | undefined) => {
    const v = parts.filter((a) => f(a) != null);
    const w = v.reduce((s, a) => s + t(a), 0);
    return w ? v.reduce((s, a) => s + f(a)! * t(a), 0) / w : null;
  };
  const np4 = weighted((a) => (a.normalizedPower != null ? a.normalizedPower ** 4 : null));
  const tss = sum((a) => a.tss);
  const distanceM = sum((a) => a.distanceM);
  const maxHr = parts.reduce<number | null>((m, a) => (a.maxHr != null && (m == null || a.maxHr > m) ? a.maxHr : m), null);
  return {
    ...parts[0]!,
    durationS: parts.reduce((s, a) => s + a.durationS, 0),
    movingTimeS: total,
    distanceM,
    elevationGainM: sum((a) => a.elevationGainM),
    calories: sum((a) => a.calories),
    tss,
    intensityFactor: tss != null && total > 0 ? Math.round(Math.sqrt(tss / (100 * (total / 3600))) * 1000) / 1000 : null,
    avgHr: weighted((a) => a.avgHr),
    maxHr,
    avgPower: weighted((a) => a.avgPower),
    normalizedPower: np4 != null ? np4 ** 0.25 : null,
    avgSpeed: distanceM != null && total > 0 ? distanceM / total : null,
  };
}
