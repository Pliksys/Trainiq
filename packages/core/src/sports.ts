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
