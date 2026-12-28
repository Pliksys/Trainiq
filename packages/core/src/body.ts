import { z } from "zod";
import { addDays, type IsoDate } from "./dates.js";

/**
 * Peso y composición corporal: lectura de la báscula Xiaomi (Mi Body Composition Scale) por
 * Bluetooth, estimación de grasa, músculo, agua y hueso, y medias de 7 días. Ver `docs/bascula.md`.
 */

// ── Báscula ─────────────────────────────────────────────────────────────────────────

/** Servicio «Body Composition» de Bluetooth SIG: la báscula emite sus lecturas en el anuncio, sin conectar. */
export const MI_SCALE_SERVICE = "181b";

export interface ScalePacket {
  weightKg: number;
  /** Ohmios; null hasta que la mide (o si no puede: con calcetines). */
  impedance: number | null;
  /** El peso ya no baila. */
  stable: boolean;
  /** Ya no hay nadie encima: lo que emite es la última lectura. */
  removed: boolean;
}

const LB_KG = 0.45359237;
const JIN_KG = 0.5;
const u16 = (b: ArrayLike<number>, i: number) => b[i]! | (b[i + 1]! << 8);

/** Impedancia que puede ser de una persona (la báscula manda 0 o valores enormes si no lee bien). */
export const isPlausibleImpedance = (z: number | null | undefined): z is number => z != null && z > 0 && z < 3000;

/**
 * Datos de servicio 0x181B (13 bytes): unidad y estado en los dos primeros, fecha (2–8),
 * impedancia (9–10) y peso (11–12), en little-endian. Null si no es ese formato.
 */
export function parseMiScale(bytes: ArrayLike<number>): ScalePacket | null {
  if (bytes.length !== 13) return null;
  const unit = bytes[0]!;
  const flags = bytes[1]!;
  const raw = u16(bytes, 11);
  const weightKg = unit & 0x01 ? (raw / 100) * LB_KG : flags & 0x40 ? (raw / 100) * JIN_KG : raw / 200;
  const z = u16(bytes, 9);
  return {
    weightKg: Math.round(weightKg * 100) / 100,
    impedance: flags & 0x02 && isPlausibleImpedance(z) ? z : null,
    stable: (flags & 0x20) !== 0,
    removed: (flags & 0x80) !== 0,
  };
}

/** Menos de esto es una bolsa o alguien apoyando un pie. */
export const MIN_WEIGHT_KG = 20;
export const MAX_WEIGHT_KG = 300;

export interface Weighing {
  /** wait: nadie encima · weighing: el peso baila · measuring: peso listo, falta la impedancia · done. */
  phase: "wait" | "weighing" | "measuring" | "done";
  weightKg: number | null;
  impedance: number | null;
}

export const WEIGHING_START: Weighing = { phase: "wait", weightKg: null, impedance: null };

/** Avanza el pesaje con cada lectura. Terminado, ya no cambia. */
export function weighingStep(s: Weighing, p: ScalePacket): Weighing {
  if (s.phase === "done") return s;
  if (p.removed) {
    // Se ha bajado: con el peso ya listo vale lo que haya; si no, a empezar (también con lo emitido antes de subirse).
    return s.phase === "measuring" ? { ...s, phase: "done", impedance: p.impedance } : WEIGHING_START;
  }
  if (p.weightKg < MIN_WEIGHT_KG || p.weightKg > MAX_WEIGHT_KG) return WEIGHING_START;
  if (!p.stable) return { phase: "weighing", weightKg: p.weightKg, impedance: null };
  return { phase: p.impedance != null ? "done" : "measuring", weightKg: p.weightKg, impedance: p.impedance };
}

/** Sin más lecturas con el peso listo (la báscula se apaga al no poder medir la impedancia), se guarda solo el peso. */
export const weighingTimeout = (s: Weighing): Weighing => (s.phase === "measuring" ? { ...s, phase: "done" } : s);

/** Un cambio de más del 5 % desde el último pesaje: puede ser otra persona. */
export const looksLikeSomeoneElse = (weightKg: number, last: number | null | undefined): boolean => last != null && Math.abs(weightKg - last) > last * 0.05;

// ── Composición ─────────────────────────────────────────────────────────────────────

export interface BodyComposition {
  bmi: number | null;
  /** % del peso. */
  fatPct: number | null;
  muscleKg: number | null;
  /** % del peso. */
  waterPct: number | null;
  boneKg: number | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Estimación por bioimpedancia con las fórmulas conocidas de esta báscula (las que usan openScale,
 * bodymiscale y otros). Sirve para ver la evolución, no como medida exacta. Sin altura no hay nada;
 * sin impedancia, edad o sexo, solo el IMC.
 */
export function bodyComposition(i: { weightKg: number; impedance?: number | null; heightCm?: number | null; age?: number | null; gender?: string | null }): BodyComposition {
  const { weightKg: w, heightCm: h, age } = i;
  const none: BodyComposition = { bmi: null, fatPct: null, muscleKg: null, waterPct: null, boneKg: null };
  if (!h) return none;
  const bmi = r1(w / (h / 100) ** 2);
  const male = i.gender === "male";
  if (!isPlausibleImpedance(i.impedance) || age == null || (!male && i.gender !== "female")) return { ...none, bmi };

  const lean = (h * 9.058 * h) / 10_000 + 0.32 * w + 12.226 - 0.0068 * i.impedance - 0.0542 * age;
  const offset = male ? 0.8 : age <= 49 ? 9.25 : 7.25;
  let k = 1;
  if (male) k = w < 61 ? 0.98 : 1;
  else if (w > 60) k = h > 160 ? 0.96 * 1.03 : 0.96;
  else if (w < 50) k = h > 160 ? 1.02 * 1.03 : 1.02;
  const fat = clamp((1 - ((lean - offset) * k) / w) * 100, 5, 75);
  const water = (100 - fat) * 0.7;
  const bone = lean * 0.05158 - (male ? 0.18016894 : 0.245691014);
  const boneKg = clamp(bone + (bone > 2.2 ? 0.1 : -0.1), 0.5, 8);
  return {
    bmi,
    fatPct: r1(fat),
    muscleKg: r1(clamp(w * (1 - fat / 100) - boneKg, 10, 120)),
    waterPct: r1(clamp(water * (water <= 50 ? 1.02 : 0.98), 35, 75)),
    boneKg: r1(boneKg),
  };
}

// ── Evolución ───────────────────────────────────────────────────────────────────────

/** Media de los pesajes de los 7 días que acaban en `date` (los días sin pesaje no cuentan). */
export function average7(rows: readonly { date: IsoDate; value: number | null }[], date: IsoDate): number | null {
  const from = addDays(date, -6);
  const v = rows.filter((r) => r.value != null && r.date >= from && r.date <= date).map((r) => r.value!);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
}

// ── API ─────────────────────────────────────────────────────────────────────────────

export const WeighInSource = z.enum(["scale", "manual"]);
export type WeighInSource = z.infer<typeof WeighInSource>;

const weightKg = z.number().min(MIN_WEIGHT_KG).max(MAX_WEIGHT_KG);

export const WeighInInput = z.object({
  weightKg,
  /** Ohmios, si la midió la báscula. */
  impedance: z.number().positive().max(2999).nullish(),
  /** Cuándo (ISO con zona); si falta, ahora. */
  measuredAt: z.string().datetime({ offset: true }).optional(),
  source: WeighInSource.default("manual"),
});
export type WeighInInput = z.input<typeof WeighInInput>;

export const WeighInPatch = z.object({ weightKg: weightKg.optional(), measuredAt: z.string().datetime({ offset: true }).optional() });
export type WeighInPatch = z.infer<typeof WeighInPatch>;

/** Periodos de la pantalla Peso (días; null = todo). */
export const WEIGHT_RANGES = [
  ["30", "1 mes", 30],
  ["90", "3 meses", 90],
  ["365", "1 año", 365],
  ["all", "Todo", null],
] as const;
export type WeightRange = (typeof WEIGHT_RANGES)[number][0];

/** «76,8» */
export const kg1 = (v: number) => v.toFixed(1).replace(".", ",");
/** «−0,3» o «+0,3» */
export const signed1 = (v: number) => (Math.abs(v) < 0.05 ? "0,0" : `${v > 0 ? "+" : "−"}${kg1(Math.abs(v))}`);
