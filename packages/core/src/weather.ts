import { z } from "zod";
import { looksVirtual, type Sport } from "./sports.js";

/**
 * Tiempo para el entreno de hoy y las carreras próximas (previsión de Open-Meteo): tipos,
 * descripción de los códigos WMO y consejos («lluvia por la tarde: mejor por la mañana»).
 */

/** Localidad para el tiempo (solo la ciudad: no se guarda la ubicación del móvil). */
export const WeatherPlace = z.object({
  name: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});
export type WeatherPlace = z.infer<typeof WeatherPlace>;

export interface WeatherHour {
  /** Hora local (0–23). */
  hour: number;
  tempC: number;
  /** Probabilidad de lluvia 0–100. */
  precipProb: number;
  precipMm: number;
  windKmh: number;
  gustKmh: number | null;
  /** Grados de donde viene el viento. */
  windDir: number;
  code: number;
}

export interface WeatherDay {
  date: string;
  place: string;
  minC: number;
  maxC: number;
  precipProbMax: number;
  windMaxKmh: number;
  code: number;
  /** Horas de 6 a 22 (vacío si la previsión del día es solo diaria). */
  hours: WeatherHour[];
}

export type WeatherIcon = "sun" | "partly" | "cloud" | "fog" | "rain" | "snow" | "storm";

/** Descripción y tipo de icono de un código WMO de Open-Meteo. */
export function weatherCode(code: number): { label: string; icon: WeatherIcon } {
  if (code === 0) return { label: "Despejado", icon: "sun" };
  if (code <= 2) return { label: "Poco nuboso", icon: "partly" };
  if (code === 3) return { label: "Nublado", icon: "cloud" };
  if (code === 45 || code === 48) return { label: "Niebla", icon: "fog" };
  if (code >= 51 && code <= 57) return { label: "Llovizna", icon: "rain" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: "Lluvia", icon: "rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: "Nieve", icon: "snow" };
  if (code >= 95) return { label: "Tormenta", icon: "storm" };
  return { label: "Nublado", icon: "cloud" };
}

const DIRS = ["norte", "nordeste", "este", "sudeste", "sur", "sudoeste", "oeste", "noroeste"];
/** «del norte», «del sudoeste»… */
export function windFrom(deg: number): string {
  return `del ${DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]}`;
}

/** Entrenos que no dependen del tiempo: fuerza, movilidad, natación (piscina) y rodillo. */
export function isIndoor(sport: Sport, title?: string | null): boolean {
  if (sport === "strength" || sport === "mobility") return true;
  if (sport === "swim") return !/aguas abiertas|open water|\bmar\b|lago|pantano/i.test(title ?? "");
  return looksVirtual(title) || /cinta|treadmill|trainer/i.test(title ?? "");
}

export type WeatherTipKind = "rain" | "heat" | "cold" | "wind" | "storm";

export interface WeatherTip {
  kind: WeatherTipKind;
  text: string;
}

/** Rango de horas «de 14 a 18 h» de las horas que cumplen la condición (la primera tanda seguida). */
function span(hours: readonly WeatherHour[], test: (h: WeatherHour) => boolean): [number, number] | null {
  const i = hours.findIndex(test);
  if (i < 0) return null;
  let j = i;
  while (j + 1 < hours.length && test(hours[j + 1]!)) j++;
  return [hours[i]!.hour, hours[j]!.hour];
}

const fromTo = ([a, b]: [number, number]) => (a === b ? `a las ${a} h` : `de ${a} a ${b + 1} h`);

/**
 * Consejos para entrenar fuera ese día: lluvia (≥ 50 %), tormenta, calor (≥ 28 °C), frío
 * (≤ 3 °C) y viento (≥ 30 km/h o rachas ≥ 50). Con las horas, dice cuándo es mejor salir.
 */
export function weatherTips(day: WeatherDay): WeatherTip[] {
  const tips: WeatherTip[] = [];
  const h = day.hours;
  const storm = span(h, (x) => x.code >= 95);
  if (storm) tips.push({ kind: "storm", text: `Tormenta ${fromTo(storm)}: evita salir a esas horas.` });
  const rain = span(h, (x) => x.precipProb >= 50);
  if (rain && !storm) {
    const dry = h.filter((x) => x.precipProb < 30 && x.hour >= 7 && x.hour <= 20);
    const before = dry.filter((x) => x.hour < rain[0]);
    const best = before.length ? "mejor antes" : dry.length ? "mejor después" : "lleva chubasquero o entrena dentro";
    tips.push({ kind: "rain", text: `Lluvia ${fromTo(rain)} (${Math.max(...h.filter((x) => x.hour >= rain[0] && x.hour <= rain[1]).map((x) => x.precipProb))} %): ${best}.` });
  } else if (!h.length && day.precipProbMax >= 50) {
    tips.push({ kind: "rain", text: `Probabilidad de lluvia del ${day.precipProbMax} %.` });
  }
  if (day.maxC >= 28) {
    const cool = h.filter((x) => x.tempC < 24 && x.hour >= 6 && x.hour <= 21);
    tips.push({
      kind: "heat",
      text: `Calor (hasta ${Math.round(day.maxC)} °C): bebe más y con sales${cool.length ? `; lo más fresco, a las ${cool[0]!.hour} h` : ""}.`,
    });
  }
  if (day.minC <= 3 && h.some((x) => x.tempC <= 3 && x.hour >= 7 && x.hour <= 10)) tips.push({ kind: "cold", text: `Frío por la mañana (${Math.round(day.minC)} °C): abrígate las manos y las orejas.` });
  const windy = h.length ? h.reduce((m, x) => (x.windKmh > m.windKmh ? x : m), h[0]!) : null;
  if (windy && (windy.windKmh >= 30 || (windy.gustKmh ?? 0) >= 50)) {
    tips.push({ kind: "wind", text: `Viento de ${Math.round(windy.windKmh)} km/h ${windFrom(windy.windDir)}${windy.gustKmh && windy.gustKmh >= 40 ? ` (rachas de ${Math.round(windy.gustKmh)})` : ""}: sal contra el viento y vuelve a favor.` });
  } else if (!h.length && day.windMaxKmh >= 30) {
    tips.push({ kind: "wind", text: `Viento de hasta ${Math.round(day.windMaxKmh)} km/h.` });
  }
  return tips;
}

/** Resumen en una línea para el correo y el aviso del móvil: «9–15 °C · lluvia 60 % · viento 25 km/h». */
export function weatherLine(day: WeatherDay): string {
  return [
    `${Math.round(day.minC)}–${Math.round(day.maxC)} °C`,
    weatherCode(day.code).icon === "rain" && day.precipProbMax >= 20 ? null : weatherCode(day.code).label.toLowerCase(),
    day.precipProbMax >= 20 ? `lluvia ${day.precipProbMax} %` : null,
    day.windMaxKmh >= 20 ? `viento ${Math.round(day.windMaxKmh)} km/h` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
