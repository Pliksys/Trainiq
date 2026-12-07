import type { Sport } from "./sports.js";

/**
 * Tipos y subtipos de evento como en TrainingPeaks: el tipo es la disciplina (multideporte
 * se guarda como `brick`) y el subtipo concreta la prueba; si tiene distancia típica, la
 * rellena.
 */
export interface EventSubtype {
  id: string;
  label: string;
  distanceM?: number;
}

export interface EventKind {
  sport: Sport;
  label: string;
  subtypes: EventSubtype[];
}

export const EVENT_KINDS: EventKind[] = [
  {
    sport: "run",
    label: "Correr",
    subtypes: [
      { id: "5k", label: "5 km", distanceM: 5000 },
      { id: "10k", label: "10 km", distanceM: 10000 },
      { id: "half", label: "Media maratón", distanceM: 21097.5 },
      { id: "marathon", label: "Maratón", distanceM: 42195 },
      { id: "ultra", label: "Ultra" },
      { id: "trail", label: "Trail" },
      { id: "other", label: "Otro" },
    ],
  },
  {
    sport: "brick",
    label: "Multideporte",
    subtypes: [
      { id: "aquabike", label: "Aquabike" },
      { id: "aquathlon", label: "Aquatlón" },
      { id: "duathlon", label: "Duatlón" },
      { id: "triathlon", label: "Triatlón" },
      { id: "xterra", label: "Xterra" },
    ],
  },
  {
    sport: "bike",
    label: "Bicicleta",
    subtypes: [
      { id: "road", label: "Carretera" },
      { id: "gran_fondo", label: "Gran fondo" },
      { id: "time_trial", label: "Contrarreloj" },
      { id: "other", label: "Otro" },
    ],
  },
  { sport: "mtb", label: "Ciclismo de montaña (MTB)", subtypes: [] },
  {
    sport: "swim",
    label: "Nadar",
    subtypes: [
      { id: "open_water", label: "Aguas abiertas" },
      { id: "pool", label: "Piscina" },
    ],
  },
  { sport: "ski", label: "Esquí de fondo", subtypes: [] },
  { sport: "row", label: "Remo", subtypes: [] },
  { sport: "other", label: "Otro", subtypes: [] },
];

export function eventKind(sport: Sport | null | undefined): EventKind | undefined {
  return EVENT_KINDS.find((k) => k.sport === sport);
}

/** «Triatlón», «Media maratón»… (o el tipo si no hay subtipo). */
export function eventKindLabel(sport: Sport | null | undefined, subtype: string | null | undefined): string | null {
  const kind = eventKind(sport);
  if (!kind) return null;
  return kind.subtypes.find((s) => s.id === subtype)?.label ?? kind.label;
}

/** Días entre dos fechas YYYY-MM-DD (b − a). */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** «13 días hasta el evento», «Mañana», «Hoy», «Hace 3 días». */
export function eventCountdown(date: string, today: string): string {
  const n = daysBetween(today, date);
  if (n === 0) return "Hoy";
  if (n === 1) return "Mañana";
  if (n > 1) return `${n} días hasta el evento`;
  return n === -1 ? "Ayer" : `Hace ${-n} días`;
}
