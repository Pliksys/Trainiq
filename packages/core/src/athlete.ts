import { z } from "zod";

/**
 * Umbrales del atleta. Todos opcionales: sin ellos se estima el TSS con lo que haya
 * (p. ej. RPE o pulso).
 */
export const AthleteThresholds = z.object({
  /** FTP en vatios (ciclismo). */
  ftp: z.number().positive().nullish(),
  /** Pulso de umbral láctico (lpm). */
  lthr: z.number().positive().nullish(),
  /** Pulso máximo (lpm). */
  maxHr: z.number().positive().nullish(),
  /** Pulso en reposo (lpm). */
  restHr: z.number().positive().nullish(),
  /** Ritmo umbral de carrera en segundos por km. */
  thresholdPace: z.number().positive().nullish(),
  /** CSS (velocidad crítica de nado) en segundos por 100 m. */
  css: z.number().positive().nullish(),
  /** Peso en kg. */
  weightKg: z.number().positive().nullish(),
});
export type AthleteThresholds = z.infer<typeof AthleteThresholds>;

/** Zonas de pulso por % de LTHR (modelo de Joe Friel, 7 zonas abreviado a 5). */
export const HR_ZONES_PCT_LTHR = [
  { name: "Z1 Recuperación", low: 0, high: 0.85 },
  { name: "Z2 Aeróbico", low: 0.85, high: 0.9 },
  { name: "Z3 Tempo", low: 0.9, high: 0.95 },
  { name: "Z4 Umbral", low: 0.95, high: 1.0 },
  { name: "Z5 VO2max", low: 1.0, high: 1.2 },
] as const;

/** Zonas de potencia por % de FTP (Coggan). */
export const POWER_ZONES_PCT_FTP = [
  { name: "Z1 Recuperación", low: 0, high: 0.55 },
  { name: "Z2 Resistencia", low: 0.55, high: 0.75 },
  { name: "Z3 Tempo", low: 0.75, high: 0.9 },
  { name: "Z4 Umbral", low: 0.9, high: 1.05 },
  { name: "Z5 VO2max", low: 1.05, high: 1.2 },
  { name: "Z6 Anaeróbico", low: 1.2, high: 1.5 },
  { name: "Z7 Neuromuscular", low: 1.5, high: 3 },
] as const;
