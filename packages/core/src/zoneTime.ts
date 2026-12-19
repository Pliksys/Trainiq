import type { Sport } from "./sports.js";
import type { ZoneKind } from "./zones.js";

/**
 * Tiempo en zonas de un periodo (semana o varias): se suman las distribuciones de cada
 * actividad (lo hecho) o de cada entreno (lo planificado) zona a zona. Cada deporte puede tener
 * su modelo de zonas; al sumar deportes distintos se suma por posición (Z1 con Z1…).
 */

export interface ZoneSeconds {
  name: string;
  seconds: number;
}

/** Tiempo en zonas de un deporte y tipo de zona, hecho o planificado, en un periodo. */
export interface ZoneTimeEntry {
  sport: Sport;
  kind: ZoneKind;
  source: "actual" | "planned";
  zones: ZoneSeconds[];
}

export interface ZoneTimeWeek {
  /** Lunes de la semana (YYYY-MM-DD). */
  week: string;
  entries: ZoneTimeEntry[];
}

export interface ZoneTimeReport {
  from: string;
  to: string;
  weeks: ZoneTimeWeek[];
}

/** Suma por posición. El nombre se mantiene si coincide en todos; si no, «Z1», «Z2»… */
export function sumZones(lists: readonly (readonly ZoneSeconds[])[]): ZoneSeconds[] {
  const n = Math.max(0, ...lists.map((l) => l.length));
  const out: ZoneSeconds[] = [];
  for (let i = 0; i < n; i++) {
    const names = new Set(lists.map((l) => l[i]?.name).filter((x): x is string => !!x));
    out.push({
      name: names.size === 1 ? [...names][0]! : `Z${i + 1}`,
      seconds: lists.reduce((s, l) => s + (l[i]?.seconds ?? 0), 0),
    });
  }
  return out;
}

/** Suma las entradas que cumplen el filtro (tipo, origen y, si se da, deporte). */
export function pickZones(
  entries: readonly ZoneTimeEntry[],
  kind: ZoneKind,
  source: "actual" | "planned",
  sports?: readonly Sport[] | null,
): ZoneSeconds[] {
  return sumZones(entries.filter((e) => e.kind === kind && e.source === source && (!sports?.length || sports.includes(e.sport))).map((e) => e.zones));
}

export interface IntensityBuckets {
  /** Z1–Z2. */
  low: number;
  /** Z3. */
  mid: number;
  /** Z4 o más. */
  high: number;
}

/** Tres bloques de intensidad (baja Z1–Z2, media Z3, alta Z4+), en segundos. */
export function intensityBuckets(zones: readonly ZoneSeconds[]): IntensityBuckets {
  const b = { low: 0, mid: 0, high: 0 };
  zones.forEach((z, i) => {
    if (i <= 1) b.low += z.seconds;
    else if (i === 2) b.mid += z.seconds;
    else b.high += z.seconds;
  });
  return b;
}

export type DistributionLabel = "polarized" | "pyramidal" | "threshold";

export const DISTRIBUTION_LABELS: Record<DistributionLabel, string> = {
  polarized: "Polarizada",
  pyramidal: "Piramidal",
  threshold: "Umbral",
};

/**
 * Tipo de distribución: umbral si la media pesa más que la baja; polarizada si la alta pesa
 * más que la media; si no, piramidal (baja > media > alta). Null sin tiempo (menos de 10 min).
 */
export function distributionLabel(b: IntensityBuckets): DistributionLabel | null {
  if (b.low + b.mid + b.high < 600) return null;
  if (b.mid > b.low) return "threshold";
  if (b.high > b.mid) return "polarized";
  return "pyramidal";
}

/** Colores de Z1, Z2… (los mismos que en el constructor de entrenos). */
export const ZONE_TIME_COLORS = ["#94a3b8", "#60a5fa", "#34d399", "#fbbf24", "#f97316", "#ef4444", "#7c3aed", "#6d28d9", "#4c1d95", "#312e81"];

/** Colores de los tres bloques (baja, media, alta). */
export const BUCKET_COLORS = { low: "#60a5fa", mid: "#34d399", high: "#f97316" } as const;

/** Minutos legibles: 45' o 2h48. */
export function zoneMinutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m}'`;
}

/** Deportes con datos de un tipo de zona en las entradas, por orden de tiempo. */
export function zoneSports(entries: readonly ZoneTimeEntry[], kind: ZoneKind): Sport[] {
  const total = new Map<Sport, number>();
  for (const e of entries) if (e.kind === kind) total.set(e.sport, (total.get(e.sport) ?? 0) + e.zones.reduce((s, z) => s + z.seconds, 0));
  return [...total].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([sp]) => sp);
}
