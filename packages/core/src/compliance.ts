/**
 * Cumplimiento de un entreno planificado y mejores marcas de una actividad, con las
 * reglas de TrainingPeaks.
 */

export type ComplianceBasis = "duration" | "distance" | "tss";
export type ComplianceColor = "green" | "yellow" | "orange";

export interface Compliance {
  /** Con qué se compara: la duración si está planificada; si no, la distancia; si no, el TSS. */
  basis: ComplianceBasis | null;
  /** Realizado / planificado en % (100 = clavado). Null si no había nada que comparar. */
  pct: number | null;
  /** Verde 80–120 %, amarillo 50–79 % o 121–150 %, naranja < 50 % o > 150 %. */
  color: ComplianceColor;
}

export interface ComplianceValues {
  durationS?: number | null;
  distanceM?: number | null;
  tss?: number | null;
}

/**
 * Color de cumplimiento al estilo de TrainingPeaks. El rojo (no hecho) y el gris
 * (pendiente) dependen de la fecha y no de la actividad: los decide quien llama.
 */
export function compliance(planned: ComplianceValues, done: ComplianceValues): Compliance {
  const pairs: [ComplianceBasis, number | null | undefined, number | null | undefined][] = [
    ["duration", planned.durationS, done.durationS],
    ["distance", planned.distanceM, done.distanceM],
    ["tss", planned.tss, done.tss],
  ];
  const hit = pairs.find(([, p, d]) => p != null && p > 0 && d != null);
  // Sin nada planificado con qué comparar: se considera cumplido.
  if (!hit) return { basis: null, pct: null, color: "green" };
  const [basis, p, d] = hit;
  const pct = Math.round((d! / p!) * 100);
  const color: ComplianceColor = pct >= 80 && pct <= 120 ? "green" : pct >= 50 && pct <= 150 ? "yellow" : "orange";
  return { basis, pct, color };
}

/** Diferencia en % de realizado frente a planificado (+8 = un 8 % más). */
export function pctDiff(planned: number | null | undefined, done: number | null | undefined): number | null {
  if (planned == null || done == null || planned === 0) return null;
  return Math.round(((done - planned) / planned) * 100);
}

// ── Mejores marcas (pestaña «Máximos») ─────────────────────────────────────────────

export const PEAK_DURATIONS_S = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 5400, 7200];
export const PEAK_DISTANCES_M = [100, 200, 400, 1000, 1609, 5000, 10000, 21097, 42195];

/**
 * Mejor media de `values` en ventanas de cada duración (s). `t` son segundos desde el
 * inicio (no hace falta que sea 1 Hz). Solo cuentan ventanas cubiertas por datos.
 */
export function bestAverages(t: readonly number[], values: readonly (number | null)[], durations = PEAK_DURATIONS_S) {
  const out: { durationS: number; value: number }[] = [];
  const total = t.length ? t[t.length - 1]! - t[0]! : 0;
  for (const d of durations) {
    if (d > total) break;
    let best = -Infinity;
    let sum = 0;
    let n = 0;
    let j = 0;
    for (let i = 0; i < t.length; i++) {
      // Ventana [t[i], t[i] + d): ampliar j mientras quepa.
      while (j < t.length && t[j]! < t[i]! + d) {
        const v = values[j];
        if (v != null) {
          sum += v;
          n++;
        }
        j++;
      }
      if (j >= t.length && t[t.length - 1]! - t[i]! < d * 0.95) break;
      if (n > 0 && t[j - 1]! - t[i]! >= d * 0.95) best = Math.max(best, sum / n);
      const v = values[i];
      if (v != null) {
        sum -= v;
        n--;
      }
    }
    if (best > -Infinity) out.push({ durationS: d, value: best });
  }
  return out;
}

/** Mejor tiempo (s) en cubrir cada distancia, con la distancia acumulada en metros. */
export function bestTimes(t: readonly number[], distance: readonly (number | null)[], distances = PEAK_DISTANCES_M) {
  const pts: { t: number; d: number }[] = [];
  for (let i = 0; i < t.length; i++) {
    const d = distance[i];
    if (d != null) pts.push({ t: t[i]!, d });
  }
  const out: { distanceM: number; timeS: number }[] = [];
  const total = pts.length ? pts[pts.length - 1]!.d - pts[0]!.d : 0;
  for (const target of distances) {
    if (target > total) break;
    let best = Infinity;
    let j = 0;
    for (let i = 0; i < pts.length; i++) {
      if (j < i) j = i;
      while (j < pts.length && pts[j]!.d - pts[i]!.d < target) j++;
      if (j >= pts.length) break;
      // Interpolar el instante en que se alcanza exactamente la distancia.
      const a = pts[j - 1]!;
      const b = pts[j]!;
      const frac = b.d === a.d ? 0 : (pts[i]!.d + target - a.d) / (b.d - a.d);
      best = Math.min(best, a.t + frac * (b.t - a.t) - pts[i]!.t);
    }
    if (best < Infinity) out.push({ distanceM: target, timeS: best });
  }
  return out;
}

/** Mínimo, media y máximo de una serie (pestaña «Resumen», métricas del entreno). */
export function seriesStats(values: readonly (number | null)[] | undefined) {
  if (!values) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let n = 0;
  for (const v of values) {
    if (v == null) continue;
    min = Math.min(min, v);
    max = Math.max(max, v);
    sum += v;
    n++;
  }
  return n ? { min, avg: sum / n, max } : null;
}
