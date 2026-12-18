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
