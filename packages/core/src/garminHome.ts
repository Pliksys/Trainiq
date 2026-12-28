import type { Sport } from "./sports.js";

/**
 * Datos de Garmin para Inicio: previsión de kcal del día, y la condición (VO₂máx, estado y
 * carga de entrenamiento) que calcula Garmin.
 */

/** VO₂máx de una semana (la de ese lunes); falta el deporte sin medición. */
export interface Vo2Week {
  date: string;
  run?: number;
  bike?: number;
}

/** Condición según Garmin. Todo es opcional: depende del reloj y de lo que se haya entrenado. */
export interface GarminFitness {
  vo2max?: {
    run?: number;
    bike?: number;
    /** Los de hace 30 días, para la tendencia. */
    runPrev?: number;
    bikePrev?: number;
  };
  /** VO₂máx por semanas (lunes) del último año, para Rendimiento. */
  vo2History?: Vo2Week[];
  /** Estado de entrenamiento: PRODUCTIVE, MAINTAINING… (sin el número final de Garmin). */
  status?: string;
  load?: {
    /** Carga aguda (7 días) y crónica (28 días). */
    acute?: number;
    chronic?: number;
    ratio?: number;
    /** LOW, OPTIMAL, HIGH, VERY_HIGH. */
    status?: string;
  };
  /** Reparto de la carga de 4 semanas. */
  balance?: { aerobicLow?: number; aerobicHigh?: number; anaerobic?: number; feedback?: string };
}

/** Estado de entrenamiento de Garmin, en español. */
export const TRAINING_STATUS_LABELS: Record<string, string> = {
  PRODUCTIVE: "Productivo",
  MAINTAINING: "Mantenimiento",
  RECOVERY: "Recuperación",
  UNPRODUCTIVE: "Improductivo",
  PEAKING: "Pico de forma",
  OVERREACHING: "Sobrecarga",
  STRAINED: "Fatigado",
  DETRAINING: "Pérdida de forma",
};

/** Relación entre la carga aguda y la crónica, en español. */
export const LOAD_STATUS_LABELS: Record<string, string> = { LOW: "baja", OPTIMAL: "óptima", HIGH: "alta", VERY_HIGH: "muy alta" };

/** Qué dice Garmin del reparto de la carga, en español. */
export const LOAD_BALANCE_LABELS: Record<string, string> = {
  BALANCED: "equilibrado",
  AEROBIC_LOW_SHORTAGE: "falta aeróbica baja",
  AEROBIC_HIGH_SHORTAGE: "falta aeróbica alta",
  ANAEROBIC_SHORTAGE: "falta anaeróbica",
};

/** Gasto por encima del reposo de cada deporte sin datos propios (kcal por kg y hora). */
const NET_KCAL_KG_H: Record<Sport, number> = { run: 9, bike: 7, mtb: 7, swim: 6, brick: 7, row: 6, ski: 7, hike: 5, walk: 2.5, strength: 3, mobility: 1.5, other: 4 };

const DAY_MIN = 1440;
/** Horas en las que se reparte el movimiento habitual (el resto se duerme). */
const AWAKE_FROM = 7 * 60;
const AWAKE_TO = 23 * 60;

/** Mediana (null si no hay valores). */
export function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

/** kcal activas de una actividad: Garmin da las totales, así que se quita el reposo de ese rato. */
export function netActivityKcal(a: { calories: number; durationS: number }, restDayKcal: number): number {
  return Math.max(0, a.calories - (restDayKcal * a.durationS) / 86_400);
}

/** kcal activas por hora que se esperan en un deporte: las del atleta y, si no hay, por su peso. */
export function sportKcalPerHour(sport: Sport, own: { kcal: number; durationS: number }[], weightKg: number | null | undefined): number {
  const rate = medianOf(own.filter((a) => a.durationS >= 600).map((a) => (a.kcal / a.durationS) * 3600));
  return rate ?? NET_KCAL_KG_H[sport] * (weightKg ?? 70);
}

export interface KcalForecast {
  /** Previstas al acabar el día. */
  forecast: number;
  /** Lo que falta por sumar, por partes. */
  restLeft: number;
  workoutsLeft: number;
  movingLeft: number;
}

/**
 * Previsión de kcal del día: lo quemado, el reposo que falta, los entrenos por hacer y el
 * movimiento habitual (fuera de los entrenos) de lo que queda de día.
 */
export function forecastKcal(p: {
  totalKcal: number;
  activeKcal: number;
  /** Reposo de un día entero. */
  restDayKcal: number;
  /** Movimiento habitual de un día, fuera de los entrenos. */
  usualMovingKcal: number;
  /** Entrenos de hoy por hacer. */
  pending: { kcal: number; durationS: number }[];
}): KcalForecast {
  const rest = Math.max(0, p.totalKcal - p.activeKcal);
  const restLeft = Math.max(0, p.restDayKcal - rest);
  const minute = dataMinute(rest, p.restDayKcal);
  const leftMin = DAY_MIN - minute;
  const awakeLeft = (AWAKE_TO - Math.min(AWAKE_TO, Math.max(AWAKE_FROM, minute))) / (AWAKE_TO - AWAKE_FROM);
  // Un entreno que ya no cabe en lo que queda de día solo cuenta en parte.
  const planned = p.pending.reduce((s, w) => s + w.durationS / 60, 0);
  const fits = planned > 0 ? Math.min(1, leftMin / planned) : 0;
  const workoutsLeft = p.pending.reduce((s, w) => s + w.kcal, 0) * fits;
  const movingLeft = Math.max(0, p.usualMovingKcal) * awakeLeft;
  const r = { restLeft: Math.round(restLeft), workoutsLeft: Math.round(workoutsLeft), movingLeft: Math.round(movingLeft) };
  return { ...r, forecast: Math.round(p.totalKcal) + r.restLeft + r.workoutsLeft + r.movingLeft };
}

/**
 * Minuto del día hasta el que llegan los datos: Garmin suma el reposo a ritmo constante, así
 * que lo que lleva de reposo dice hasta cuándo ha sincronizado el reloj.
 */
export function dataMinute(restKcal: number, restDayKcal: number): number {
  return restDayKcal > 0 ? Math.round(Math.min(1, Math.max(0, restKcal / restDayKcal)) * DAY_MIN) : 0;
}

/** El reloj lleva rato sin sincronizar (la hora de los datos es aproximada: con margen). */
export const watchIsBehind = (dataMin: number, nowMin: number) => nowMin - dataMin >= 90;

/** Minutos de intensidad como los cuenta Garmin: los vigorosos valen doble. */
export function intensityMinutes(d: { moderateMin?: number; vigorousMin?: number } | null | undefined): number {
  return (d?.moderateMin ?? 0) + 2 * (d?.vigorousMin ?? 0);
}

/** Lo que enseñan las tarjetas de Garmin de Inicio. */
export interface GarminHome {
  /** Hoy (null si el reloj aún no ha sincronizado nada). */
  day: {
    date: string;
    updatedAt: string;
    /** Hora («21:33») hasta la que llegan los datos del reloj, si se puede saber. */
    dataUntil: string | null;
    /** El reloj lleva rato sin enviar datos a Garmin: hay que sincronizarlo. */
    behind: boolean;
    kcal: ({ total: number; active: number; resting: number } & Partial<KcalForecast>) | null;
    steps: { today: number; goal: number | null; avg7: number | null; days: { date: string; steps: number | null }[] } | null;
    intensity: { week: number; today: number; goal: number | null };
    floors: number | null;
    stressAvg: number | null;
  } | null;
  /** Totales de ayer, solo mientras no hay datos de hoy. */
  yesterday: { date: string; totalKcal: number | null; steps: number | null } | null;
  /** Disposición y Body Battery del último día con datos (el de la tarjeta Recuperación). */
  recovery: { date: string; score: number | null; level: string | null; recoveryTimeMin: number | null; bodyBatteryNow: number | null } | null;
  condition: GarminFitness | null;
}

/** Cambio del VO₂máx en 30 días («+0,5 en un mes»). */
export function vo2Trend(now: number, prev: number): string {
  const d = Math.round((now - prev) * 10) / 10;
  return d === 0 ? "igual que hace un mes" : `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1).replace(".", ",")} en un mes`;
}
