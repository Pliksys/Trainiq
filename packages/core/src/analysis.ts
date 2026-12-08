import { normalizedPower } from "./metrics.js";
import type { Sport } from "./sports.js";

/**
 * Análisis de una actividad al estilo de TrainingPeaks: mín/media/máx de cada serie y los
 * indicadores del resumen (trabajo, PN, IV, EF, Pw:Hr, W/kg, desnivel y VAM).
 */

type Series = readonly (number | null)[] | undefined;

export interface AnalysisStreams {
  t: readonly number[];
  hr?: Series;
  power?: Series;
  speed?: Series;
  cadence?: Series;
  altitude?: Series;
  temperature?: Series;
}

export interface AnalysisActivity {
  sport: Sport;
  durationS: number;
  movingTimeS?: number | null;
  distanceM?: number | null;
  elevationGainM?: number | null;
  elevationLossM?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  avgPower?: number | null;
  maxPower?: number | null;
  normalizedPower?: number | null;
  avgSpeed?: number | null;
  avgCadence?: number | null;
}

export interface SeriesSummary {
  min: number | null;
  avg: number | null;
  max: number | null;
}

export interface ActivityAnalysis {
  power: SeriesSummary | null;
  hr: SeriesSummary | null;
  /** En carrera, pasos/min (ver `cadenceFactor`); en bici, rpm. */
  cadence: SeriesSummary | null;
  /** Velocidad en m/s (el ritmo se calcula al mostrarla). */
  speed: SeriesSummary | null;
  altitude: SeriesSummary | null;
  temperature: SeriesSummary | null;
  /** Trabajo mecánico (kJ). */
  workKj: number | null;
  normalizedPower: number | null;
  /** Índice de variabilidad: PN / potencia media. */
  variabilityIndex: number | null;
  /** Factor de eficiencia: PN (o velocidad en m/min, sin potencia) por pulsación. */
  efficiencyFactor: number | null;
  /** Desacople (%) entre la 1.ª y la 2.ª mitad: Pw:Hr con potencia, Pa:Hr con ritmo. */
  decouplingPct: number | null;
  decouplingBasis: "power" | "pace" | null;
  wattsPerKg: number | null;
  elevationGainM: number | null;
  elevationLossM: number | null;
  /** Velocidad de ascenso (m/h) sobre el tiempo en movimiento. */
  vam: number | null;
}

/**
 * Garmin guarda la cadencia de carrera por pierna (zancadas/min); TrainingPeaks y los relojes
 * la muestran en pasos/min, el doble. Si ya viene en pasos (media > 120), no se toca.
 */
export function cadenceFactor(sport: Sport, avgCadence?: number | null): 1 | 2 {
  const onFoot = sport === "run" || sport === "walk" || sport === "hike";
  return onFoot && (avgCadence == null || avgCadence < 120) ? 2 : 1;
}

export const cadenceUnit = (sport: Sport) => (sport === "run" || sport === "walk" || sport === "hike" ? "pasos/min" : "rpm");

const r = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

function summarize(values: Series, opts: { positive?: boolean } = {}): SeriesSummary | null {
  if (!values) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let n = 0;
  for (const v of values) {
    if (v == null || (opts.positive && v <= 0)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    n++;
  }
  return n ? { min, avg: sum / n, max } : null;
}

/** Subida y bajada acumuladas con histéresis (para no sumar el ruido del altímetro). */
export function elevationChange(altitude: Series, hysteresisM = 2): { gain: number; loss: number } | null {
  const pts = (altitude ?? []).filter((v): v is number => v != null);
  if (pts.length < 2) return null;
  let gain = 0;
  let loss = 0;
  let ref = pts[0]!;
  for (const v of pts) {
    if (v - ref >= hysteresisM) {
      gain += v - ref;
      ref = v;
    } else if (ref - v >= hysteresisM) {
      loss += ref - v;
      ref = v;
    }
  }
  return { gain, loss };
}

/**
 * Desacople aeróbico: compara la relación potencia (o velocidad) / pulso de la primera y la
 * segunda mitad del tiempo con datos. Positivo = el pulso sube para el mismo trabajo.
 */
export function decoupling(t: readonly number[], output: Series, hr: Series): number | null {
  if (!output || !hr) return null;
  const idx: number[] = [];
  for (let i = 0; i < t.length; i++) {
    const o = output[i];
    const h = hr[i];
    if (o != null && h != null && h > 0) idx.push(i);
  }
  if (idx.length < 120) return null;
  const half = Math.floor(idx.length / 2);
  const ratio = (from: number, to: number) => {
    let o = 0;
    let h = 0;
    for (let k = from; k < to; k++) {
      o += output[idx[k]!]!;
      h += hr[idx[k]!]!;
    }
    return h ? o / h : null;
  };
  const first = ratio(0, half);
  const second = ratio(half, idx.length);
  if (!first || second == null) return null;
  return ((first - second) / first) * 100;
}

/** Trabajo (kJ) integrando la potencia en el tiempo (los huecos de más de 10 s no cuentan). */
export function workKj(t: readonly number[], power: Series): number | null {
  if (!power?.some((v) => v != null)) return null;
  let j = 0;
  for (let i = 0; i < t.length; i++) {
    const p = power[i];
    if (p == null) continue;
    const dt = i + 1 < t.length ? Math.min(10, t[i + 1]! - t[i]!) : 1;
    j += p * Math.max(0, dt);
  }
  return j / 1000;
}

export function analyzeActivity(a: AnalysisActivity, s: AnalysisStreams | null | undefined, weightKg?: number | null): ActivityAnalysis {
  const moving = a.movingTimeS ?? a.durationS;
  const power = summarize(s?.power);
  const hr = summarize(s?.hr, { positive: true });
  const cadence = summarize(s?.cadence, { positive: true });
  const speed = summarize(s?.speed, { positive: true });
  const altitude = summarize(s?.altitude);
  const temperature = summarize(s?.temperature);

  // Medias y máximos del resumen del fichero, si los hay (más fieles que las series).
  if (power) {
    power.avg = a.avgPower ?? power.avg;
    power.max = a.maxPower ?? power.max;
  }
  if (hr) {
    hr.avg = a.avgHr ?? hr.avg;
    hr.max = a.maxHr ?? hr.max;
  }
  if (cadence && a.avgCadence) cadence.avg = a.avgCadence;
  const cf = cadenceFactor(a.sport, a.avgCadence ?? cadence?.avg);
  if (cadence && cf !== 1) {
    cadence.min = cadence.min! * cf;
    cadence.avg = cadence.avg! * cf;
    cadence.max = cadence.max! * cf;
  }
  const avgSpeed = a.avgSpeed ?? (a.distanceM && moving ? a.distanceM / moving : null);
  if (speed && avgSpeed) speed.avg = avgSpeed;

  const avgPower = a.avgPower ?? power?.avg ?? null;
  const np = a.normalizedPower ?? (s?.power ? normalizedPower(s.power) : null);
  const avgHr = a.avgHr ?? hr?.avg ?? null;
  const hasPower = !!avgPower && avgPower > 0;
  const ef = avgHr ? (hasPower && np ? np / avgHr : avgSpeed ? (avgSpeed * 60) / avgHr : null) : null;
  const basis = hasPower ? "power" : s?.speed ? "pace" : null;
  const dec = s && basis ? decoupling(s.t, basis === "power" ? s.power : s.speed, s.hr) : null;

  const fromStream = elevationChange(s?.altitude);
  const gain = a.elevationGainM ?? fromStream?.gain ?? null;
  const loss = a.elevationLossM ?? fromStream?.loss ?? null;

  const round = (x: SeriesSummary | null, d = 0) => (x ? { min: r(x.min, d), avg: r(x.avg, d), max: r(x.max, d) } : null);
  return {
    power: round(power),
    hr: round(hr),
    cadence: round(cadence),
    speed: round(speed, 3),
    altitude: round(altitude),
    temperature: round(temperature),
    workKj: r(s ? workKj(s.t, s.power) : avgPower ? (avgPower * moving) / 1000 : null),
    normalizedPower: r(np),
    variabilityIndex: r(np && avgPower ? np / avgPower : null, 2),
    efficiencyFactor: r(ef, 2),
    decouplingPct: r(dec, 2),
    decouplingBasis: dec == null ? null : basis,
    wattsPerKg: r(avgPower && weightKg ? avgPower / weightKg : null, 2),
    elevationGainM: r(gain),
    elevationLossM: r(loss),
    vam: r(gain != null && moving > 0 ? gain / (moving / 3600) : null),
  };
}
