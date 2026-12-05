import { z } from "zod";
import { Sport, thresholdFamily } from "./sports.js";

/**
 * Zonas de entrenamiento: FC, potencia y ritmo.
 *
 * Cada tipo tiene una configuración «por defecto» y, opcionalmente, una por disciplina
 * (p. ej. LTHR distinta en bici y en carrera, o potencia de carrera con Stryd). Los
 * umbrales por defecto viven en el perfil (`ftp`, `lthr`, `maxHr`, `restHr`,
 * `thresholdPace`, `css`); las disciplinas llevan los suyos.
 *
 * Una zona es un rango sobre una base: fracción de LTHR, de FC máx, de FC de reserva,
 * del umbral de potencia, del ritmo umbral (tiempo por km) o segundos sobre la CSS.
 * `low`/`high` nulos = abierto por ese lado.
 */

export const ZONE_KINDS = ["hr", "power", "pace"] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

export const ZONE_KIND_LABELS: Record<ZoneKind, string> = { hr: "Frecuencia cardiaca", power: "Potencia", pace: "Ritmo" };

export type ZoneBasis = "lthr" | "max_hr" | "hrr" | "threshold" | "pace_pct" | "css_offset";

export const ZoneBand = z.object({
  name: z.string().min(1).max(40),
  low: z.number().nullable(),
  high: z.number().nullable(),
});
export type ZoneBand = z.infer<typeof ZoneBand>;

export interface ZoneModel {
  id: string;
  kind: ZoneKind;
  label: string;
  description: string;
  basis: ZoneBasis;
  zones: ZoneBand[];
}

const b = (name: string, low: number | null, high: number | null): ZoneBand => ({ name, low, high });

export const ZONE_MODELS: readonly ZoneModel[] = [
  // --- FC ---------------------------------------------------------------
  {
    id: "friel_run",
    kind: "hr",
    label: "Joe Friel · carrera (% LTHR)",
    description: "7 zonas sobre la FC de umbral láctico (test de 30 min: media de los últimos 20).",
    basis: "lthr",
    zones: [
      b("Z1 Recuperación", null, 0.85),
      b("Z2 Aeróbico", 0.85, 0.9),
      b("Z3 Tempo", 0.9, 0.95),
      b("Z4 Subumbral", 0.95, 1.0),
      b("Z5a Supraumbral", 1.0, 1.03),
      b("Z5b Capacidad aeróbica", 1.03, 1.07),
      b("Z5c Anaeróbico", 1.07, null),
    ],
  },
  {
    id: "friel_bike",
    kind: "hr",
    label: "Joe Friel · ciclismo (% LTHR)",
    description: "7 zonas sobre la LTHR de bici (suele ser 5-10 lpm más baja que la de carrera).",
    basis: "lthr",
    zones: [
      b("Z1 Recuperación", null, 0.81),
      b("Z2 Aeróbico", 0.81, 0.9),
      b("Z3 Tempo", 0.9, 0.94),
      b("Z4 Subumbral", 0.94, 1.0),
      b("Z5a Supraumbral", 1.0, 1.03),
      b("Z5b Capacidad aeróbica", 1.03, 1.07),
      b("Z5c Anaeróbico", 1.07, null),
    ],
  },
  {
    id: "coggan_hr",
    kind: "hr",
    label: "Andrew Coggan (% LTHR)",
    description: "5 zonas de pulso de Coggan sobre la FC de umbral.",
    basis: "lthr",
    zones: [
      b("Z1 Recuperación", null, 0.69),
      b("Z2 Resistencia", 0.69, 0.84),
      b("Z3 Tempo", 0.84, 0.95),
      b("Z4 Umbral", 0.95, 1.06),
      b("Z5 VO2max", 1.06, null),
    ],
  },
  {
    id: "max_hr",
    kind: "hr",
    label: "% FC máxima",
    description: "5 zonas clásicas (50-100 % de la FC máxima). Necesita FC máx.",
    basis: "max_hr",
    zones: [
      b("Z1 Muy suave", 0.5, 0.6),
      b("Z2 Suave", 0.6, 0.7),
      b("Z3 Moderado", 0.7, 0.8),
      b("Z4 Intenso", 0.8, 0.9),
      b("Z5 Máximo", 0.9, 1.0),
    ],
  },
  {
    id: "karvonen",
    kind: "hr",
    label: "Karvonen (% FC de reserva)",
    description: "5 zonas sobre la reserva (FC máx − FC reposo) + FC reposo. Necesita FC máx y reposo.",
    basis: "hrr",
    zones: [
      b("Z1 Muy suave", 0.5, 0.6),
      b("Z2 Suave", 0.6, 0.7),
      b("Z3 Moderado", 0.7, 0.8),
      b("Z4 Intenso", 0.8, 0.9),
      b("Z5 Máximo", 0.9, 1.0),
    ],
  },
  // --- Potencia -----------------------------------------------------------
  {
    id: "coggan",
    kind: "power",
    label: "Andrew Coggan (% FTP)",
    description: "Los 7 niveles clásicos de entrenamiento con potencia.",
    basis: "threshold",
    zones: [
      b("Z1 Recuperación activa", null, 0.56),
      b("Z2 Resistencia", 0.56, 0.76),
      b("Z3 Tempo", 0.76, 0.91),
      b("Z4 Umbral", 0.91, 1.06),
      b("Z5 VO2max", 1.06, 1.21),
      b("Z6 Capacidad anaeróbica", 1.21, 1.51),
      b("Z7 Neuromuscular", 1.51, null),
    ],
  },
  {
    id: "stryd",
    kind: "power",
    label: "Stryd (% CP)",
    description: "5 zonas de potencia de carrera de Stryd sobre la potencia crítica (CP).",
    basis: "threshold",
    zones: [
      b("Z1 Easy", 0.65, 0.8),
      b("Z2 Moderate", 0.8, 0.9),
      b("Z3 Threshold", 0.9, 1.0),
      b("Z4 Interval", 1.0, 1.15),
      b("Z5 Repetition", 1.15, 1.3),
    ],
  },
  {
    id: "polarized",
    kind: "power",
    label: "Polarizado · 3 zonas (% umbral)",
    description: "Modelo de 3 zonas (Seiler) aproximado sobre el umbral: suave, umbral y alta intensidad.",
    basis: "threshold",
    zones: [b("Z1 Suave", null, 0.76), b("Z2 Umbral", 0.76, 1.06), b("Z3 Alta intensidad", 1.06, null)],
  },
  // --- Ritmo --------------------------------------------------------------
  {
    id: "friel_pace",
    kind: "pace",
    label: "Joe Friel · carrera (% ritmo umbral)",
    description: "7 zonas como % del tiempo por km a ritmo umbral (más % = más lento).",
    basis: "pace_pct",
    zones: [
      b("Z1 Recuperación", 1.29, null),
      b("Z2 Aeróbico", 1.14, 1.29),
      b("Z3 Tempo", 1.06, 1.14),
      b("Z4 Subumbral", 1.01, 1.06),
      b("Z5a Supraumbral", 0.97, 1.01),
      b("Z5b Capacidad aeróbica", 0.9, 0.97),
      b("Z5c Anaeróbico", null, 0.9),
    ],
  },
  {
    id: "daniels",
    kind: "pace",
    label: "Jack Daniels · VDOT (% ritmo umbral T)",
    description:
      "Ritmos de entrenamiento de Daniels (E, M, T, I, R) como % del ritmo umbral T. Con el ritmo umbral automático «Ritmo T de Daniels» salen del VDOT de tus mejores tiempos.",
    basis: "pace_pct",
    zones: [
      b("Z1 Recuperación", 1.375, null),
      b("Z2 Fácil (E)", 1.15, 1.375),
      b("Z3 Maratón (M)", 1.04, 1.15),
      b("Z4 Umbral (T)", 0.965, 1.04),
      b("Z5 Intervalos (I)", 0.89, 0.965),
      b("Z6 Repeticiones (R)", null, 0.89),
    ],
  },
  {
    id: "css",
    kind: "pace",
    label: "Natación · CSS (s/100 m sobre la CSS)",
    description: "5 zonas en segundos por 100 m respecto a la velocidad crítica de nado.",
    basis: "css_offset",
    zones: [
      b("Z1 Recuperación", 10, null),
      b("Z2 Aeróbico", 5, 10),
      b("Z3 Tempo", 2, 5),
      b("Z4 Umbral (CSS)", -1, 2),
      b("Z5 VO2max", null, -1),
    ],
  },
];

/** Base de las zonas personalizadas de cada tipo. */
export const CUSTOM_BASIS: Record<ZoneKind, ZoneBasis> = { hr: "lthr", power: "threshold", pace: "pace_pct" };

export function zoneModel(id: string): ZoneModel | undefined {
  return ZONE_MODELS.find((m) => m.id === id);
}

export function modelsFor(kind: ZoneKind): ZoneModel[] {
  return ZONE_MODELS.filter((m) => m.kind === kind);
}

/** Modelo que se propone al añadir una disciplina. */
export function defaultMethod(kind: ZoneKind, sport: Sport | "default"): string {
  const fam = sport === "default" ? "run" : thresholdFamily(sport);
  if (kind === "hr") return fam === "bike" ? "friel_bike" : "friel_run";
  if (kind === "power") return sport === "run" || sport === "walk" || sport === "hike" ? "stryd" : "coggan";
  return sport === "swim" ? "css" : "friel_pace";
}

// ---------------------------------------------------------------------------
// Configuración guardada
// ---------------------------------------------------------------------------

export const ZoneSport = z.union([z.literal("default"), Sport]);
export type ZoneSport = z.infer<typeof ZoneSport>;

const method = z.string().min(1).max(40);
const pos = z.number().positive();

const base = {
  sport: ZoneSport,
  /** Id de `ZONE_MODELS` o "custom" (con `custom`). */
  method,
  custom: z.array(ZoneBand).min(1).max(10).nullish(),
};

/** FC: en «default» los valores salen del perfil; en una disciplina, los suyos. */
export const HrZoneSet = z.object({ ...base, lthr: pos.nullish(), maxHr: pos.nullish(), restHr: pos.nullish() });
/** Potencia: `threshold` = FTP / CP en vatios. */
export const PowerZoneSet = z.object({ ...base, threshold: pos.nullish() });
/** Ritmo: `threshold` en s/km, o s/100 m (CSS) en natación. */
export const PaceZoneSet = z.object({ ...base, threshold: pos.nullish() });
export type HrZoneSet = z.infer<typeof HrZoneSet>;
export type PowerZoneSet = z.infer<typeof PowerZoneSet>;
export type PaceZoneSet = z.infer<typeof PaceZoneSet>;
export type AnyZoneSet = HrZoneSet | PowerZoneSet | PaceZoneSet;

function validSets(kind: ZoneKind) {
  return (sets: AnyZoneSet[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    sets.forEach((s, i) => {
      if (seen.has(s.sport)) ctx.addIssue({ code: "custom", message: `Disciplina repetida: ${s.sport}`, path: [i, "sport"] });
      seen.add(s.sport);
      if (s.method === "custom") {
        if (!s.custom?.length) ctx.addIssue({ code: "custom", message: "Faltan las zonas personalizadas", path: [i, "custom"] });
      } else if (zoneModel(s.method)?.kind !== kind) {
        ctx.addIssue({ code: "custom", message: `Modelo de zonas desconocido: ${s.method}`, path: [i, "method"] });
      }
    });
  };
}

export const ZoneSettings = z.object({
  hr: z.array(HrZoneSet).max(14).default([]).superRefine(validSets("hr")),
  power: z.array(PowerZoneSet).max(14).default([]).superRefine(validSets("power")),
  pace: z.array(PaceZoneSet).max(14).default([]).superRefine(validSets("pace")),
});
export type ZoneSettings = z.infer<typeof ZoneSettings>;

// ---------------------------------------------------------------------------
// Resolución de umbrales por deporte
// ---------------------------------------------------------------------------

/** Umbrales base (perfil) que entran en la resolución. */
export interface BaseThresholds {
  ftp?: number | null;
  lthr?: number | null;
  maxHr?: number | null;
  restHr?: number | null;
  thresholdPace?: number | null;
  css?: number | null;
}

/** Disciplina que aplica a un deporte: la suya o la del deporte principal de su familia. */
export function findSet<T extends AnyZoneSet>(sets: readonly T[] | undefined, sport: Sport): T | undefined {
  if (!sets) return undefined;
  const exact = sets.find((s) => s.sport === sport);
  if (exact) return exact;
  const fam = thresholdFamily(sport);
  return fam === "bike" || fam === "run" ? sets.find((s) => s.sport === fam) : undefined;
}

function defaultSet<T extends AnyZoneSet>(sets: readonly T[] | undefined): T | undefined {
  return sets?.find((s) => s.sport === "default");
}

/**
 * Umbrales efectivos de un deporte. La potencia por defecto (FTP) solo vale para
 * ciclismo: correr, remar o nadar con potencia exige su propia disciplina.
 */
export function resolveThresholds(t: BaseThresholds, zones: ZoneSettings | null | undefined, sport: Sport): Required<BaseThresholds> {
  const fam = thresholdFamily(sport);
  const hr = findSet(zones?.hr, sport);
  const power = findSet(zones?.power, sport);
  const pace = findSet(zones?.pace, sport);
  return {
    ftp: power?.threshold ?? (fam === "bike" ? (t.ftp ?? null) : null),
    lthr: hr?.lthr ?? t.lthr ?? null,
    maxHr: hr?.maxHr ?? t.maxHr ?? null,
    restHr: hr?.restHr ?? t.restHr ?? null,
    thresholdPace: fam === "run" ? (pace?.threshold ?? t.thresholdPace ?? null) : null,
    css: fam === "swim" ? (pace?.threshold ?? t.css ?? null) : null,
  };
}

/** Bandas (en fracciones de su base) que usa un tipo de zona en un deporte. */
export function zoneBandsFor(kind: ZoneKind, zones: ZoneSettings | null | undefined, sport: Sport | "default"): { basis: ZoneBasis; bands: ZoneBand[]; method: string } {
  const sets = zones?.[kind] as AnyZoneSet[] | undefined;
  const set = (sport === "default" ? undefined : findSet(sets, sport)) ?? defaultSet(sets);
  // El modelo por defecto de ritmo (Friel) no sirve en natación.
  let id = set?.method ?? defaultMethod(kind, sport);
  if (kind === "pace" && sport === "swim" && set?.sport === "default") id = "css";
  if (id === "custom" && set?.custom?.length) return { basis: CUSTOM_BASIS[kind], bands: set.custom, method: "custom" };
  const m = zoneModel(id) ?? zoneModel(defaultMethod(kind, sport))!;
  return { basis: m.basis, bands: m.zones, method: m.id };
}

export interface ComputedZone {
  name: string;
  /** Límites en la unidad del tipo (lpm, W, s/km o s/100 m); null = abierto. */
  min: number | null;
  max: number | null;
}

export type ZoneUnit = "bpm" | "W" | "s/km" | "s/100m";

/**
 * Zonas absolutas a partir de las bandas y los umbrales. En ritmo, `min` es el ritmo
 * más rápido (menos segundos). Devuelve null si falta el umbral necesario.
 */
export function computeZones(
  basis: ZoneBasis,
  bands: readonly ZoneBand[],
  t: { threshold?: number | null; lthr?: number | null; maxHr?: number | null; restHr?: number | null },
): ComputedZone[] | null {
  const conv = ((): ((f: number) => number) | null => {
    switch (basis) {
      case "lthr":
        return t.lthr ? (f) => f * t.lthr! : null;
      case "max_hr":
        return t.maxHr ? (f) => f * t.maxHr! : null;
      case "hrr":
        return t.maxHr && t.restHr ? (f) => t.restHr! + f * (t.maxHr! - t.restHr!) : null;
      case "threshold":
      case "pace_pct":
        return t.threshold ? (f) => f * t.threshold! : null;
      case "css_offset":
        return t.threshold ? (f) => t.threshold! + f : null;
    }
  })();
  if (!conv) return null;
  const r = (v: number | null) => (v == null ? null : Math.round(conv(v)));
  return bands.map((z) => ({ name: z.name, min: r(z.low), max: r(z.high) }));
}

/**
 * IF aproximado del centro de la zona `n` (1 = primera) del tipo indicado, para estimar
 * el TSS de pasos con objetivo «zona». Null si no se puede saber.
 */
export function zoneIntensity(
  kind: ZoneKind,
  n: number,
  zones: ZoneSettings | null | undefined,
  sport: Sport,
  t: { lthr?: number | null; maxHr?: number | null; restHr?: number | null; css?: number | null },
): number | null {
  const { basis, bands } = zoneBandsFor(kind, zones, sport);
  const band = bands[Math.max(0, Math.min(bands.length - 1, Math.round(n) - 1))];
  if (!band) return null;
  const mid =
    band.low != null && band.high != null
      ? (band.low + band.high) / 2
      : band.low == null
        ? band.high! * (basis === "pace_pct" ? 0.95 : basis === "css_offset" ? 1 : 0.85) - (basis === "css_offset" ? 3 : 0)
        : band.low * (basis === "pace_pct" ? 1.08 : basis === "css_offset" ? 1 : 1.1) + (basis === "css_offset" ? 4 : 0);
  switch (basis) {
    case "lthr":
    case "threshold":
      return mid;
    case "pace_pct":
      return mid > 0 ? 1 / mid : null;
    case "max_hr":
      return t.maxHr && t.lthr ? (mid * t.maxHr) / t.lthr : mid / 0.9;
    case "hrr":
      return t.maxHr && t.restHr && t.lthr ? (t.restHr + mid * (t.maxHr - t.restHr)) / t.lthr : null;
    case "css_offset":
      return t.css ? t.css / (t.css + mid) : null;
  }
}

// ---------------------------------------------------------------------------
// Fórmulas para estimar umbrales a partir de tests
// ---------------------------------------------------------------------------

/** Modelo de potencia crítica de 2 parámetros (trabajo = CP·t + W'). */
export function criticalPower(p1: number, t1S: number, p2: number, t2S: number): { cp: number; wPrime: number } | null {
  if (t2S <= t1S || p1 <= p2) return null;
  const cp = (p2 * t2S - p1 * t1S) / (t2S - t1S);
  const wPrime = (p1 - cp) * t1S;
  return cp > 0 ? { cp, wPrime } : null;
}

export interface ThresholdFormula {
  id: string;
  kind: ZoneKind;
  /** Qué umbral sale: ftp/cp (W), lthr/maxHr (lpm), pace (s/km), css (s/100 m). */
  target: "power" | "lthr" | "maxHr" | "pace" | "css";
  label: string;
  description: string;
  inputs: { key: string; label: string; unit: "W" | "bpm" | "s" | "m" | "años" | "s/km" }[];
  compute: (v: Record<string, number>) => number | null;
}

const ok = (n: number) => (Number.isFinite(n) && n > 0 ? n : null);

export const THRESHOLD_FORMULAS: readonly ThresholdFormula[] = [
  // Potencia
  {
    id: "ftp_20",
    kind: "power",
    target: "power",
    label: "Test de 20 min (95 %)",
    description: "FTP = 95 % de la potencia media de un esfuerzo máximo de 20 minutos (Coggan).",
    inputs: [{ key: "p", label: "Potencia media 20 min", unit: "W" }],
    compute: ({ p }) => ok(p! * 0.95),
  },
  {
    id: "ftp_ramp",
    kind: "power",
    target: "power",
    label: "Test de rampa (75 %)",
    description: "FTP = 75 % de la mejor potencia de 1 minuto en una rampa (+20-25 W/min hasta el fallo).",
    inputs: [{ key: "p", label: "Mejor minuto", unit: "W" }],
    compute: ({ p }) => ok(p! * 0.75),
  },
  {
    id: "ftp_8",
    kind: "power",
    target: "power",
    label: "Test 2 × 8 min (90 %)",
    description: "FTP = 90 % de la media de los dos esfuerzos de 8 minutos (Carmichael).",
    inputs: [{ key: "p", label: "Media de los 8 min", unit: "W" }],
    compute: ({ p }) => ok(p! * 0.9),
  },
  {
    id: "ftp_60",
    kind: "power",
    target: "power",
    label: "Esfuerzo de 60 min",
    description: "FTP = potencia media de una hora a tope (definición original).",
    inputs: [{ key: "p", label: "Potencia media 60 min", unit: "W" }],
    compute: ({ p }) => ok(p!),
  },
  {
    id: "cp_3_12",
    kind: "power",
    target: "power",
    label: "Potencia crítica 3 + 12 min",
    description: "CP por el modelo de 2 parámetros con dos esfuerzos máximos de 3 y 12 minutos.",
    inputs: [
      { key: "p1", label: "Potencia media 3 min", unit: "W" },
      { key: "p2", label: "Potencia media 12 min", unit: "W" },
    ],
    compute: ({ p1, p2 }) => criticalPower(p1!, 180, p2!, 720)?.cp ?? null,
  },
  {
    id: "stryd_3_9",
    kind: "power",
    target: "power",
    label: "Stryd · test 3/9 min (CP)",
    description: "Potencia crítica de carrera de Stryd: 3 min y 9 min a tope (30 min de descanso entre medias), modelo de 2 parámetros.",
    inputs: [
      { key: "p1", label: "Potencia media 3 min", unit: "W" },
      { key: "p2", label: "Potencia media 9 min", unit: "W" },
    ],
    compute: ({ p1, p2 }) => criticalPower(p1!, 180, p2!, 540)?.cp ?? null,
  },
  // FC
  {
    id: "lthr_run_30",
    kind: "hr",
    target: "lthr",
    label: "Carrera · test de 30 min (Friel)",
    description: "LTHR = FC media de los últimos 20 minutos de 30 minutos a tope en solitario.",
    inputs: [{ key: "hr", label: "FC media últimos 20 min", unit: "bpm" }],
    compute: ({ hr }) => ok(hr!),
  },
  {
    id: "lthr_bike_20",
    kind: "hr",
    target: "lthr",
    label: "Ciclismo · test de 20 min (95 %)",
    description: "LTHR de bici = 95 % de la FC media de un test de 20 minutos.",
    inputs: [{ key: "hr", label: "FC media 20 min", unit: "bpm" }],
    compute: ({ hr }) => ok(hr! * 0.95),
  },
  {
    id: "max_tanaka",
    kind: "hr",
    target: "maxHr",
    label: "FC máx · Tanaka (208 − 0,7 × edad)",
    description: "Estimación por edad; menos fiable que una medición real.",
    inputs: [{ key: "age", label: "Edad", unit: "años" }],
    compute: ({ age }) => ok(208 - 0.7 * age!),
  },
  {
    id: "max_fox",
    kind: "hr",
    target: "maxHr",
    label: "FC máx · Fox (220 − edad)",
    description: "La fórmula clásica; puede errar ±10-12 lpm.",
    inputs: [{ key: "age", label: "Edad", unit: "años" }],
    compute: ({ age }) => ok(220 - age!),
  },
  // Ritmo
  {
    id: "pace_30",
    kind: "pace",
    target: "pace",
    label: "Carrera · test de 30 min",
    description: "Ritmo umbral = ritmo medio de 30 minutos a tope (Friel).",
    inputs: [{ key: "pace", label: "Ritmo medio", unit: "s/km" }],
    compute: ({ pace }) => ok(pace!),
  },
  {
    id: "pace_riegel",
    kind: "pace",
    target: "pace",
    label: "A partir de una carrera (Riegel)",
    description: "Proyecta una marca a la distancia que correrías en 60 minutos (T₂ = T₁ · (D₂/D₁)^1,06).",
    inputs: [
      { key: "d", label: "Distancia", unit: "m" },
      { key: "t", label: "Tiempo", unit: "s" },
    ],
    compute: ({ d, t }) => {
      if (!d || !t) return null;
      const d60 = d * (3600 / t) ** (1 / 1.06);
      return ok((3600 / d60) * 1000);
    },
  },
  {
    id: "css_400_200",
    kind: "pace",
    target: "css",
    label: "Natación · CSS (400 m y 200 m)",
    description: "CSS = (T400 − T200) / 2, en segundos por 100 m.",
    inputs: [
      { key: "t400", label: "Tiempo 400 m", unit: "s" },
      { key: "t200", label: "Tiempo 200 m", unit: "s" },
    ],
    compute: ({ t400, t200 }) => (t400! > t200! ? ok((t400! - t200!) / 2) : null),
  },
];
