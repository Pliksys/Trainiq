import { athleteZones } from "./targets.js";
import type { AthleteThresholds } from "./athlete.js";
import type { Sport } from "./sports.js";
import type { StrengthResult } from "./strength.js";
import type { ComputedZone } from "./zones.js";

/**
 * Pulso de un pulsómetro Bluetooth en el modo entreno: lectura del estándar, zona en
 * directo y lo que se guarda con lo hecho. Una muestra por segundo de entreno (sin las
 * pausas); `null` donde no hubo señal: los huecos no se rellenan.
 */

/** Servicio y características de Bluetooth SIG. */
export const BLE_HEART_RATE = { service: "180d", measurement: "2a37" } as const;
export const BLE_BATTERY = { service: "180f", level: "2a19" } as const;

/** Pulso que puede ser de una persona (fuera de ahí, el sensor no lee bien). */
export const isPlausibleHr = (bpm: number | null | undefined): bpm is number => bpm != null && bpm >= 30 && bpm <= 240;

/**
 * Heart Rate Measurement (0x2A37): el primer byte dice si el pulso va en 8 o 16 bits y si el
 * sensor nota la piel. Null si no hay lectura (paquete corto, sin contacto o 0 ppm).
 */
export function parseHeartRate(bytes: ArrayLike<number>): number | null {
  if (bytes.length < 2) return null;
  const flags = bytes[0]!;
  if (flags & 0x04 && !(flags & 0x02)) return null;
  const wide = (flags & 0x01) !== 0;
  if (wide && bytes.length < 3) return null;
  const bpm = wide ? bytes[1]! | (bytes[2]! << 8) : bytes[1]!;
  return isPlausibleHr(bpm) ? bpm : null;
}

export interface LiveZone {
  /** 0 = primera zona. */
  index: number;
  name: string;
  /** Posición dentro de la zona (0–1), para el marcador de la barra. */
  fraction: number;
}

/** Zonas de FC del atleta para un deporte (las suyas o las de por defecto); null sin umbral. */
export const hrZones = (sport: Sport, athlete: AthleteThresholds): ComputedZone[] | null => athleteZones("hr", sport, athlete);

/** Zona de un pulso. Las abiertas (la primera y la última) se toman de 30 ppm de ancho. */
export function hrZoneAt(zones: readonly ComputedZone[], bpm: number): LiveZone | null {
  if (!zones.length) return null;
  let index = 0;
  zones.forEach((z, i) => {
    if (z.min != null && bpm >= z.min) index = i;
  });
  const z = zones[index]!;
  const low = z.min ?? (z.max ?? bpm) - 30;
  const high = zones[index + 1]?.min ?? z.max ?? low + 30;
  const fraction = high > low ? Math.min(1, Math.max(0, (bpm - low) / (high - low))) : 0.5;
  return { index, name: z.name, fraction };
}

/** Apunta un pulso en el segundo `s` del entreno, dejando a null los segundos sin señal. */
export function recordHr(samples: (number | null)[], s: number, bpm: number): void {
  const i = Math.floor(s);
  if (i < 0) return;
  while (samples.length < i) samples.push(null);
  samples[i] = bpm;
}

/**
 * Hueco de hasta 3 s: el sensor manda más o menos una lectura por segundo y a veces se salta
 * un segundo entero sin haber perdido la señal. Los más largos se quedan vacíos.
 */
export function bridgeHr(samples: readonly (number | null)[]): (number | null)[] {
  const out = samples.map((v) => (isPlausibleHr(v) ? v : null));
  let last = -1;
  out.forEach((v, i) => {
    if (v == null) return;
    if (last >= 0 && i - last > 1 && i - last <= 4) for (let k = last + 1; k < i; k++) out[k] = out[last]!;
    last = i;
  });
  return out;
}

export interface HrSummary {
  avg: number;
  max: number;
  /** Parte del entreno con pulso (0–1). */
  coverage: number;
}

export function hrSummary(samples: readonly (number | null)[], durationS = samples.length): HrSummary | null {
  const ok = samples.filter(isPlausibleHr);
  if (!ok.length) return null;
  return {
    avg: Math.round(ok.reduce((a, b) => a + b, 0) / ok.length),
    max: ok.reduce((a, b) => Math.max(a, b), 0),
    coverage: Math.min(1, ok.length / Math.max(1, durationS)),
  };
}

/** El pulso sigue subiendo unos segundos al soltar el peso. */
const AFTER_SET_S = 15;

/**
 * FC máxima de cada serie: desde la serie anterior (pasado su propio pico) hasta 15 s después
 * de marcarla. En superseries muy seguidas, al menos los 15 s de después.
 */
export function withSetHr(result: StrengthResult, samples: readonly (number | null)[]): StrengthResult {
  const done = result.sets.filter((s) => s.done && s.atS != null).sort((a, b) => a.atS! - b.atS!);
  const max = new Map<StrengthResult["sets"][number], number>();
  done.forEach((s, i) => {
    const to = Math.floor(s.atS!) + AFTER_SET_S;
    const from = Math.min(Math.floor(s.atS!), i ? Math.floor(done[i - 1]!.atS!) + AFTER_SET_S + 1 : 0);
    // Sin señal justo al hacerla, lo de antes (el descanso) no es la FC de la serie.
    if (!samples.slice(Math.max(0, to - 2 * AFTER_SET_S), to + 1).some(isPlausibleHr)) return;
    max.set(s, hrSummary(samples.slice(from, to + 1))!.max);
  });
  return { ...result, sets: result.sets.map((s) => (max.has(s) ? { ...s, maxHr: max.get(s)! } : s)) };
}
