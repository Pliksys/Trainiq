import { z } from "zod";
import { ZoneSettings } from "./zones.js";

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
  /**
   * Zonas de FC, potencia y ritmo: modelo por defecto y disciplinas con sus propios
   * umbrales (p. ej. potencia de carrera con Stryd). Ver `zones.ts`.
   */
  zones: ZoneSettings.nullish(),
});
export type AthleteThresholds = z.infer<typeof AthleteThresholds>;
