import { z } from "zod";

/** Deportes soportados. `other` cubre lo que no encaja (yoga, escalada, etc.). */
export const SPORTS = [
  "run",
  "bike",
  "swim",
  "strength",
  "walk",
  "hike",
  "row",
  "ski",
  "mtb",
  "brick",
  "mobility",
  "other",
] as const;

export const Sport = z.enum(SPORTS);
export type Sport = z.infer<typeof Sport>;

export const SPORT_LABELS: Record<Sport, string> = {
  run: "Carrera",
  bike: "Ciclismo",
  swim: "Natación",
  strength: "Fuerza",
  walk: "Caminar",
  hike: "Senderismo",
  row: "Remo",
  ski: "Esquí",
  mtb: "BTT",
  brick: "Transición",
  mobility: "Movilidad",
  other: "Otro",
};

/** Deportes cuyo entreno se construye con pasos (tiempo/distancia + objetivo). */
export const ENDURANCE_SPORTS: readonly Sport[] = [
  "run",
  "bike",
  "swim",
  "walk",
  "hike",
  "row",
  "ski",
  "mtb",
  "brick",
  "other",
];

export function isEndurance(sport: Sport): boolean {
  return ENDURANCE_SPORTS.includes(sport);
}

/** Familia de umbrales que usa cada deporte para el TSS. */
export function thresholdFamily(sport: Sport): "bike" | "run" | "swim" | "none" {
  switch (sport) {
    case "bike":
    case "mtb":
      return "bike";
    case "run":
    case "walk":
    case "hike":
      return "run";
    case "swim":
      return "swim";
    default:
      return "none";
  }
}

/**
 * Ciclismo virtual: en rodillo o bici estática, con MapRide, Zwift, Rouvy u otra app. Es el
 * mismo deporte (umbrales, zonas y carga del ciclismo), pero no gasta neumáticos.
 */
const VIRTUAL_TITLE = /virtual|rodillo|indoor|en sala|zwift|mapride|rouvy|mywhoosh|trainerroad|bkool|fulgaz/i;

/** ¿Suena el título a bici virtual? (Garmin las llama «Ciclismo virtual» y «Ciclismo en sala».) */
export const looksVirtual = (title: string | null | undefined): boolean => VIRTUAL_TITLE.test(title ?? "");

export function isVirtualRide(a: { sport: Sport; virtual?: boolean | null }): boolean {
  return !!a.virtual && thresholdFamily(a.sport) === "bike";
}

/** Deporte de una actividad como se muestra: «Ciclismo virtual» aparte del de calle. */
export function activityLabel(a: { sport: Sport; virtual?: boolean | null }): string {
  return isVirtualRide(a) ? "Ciclismo virtual" : SPORT_LABELS[a.sport];
}
