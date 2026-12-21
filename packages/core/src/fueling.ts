import { z } from "zod";
import type { Sport } from "./sports.js";

/**
 * Plan de avituallamiento para una carrera o un entreno largo: hidratos, líquido y sodio por
 * hora (propuestos según la duración y el calor) y un plan minuto a minuto con los productos
 * del atleta. Son pautas generales de deporte de resistencia, no consejo médico.
 */

export const FuelProductKind = z.enum(["gel", "drink", "bar", "chew", "other"]);
export type FuelProductKind = z.infer<typeof FuelProductKind>;

/** Producto propio: gel, bebida (por bidón o vaso), barrita… */
export const FuelProduct = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(80),
  kind: FuelProductKind,
  /** Hidratos por unidad (g). */
  carbsG: z.number().min(0).max(200),
  /** Sodio por unidad (mg). */
  sodiumMg: z.number().min(0).max(3000).default(0),
  /** Líquido por unidad (ml), para bebidas. */
  fluidMl: z.number().min(0).max(1500).default(0),
  caffeineMg: z.number().min(0).max(400).default(0),
});
export type FuelProduct = z.infer<typeof FuelProduct>;
export const FuelProducts = z.array(FuelProduct).max(30);

/** Productos de ejemplo mientras el atleta no tenga los suyos. */
export const DEFAULT_FUEL_PRODUCTS: FuelProduct[] = [
  { id: "gel", name: "Gel", kind: "gel", carbsG: 25, sodiumMg: 50, fluidMl: 0, caffeineMg: 0 },
  { id: "gel-cafe", name: "Gel con cafeína", kind: "gel", carbsG: 25, sodiumMg: 50, fluidMl: 0, caffeineMg: 75 },
  { id: "iso", name: "Isotónica 500 ml", kind: "drink", carbsG: 30, sodiumMg: 300, fluidMl: 500, caffeineMg: 0 },
];

/** Tramo de la prueba (en triatlón, uno por segmento). */
export const FuelSegment = z.object({
  sport: z.enum(["swim", "bike", "run", "other"]),
  durationS: z.number().positive().max(24 * 3600),
  /** Hidratos por hora en este tramo (si no, los del plan). */
  carbsPerHour: z.number().min(0).max(150).nullish(),
});
export type FuelSegment = z.infer<typeof FuelSegment>;

/** Ajustes del plan (lo que guarda el evento). */
export const FuelingSettings = z.object({
  segments: z.array(FuelSegment).min(1).max(5),
  carbsPerHour: z.number().min(0).max(150),
  fluidMlPerHour: z.number().min(0).max(1500),
  sodiumMgPerHour: z.number().min(0).max(2000),
  /** Productos a usar (ids de los del atleta). Vacío: todos. */
  productIds: z.array(z.string()).max(10).default([]),
  /** Cada cuántos minutos se toma algo. */
  intervalMin: z.number().int().min(10).max(45).default(20),
  /** Avituallamientos de la organización (cada cuántos km) en carrera a pie, si los hay. */
  notes: z.string().max(2000).nullish(),
});
export type FuelingSettings = z.input<typeof FuelingSettings>;

export interface FuelTargets {
  carbsPerHour: number;
  fluidMlPerHour: number;
  sodiumMgPerHour: number;
}

/**
 * Pautas por hora según la duración y la temperatura: hidratos 0 (< 1 h), 30 (1–1,5 h),
 * 60 (1,5–2,5 h) y 75–90 (más largo; más en bici, que se tolera mejor); líquido 500 ml/h ±
 * según el calor; sodio 500 mg/h (700 con calor).
 */
export function suggestFueling(durationS: number, sport: Sport | FuelSegment["sport"], tempC?: number | null): FuelTargets {
  const h = durationS / 3600;
  const bike = sport === "bike" || sport === "mtb";
  const carbsPerHour = h < 1 ? 0 : h < 1.5 ? 30 : h < 2.5 ? 60 : bike ? 90 : 75;
  const t = tempC ?? 18;
  const fluidMlPerHour = Math.round((500 + (t >= 27 ? 250 : t >= 20 ? 150 : t < 10 ? -100 : 0)) / 50) * 50;
  const sodiumMgPerHour = t >= 25 ? 700 : 500;
  return { carbsPerHour, fluidMlPerHour, sodiumMgPerHour };
}

/** Segmentos por defecto de una prueba: en triatlón, natación, bici y carrera con su reparto típico. */
export function defaultSegments(totalS: number, sport: Sport | null | undefined, subtype?: string | null): FuelSegment[] {
  if (sport === "brick" || /tri|duat/i.test(subtype ?? "")) {
    if (/duat/i.test(subtype ?? "")) return [{ sport: "run", durationS: totalS * 0.25 }, { sport: "bike", durationS: totalS * 0.55 }, { sport: "run", durationS: totalS * 0.2 }];
    return [{ sport: "swim", durationS: totalS * 0.12 }, { sport: "bike", durationS: totalS * 0.53 }, { sport: "run", durationS: totalS * 0.35 }];
  }
  return [{ sport: sport === "bike" || sport === "mtb" ? "bike" : sport === "run" ? "run" : "other", durationS: totalS }];
}

export interface FuelItem {
  /** Segundos desde la salida (negativo: antes). */
  atS: number;
  segment: FuelSegment["sport"];
  text: string;
  carbsG: number;
  fluidMl: number;
  sodiumMg: number;
}

export interface FuelingPlan {
  items: FuelItem[];
  totals: { carbsG: number; fluidMl: number; sodiumMg: number; caffeineMg: number; durationS: number };
  /** Lo que hay que llevar: producto y unidades. */
  carry: { name: string; count: number }[];
}

/**
 * Plan minuto a minuto. En cada toma se cubre el líquido con la bebida (en bici, si hay) o
 * agua, y los hidratos que falten con geles, barritas o gominolas (en carrera a pie, solo
 * geles y gominolas, con agua de los avituallamientos).
 * La cafeína, a partir de la mitad de la prueba. En natación no se toma nada.
 */
export function buildFuelingPlan(input: FuelingSettings, allProducts: readonly FuelProduct[]): FuelingPlan {
  const s = FuelingSettings.parse(input);
  const products = (s.productIds.length ? allProducts.filter((p) => s.productIds.includes(p.id)) : allProducts).filter((p) => p.carbsG > 0 || p.fluidMl > 0);
  const drink = products.find((p) => p.kind === "drink" && p.fluidMl > 0) ?? null;
  const solids = products.filter((p) => p.kind !== "drink" && p.carbsG > 0 && !p.caffeineMg);
  const caffeine = products.find((p) => p.kind !== "drink" && p.caffeineMg > 0) ?? null;
  const total = s.segments.reduce((n, x) => n + x.durationS, 0);
  const items: FuelItem[] = [];
  const count = new Map<string, number>();
  const take = (p: FuelProduct) => count.set(p.name, (count.get(p.name) ?? 0) + 1);

  // Antes de salir: un gel si la prueba pasa de 75'.
  const firstSolid = solids.find((p) => p.kind === "gel") ?? solids[0] ?? caffeine;
  if (total > 75 * 60 && firstSolid && s.carbsPerHour > 0) {
    take(firstSolid);
    items.push({ atS: -15 * 60, segment: s.segments[0]!.sport, text: `${firstSolid.name} (${firstSolid.carbsG} g)`, carbsG: firstSolid.carbsG, fluidMl: 0, sodiumMg: firstSolid.sodiumMg });
  }

  const step = s.intervalMin * 60;
  let start = 0;
  let carbDebt = 0;
  let sodiumDebt = 0;
  for (const seg of s.segments) {
    const end = start + seg.durationS;
    if (seg.sport !== "swim") {
      const slotCarbs = ((seg.carbsPerHour ?? s.carbsPerHour) * step) / 3600;
      const slotFluid = (s.fluidMlPerHour * step) / 3600;
      const slotSodium = (s.sodiumMgPerHour * step) / 3600;
      // Primera toma a los `step` del inicio del tramo; la última, no en los 10' finales de la prueba.
      for (let t = start + step; t <= end && t <= total - 10 * 60; t += step) {
        const parts: string[] = [];
        let carbs = 0;
        let fluid = 0;
        let sodium = 0;
        carbDebt += slotCarbs;
        sodiumDebt += slotSodium;
        // Corriendo se bebe agua de los avituallamientos; la bebida propia, en bici.
        const useDrink = drink && seg.sport !== "run";
        if (useDrink && slotFluid > 0) {
          const ml = Math.round(slotFluid / 10) * 10;
          const k = ml / drink.fluidMl;
          carbs += drink.carbsG * k;
          sodium += drink.sodiumMg * k;
          fluid += ml;
          parts.push(`${ml} ml de ${drink.name.replace(/\s*\d+\s*ml/i, "").trim().toLowerCase()}`);
          count.set(`${drink.name} (bidones)`, (count.get(`${drink.name} (bidones)`) ?? 0) + k);
        }
        carbDebt -= carbs;
        const useCaffeine = caffeine && t >= total / 2 && !items.some((x) => x.text.startsWith(caffeine.name) && x.atS > 0);
        const pool = (seg.sport === "run" ? solids.filter((p) => p.kind === "gel" || p.kind === "chew") : solids).sort((a, b) => b.carbsG - a.carbsG);
        const solid = useCaffeine ? caffeine : pool.find((p) => p.carbsG <= carbDebt * 1.25) ?? (carbDebt >= (pool.at(-1)?.carbsG ?? Infinity) * 0.8 ? pool.at(-1) : undefined);
        if (solid && carbDebt >= solid.carbsG * 0.6) {
          take(solid);
          carbs += solid.carbsG;
          sodium += solid.sodiumMg;
          carbDebt -= solid.carbsG;
          parts.unshift(`${solid.name} (${solid.carbsG} g)`);
        }
        if (!useDrink && slotFluid > 0) {
          const ml = Math.round(slotFluid / 10) * 10;
          fluid += ml;
          parts.push(`${ml} ml de agua`);
        }
        sodiumDebt -= sodium;
        if (sodiumDebt >= 250) {
          parts.push("sal");
          count.set("Cápsulas de sal", (count.get("Cápsulas de sal") ?? 0) + 1);
          sodium += sodiumDebt;
          sodiumDebt = 0;
        }
        if (parts.length) items.push({ atS: t, segment: seg.sport, text: parts.join(" + "), carbsG: Math.round(carbs), fluidMl: Math.round(fluid), sodiumMg: Math.round(sodium) });
      }
    }
    start = end;
  }

  const sum = (k: "carbsG" | "fluidMl" | "sodiumMg") => Math.round(items.reduce((n, x) => n + x[k], 0));
  return {
    items,
    totals: {
      carbsG: sum("carbsG"),
      fluidMl: sum("fluidMl"),
      sodiumMg: sum("sodiumMg"),
      caffeineMg: items.reduce((n, x) => n + (caffeine && x.text.startsWith(caffeine.name) ? caffeine.caffeineMg : 0), 0),
      durationS: total,
    },
    carry: [...count].map(([name, n]) => ({ name, count: Math.ceil(n * 10) / 10 })).map((c) => ({ ...c, count: c.name.endsWith("(bidones)") ? Math.ceil(c.count) : c.count })),
  };
}

/** Tiempo objetivo escrito en el texto («3:15», «sub 3h15», «1h45'»), en segundos. */
export function parseGoalTime(text: string | null | undefined): number | null {
  const m = /(\d{1,2})\s*[:h]\s*(\d{2})(?:\s*[:']\s*(\d{2}))?/i.exec(text ?? "");
  if (!m) return null;
  const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
  return s >= 15 * 60 && s <= 24 * 3600 ? s : null;
}

/**
 * Duración prevista de una carrera: el objetivo si lleva un tiempo; si no, por la distancia
 * (a pie, con el ritmo umbral en s/km y un factor según lo larga que sea) o una típica.
 */
export function estimateEventDurationS(
  e: { sport?: Sport | null; subtype?: string | null; distanceM?: number | null; goal?: string | null },
  thresholdPaceSPerKm?: number | null,
): number {
  const goal = parseGoalTime(e.goal);
  if (goal) return goal;
  const km = (e.distanceM ?? 0) / 1000;
  if (e.sport === "run" && km > 0) {
    const pace = thresholdPaceSPerKm ?? 300;
    const f = km <= 6 ? 0.97 : km <= 12 ? 1.01 : km <= 22 ? 1.05 : km <= 43 ? 1.12 : 1.35;
    return Math.round(km * pace * f);
  }
  if (e.sport === "brick" || /tri|duat/i.test(e.subtype ?? "")) {
    if (km > 0) return km < 35 ? 80 * 60 : km < 70 ? 160 * 60 : km < 130 ? 330 * 60 : 660 * 60;
    return 160 * 60;
  }
  if ((e.sport === "bike" || e.sport === "mtb") && km > 0) return Math.round((km / 28) * 3600);
  return 2 * 3600;
}

/** Ajustes propuestos para una prueba (lo que sale la primera vez, antes de editarlo). */
export function suggestFuelingSettings(
  e: { sport?: Sport | null; subtype?: string | null; distanceM?: number | null; goal?: string | null },
  opts: { thresholdPace?: number | null; tempC?: number | null } = {},
): FuelingSettings & { segments: FuelSegment[] } {
  const total = estimateEventDurationS(e, opts.thresholdPace);
  const segs = defaultSegments(total, e.sport, e.subtype).map((x) => ({ ...x, durationS: Math.round(x.durationS / 60) * 60 }));
  const base = suggestFueling(total, e.sport ?? "run", opts.tempC);
  const multi = segs.length > 1;
  return {
    segments: segs.map((x) => (multi && x.sport !== "swim" ? { ...x, carbsPerHour: x.sport === "bike" ? Math.min(90, base.carbsPerHour + 10) : Math.max(0, base.carbsPerHour - 15) } : x)),
    ...base,
    productIds: [],
    intervalMin: 20,
  };
}

/** Resumen en una línea: «60 g/h de hidratos · 500 ml/h · lleva 4 × Gel, 2 × Isotónica». */
export function fuelingSummary(s: FuelingSettings, plan: FuelingPlan): string {
  const carry = plan.carry.map((c) => `${Number.isInteger(c.count) ? c.count : c.count.toFixed(1).replace(".", ",")} × ${c.name.replace(" (bidones)", "")}`);
  return [`${s.carbsPerHour} g/h de hidratos`, `${s.fluidMlPerHour} ml/h`, carry.length ? `lleva ${carry.join(", ")}` : null].filter(Boolean).join(" · ");
}
