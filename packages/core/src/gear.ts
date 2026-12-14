import { z } from "zod";
import type { Sport } from "./sports.js";

/**
 * Material: zapatillas (carrera, caminar, senderismo) y neumáticos (bici y BTT). Cada pieza
 * suma los km de las actividades en que se usa, más su distancia de inicio; con un máximo
 * (barra que se llena y puede pasarse: 750/700 km) y un aviso opcional a otra distancia.
 */

export const GearKind = z.enum(["shoes", "tyres"]);
export type GearKind = z.infer<typeof GearKind>;

export const GEAR_KIND_LABELS: Record<GearKind, string> = { shoes: "Zapatillas", tyres: "Neumáticos" };

/** Deportes en que se usa cada tipo de material. */
export const GEAR_SPORTS: Record<GearKind, readonly Sport[]> = {
  shoes: ["run", "walk", "hike"],
  tyres: ["bike", "mtb"],
};

/** Tipo de material de un deporte (null si no lleva). */
export function gearKindFor(sport: Sport): GearKind | null {
  if (GEAR_SPORTS.shoes.includes(sport)) return "shoes";
  if (GEAR_SPORTS.tyres.includes(sport)) return "tyres";
  return null;
}

export const SHOE_BRANDS = [
  "Adidas",
  "Altra",
  "ASICS",
  "Brooks",
  "Diadora",
  "Hoka",
  "Inov-8",
  "Joma",
  "Kiprun",
  "La Sportiva",
  "Merrell",
  "Mizuno",
  "New Balance",
  "Nike",
  "On",
  "Puma",
  "Reebok",
  "Salomon",
  "Saucony",
  "Scarpa",
  "Skechers",
  "Topo Athletic",
  "Under Armour",
  "Otra",
] as const;

export const TYRE_BRANDS = [
  "Bontrager",
  "Challenge",
  "Continental",
  "Goodyear",
  "Hutchinson",
  "IRC",
  "Kenda",
  "Maxxis",
  "Michelin",
  "Panaracer",
  "Pirelli",
  "Schwalbe",
  "Specialized",
  "Vittoria",
  "WTB",
  "Otra",
] as const;

export const GEAR_BRANDS: Record<GearKind, readonly string[]> = { shoes: SHOE_BRANDS, tyres: TYRE_BRANDS };

/** Valores por defecto: zapatillas 700 km; neumáticos 4000 km. */
export const GEAR_DEFAULT_MAX_KM: Record<GearKind, number> = { shoes: 700, tyres: 4000 };

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), "Fecha no válida");
const km = z.number().min(0).max(200_000);

export const GearInput = z.object({
  kind: GearKind,
  /**
   * Deporte predeterminado: las actividades nuevas de ese deporte llevan esta pieza (unas
   * zapatillas por deporte; los neumáticos pueden ser varios, p. ej. delantero y trasero).
   */
  defaultSport: z.enum(["run", "walk", "hike", "bike", "mtb"]).nullish(),
  brand: z.string().trim().max(80).nullish(),
  model: z.string().trim().max(120).nullish(),
  /** Nombre que se ve en las actividades (si falta, marca + modelo). */
  name: z.string().trim().max(120).nullish(),
  purchasedOn: isoDate.nullish(),
  /** Km que ya tenía al darlo de alta. */
  startKm: km.default(0),
  /** Km máximos (la barra se llena; se puede pasar). */
  maxKm: km.nullish(),
  /** Avisar al llegar a estos km (null = sin aviso). */
  notifyKm: km.nullish(),
});
export type GearInput = z.infer<typeof GearInput>;

export const GearPatch = GearInput.omit({ kind: true }).partial().extend({
  /** true = retirada (no se borra; pasa a «Retirado»); false = vuelve a uso. */
  retired: z.boolean().optional(),
});
export type GearPatch = z.infer<typeof GearPatch>;

/**
 * Poner una pieza en actividades ya hechas: las de su deporte (el predeterminado o, si no
 * tiene, todos los de su tipo) desde una fecha, que aún no lleven material de su tipo
 * (neumáticos: con menos de dos). `dryRun` solo cuenta.
 */
export const GearBackfill = z.object({
  from: isoDate,
  to: isoDate.optional(),
  dryRun: z.boolean().default(false),
});
export type GearBackfill = z.infer<typeof GearBackfill>;

/** Material de una actividad: los ids (vacío = ninguno). */
export const ActivityGearInput = z.object({ gearIds: z.array(z.string().uuid()).max(4) });

/** Nombre que se muestra: el puesto, o marca y modelo. */
export function gearLabel(g: { name?: string | null; brand?: string | null; model?: string | null; kind: GearKind }): string {
  return g.name?.trim() || [g.brand, g.model].filter((x) => x && x !== "Otra").join(" ") || GEAR_KIND_LABELS[g.kind];
}

/** Progreso hacia el máximo: fracción para la barra (tope 1) y si se ha pasado. */
export function gearProgress(totalKm: number, maxKm: number | null | undefined): { pct: number; over: boolean } | null {
  if (!maxKm || maxKm <= 0) return null;
  return { pct: Math.min(1, totalKm / maxKm), over: totalKm >= maxKm };
}
