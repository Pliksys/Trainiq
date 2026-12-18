/**
 * Métricas diarias de Garmin: lo que no tiene columna propia en `daily_metrics`.
 * Todo es opcional: Garmin no siempre lo da (sin reloj por la noche, sin VFC, etc.).
 */

/** Nota de Garmin de una parte del sueño (EXCELLENT, GOOD, FAIR, POOR). */
export interface SleepSubscore {
  value?: number;
  qualifier?: string;
}

export interface DailyMetricsDetails {
  /** El día (se va completando hasta medianoche). */
  day?: {
    steps?: number;
    stepGoal?: number;
    distanceM?: number;
    activeKcal?: number;
    totalKcal?: number;
    floorsUp?: number;
    floorsDown?: number;
    moderateMin?: number;
    vigorousMin?: number;
    intensityGoalMin?: number;
    activeS?: number;
    highlyActiveS?: number;
    sedentaryS?: number;
    minHr?: number;
    maxHr?: number;
    /** Media de la FC en reposo de 7 días (Garmin). */
    restingHr7d?: number;
    stressAvg?: number;
    stressMax?: number;
    restStressS?: number;
    lowStressS?: number;
    mediumStressS?: number;
    highStressS?: number;
    bodyBatteryCharged?: number;
    bodyBatteryDrained?: number;
    bodyBatteryAtWake?: number;
    bodyBatteryLatest?: number;
    spo2Avg?: number;
    spo2Low?: number;
    /** Respiración media despierto (rpm). */
    respirationAvg?: number;
  };
  /** La noche que acaba ese día. */
  sleep?: {
    napS?: number;
    awakeCount?: number;
    restlessMoments?: number;
    avgHr?: number;
    avgStress?: number;
    respirationAvg?: number;
    respirationLow?: number;
    respirationHigh?: number;
    spo2Avg?: number;
    spo2Low?: number;
    /** Lo que se recarga el Body Battery durante la noche. */
    bodyBatteryChange?: number;
    breathingDisruption?: string;
    feedback?: string;
    scores?: Partial<Record<"duration" | "stress" | "awakeCount" | "rem" | "light" | "deep" | "restlessness", SleepSubscore>>;
  };
  hrv?: {
    max5Min?: number;
    feedback?: string;
    /** Rango personal: por debajo de lowUpper es «baja»; entre balancedLow y balancedUpper, «equilibrada». */
    baseline?: { lowUpper?: number; balancedLow?: number; balancedUpper?: number };
  };
  /** Disposición para entrenar (la lectura más reciente del día). */
  readiness?: {
    score?: number;
    level?: string;
    feedback?: string;
    recoveryTimeMin?: number;
    /** Peso de cada factor (%). */
    factors?: Partial<Record<"sleep" | "recovery" | "acwr" | "hrv" | "stressHistory", number>>;
  };
}

/** Fase del sueño en el hipnograma: 0 profundo, 1 ligero, 2 REM, 3 despierto. */
export type SleepPhase = 0 | 1 | 2 | 3;

export interface DailyMetricsSeries {
  /**
   * La noche en tramos de `stepMin` minutos desde que te duermes (`sleepStart` de la fila).
   * `levels`: [minuto inicial, minuto final, fase] desde el inicio del sueño.
   */
  night?: {
    stepMin: number;
    levels?: [number, number, SleepPhase][];
    hr?: (number | null)[];
    hrv?: (number | null)[];
    resp?: (number | null)[];
    spo2?: (number | null)[];
    stress?: (number | null)[];
    bodyBattery?: (number | null)[];
  };
  /** El día en tramos de `stepMin` minutos desde las 0:00 (hora local). */
  day?: {
    stepMin: number;
    stress?: (number | null)[];
    bodyBattery?: (number | null)[];
  };
}

/** Nombre de cada fase del hipnograma. */
export const SLEEP_PHASE_LABELS: Record<SleepPhase, string> = { 0: "Profundo", 1: "Ligero", 2: "REM", 3: "Despierto" };

/** Estado de la VFC de Garmin, en español. */
export const HRV_STATUS_LABELS: Record<string, string> = { BALANCED: "equilibrada", UNBALANCED: "desequilibrada", LOW: "baja", POOR: "muy baja" };

/** Nivel de la disposición para entrenar de Garmin, en español. */
export const READINESS_LABELS: Record<string, string> = { PRIME: "Óptima", HIGH: "Alta", MODERATE: "Moderada", LOW: "Baja", POOR: "Muy baja" };

/** Nota de una parte del sueño, en español. */
export const SLEEP_QUALIFIER_LABELS: Record<string, string> = { EXCELLENT: "Excelente", GOOD: "Buena", FAIR: "Regular", POOR: "Mala" };

/** Partes de la puntuación del sueño, en el orden en que se enseñan. */
export const SLEEP_SUBSCORE_LABELS: [keyof NonNullable<NonNullable<DailyMetricsDetails["sleep"]>["scores"]>, string][] = [
  ["duration", "Duración"],
  ["stress", "Estrés"],
  ["awakeCount", "Despertares"],
  ["deep", "Profundo"],
  ["light", "Ligero"],
  ["rem", "REM"],
  ["restlessness", "Inquietud"],
];

/** Media de los valores que hay (null si no hay ninguno). */
export function meanOf(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** «HH:MM» que resulta de sumar minutos a otra hora «HH:MM» (da la vuelta a las 24 h). */
export function clockPlus(start: string, minutes: number): string {
  const [h, m] = start.split(":").map(Number);
  const t = (((h! * 60 + m! + Math.round(minutes)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}
