import { z } from "zod";
import type { Sport } from "./sports.js";
import type { WorkoutStructure } from "./structure.js";
import { addDays, startOfWeek } from "./dates.js";

/**
 * Avisos inteligentes: reglas sobre la carga (TSB, subida de CTL), la próxima carrera A,
 * los entrenos clave sin hacer, el tiempo de mañana, el material y la sincronización de
 * Garmin. Salen arriba en Hoy, en un aviso del móvil al día y en el MCP (`get_alerts`).
 */

export const ALERT_KINDS = ["fatigue", "ramp", "taper", "missed", "weather", "gear", "sync"] as const;
export const AlertKind = z.enum(ALERT_KINDS);
export type AlertKind = z.infer<typeof AlertKind>;

export const ALERT_LABELS: Record<AlertKind, { title: string; hint: string }> = {
  fatigue: { title: "Fatiga alta", hint: "TSB por debajo de −30 dos días" },
  ramp: { title: "Carga subiendo rápido", hint: "+7 CTL o más en una semana" },
  taper: { title: "Afinar antes de la carrera", hint: "Carrera A en 14 días o menos" },
  missed: { title: "Entrenos clave sin hacer", hint: "Dos o más en la semana" },
  weather: { title: "Tiempo para mañana", hint: "Lluvia, calor o viento fuerte" },
  gear: { title: "Material", hint: "Km del aviso de cada par" },
  sync: { title: "Garmin sin sincronizar", hint: "Más de 36 h" },
};

/** Ajustes: qué avisos salen y si llegan al móvil (una vez al día, a la hora elegida). */
export const AlertSettings = z.object({
  off: z.array(AlertKind).max(ALERT_KINDS.length).default([]),
  push: z.boolean().default(true),
  pushTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .default("19:00"),
});
export type AlertSettings = z.infer<typeof AlertSettings>;
/** Cambio parcial de los ajustes (sin valores por defecto: solo lo que llega). */
export const AlertSettingsPatch = z.object({
  off: z.array(AlertKind).max(ALERT_KINDS.length).optional(),
  push: z.boolean().optional(),
  pushTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora no válida (HH:MM)")
    .optional(),
});
export type AlertSettingsPatch = z.infer<typeof AlertSettingsPatch>;
export const DEFAULT_ALERT_SETTINGS: AlertSettings = { off: [], push: true, pushTime: "19:00" };

export type AlertLevel = "warn" | "info";

export interface Alert {
  kind: AlertKind;
  level: AlertLevel;
  title: string;
  body: string;
  /** Pantalla a la que lleva (web y app). */
  url: string;
  /** Clave estable para no repetir el aviso del móvil mientras no cambie. */
  key: string;
}

/** Entreno clave: con series (repeticiones con pasos activos), largo (≥ 90') o de mucha carga (≥ 80 TSS). */
export function isKeyWorkout(w: { sport: Sport; plannedTss?: number | null; plannedDurationS?: number | null; structure?: WorkoutStructure | null }): boolean {
  if (w.sport === "strength" || w.sport === "mobility") return false;
  if ((w.plannedTss ?? 0) >= 80) return true;
  if ((w.plannedDurationS ?? 0) >= 90 * 60) return true;
  return !!w.structure?.items.some((i) => i.type === "repeat" && i.count >= 2 && i.steps.some((s) => s.kind === "active"));
}

export interface AlertInput {
  today: string;
  /** PMC real (sin proyectar), al menos los últimos 8 días, en orden. */
  pmc: { date: string; ctl: number; atl: number; tsb: number }[];
  /** Próxima carrera A (si la hay). */
  nextA?: { name: string; date: string; daysToGo: number } | null;
  /** Entrenos clave de esta semana que pasaron sin hacer. */
  missedKey?: { title: string; date: string }[];
  /** Entreno de fuera de mañana con consejos del tiempo. */
  weatherTomorrow?: { title: string; tips: string[] } | null;
  /** Material que ha llegado a los km del aviso. */
  gear?: { id: string; label: string; km: number; notifyKm: number }[];
  /** Garmin conectado: horas desde la última importación correcta. */
  garminHoursSinceSync?: number | null;
}

const r = (n: number) => Math.round(n);

/** Aplica las reglas. Devuelve los avisos activos (sin los apagados), de más a menos importante. */
export function computeAlerts(input: AlertInput, settings: Partial<AlertSettings> = {}): Alert[] {
  const off = new Set(settings.off ?? []);
  const out: Alert[] = [];
  const pmc = input.pmc.filter((d) => d.date <= input.today);
  const last = pmc.at(-1);

  // Fatiga: TSB < −30 los dos últimos días (o más).
  if (last && last.tsb < -30) {
    let n = 0;
    for (let i = pmc.length - 1; i >= 0 && pmc[i]!.tsb < -30; i--) n++;
    if (n >= 2) {
      out.push({
        kind: "fatigue",
        level: "warn",
        title: `Fatiga alta ${n} días seguidos`,
        body: `Forma ${r(last.tsb)} TSB. Valora un día suave antes del próximo entreno de calidad.`,
        url: "/rendimiento",
        key: `fatigue:${pmc[pmc.length - n]!.date}`,
      });
    }
  }

  // Rampa: CTL +7 o más en 7 días.
  const weekAgo = pmc.find((d) => d.date === addDays(input.today, -7));
  if (last && weekAgo && last.ctl - weekAgo.ctl >= 7) {
    out.push({
      kind: "ramp",
      level: "warn",
      title: "Carga subiendo rápido",
      body: `+${r(last.ctl - weekAgo.ctl)} CTL en 7 días (lo prudente es hasta +5–7).`,
      url: "/rendimiento",
      key: `ramp:${startOfWeek(input.today)}`,
    });
  }

  // Afinar: carrera A en 14 días o menos y la forma aún baja.
  const a = input.nextA;
  if (a && a.daysToGo >= 1 && a.daysToGo <= 14 && last && last.tsb < -10) {
    out.push({
      kind: "taper",
      level: "info",
      title: `${a.name} en ${a.daysToGo} ${a.daysToGo === 1 ? "día" : "días"}`,
      body: `Forma ${r(last.tsb)} TSB. Empieza a afinar: baja volumen ~30 % y mantén algo de ritmo.`,
      url: "/",
      key: `taper:${a.date}`,
    });
  }

  // Entrenos clave sin hacer esta semana.
  const missed = input.missedKey ?? [];
  if (missed.length >= 2) {
    out.push({
      kind: "missed",
      level: "warn",
      title: `${missed.length} entrenos clave sin hacer`,
      body: `${missed.map((m) => m.title).join(", ")}. Reorganiza la semana sin acumular: no los recuperes todos.`,
      url: "/calendario",
      key: `missed:${startOfWeek(input.today)}:${missed.length}`,
    });
  }

  // Tiempo para el entreno de fuera de mañana.
  const wt = input.weatherTomorrow;
  if (wt && wt.tips.length) {
    out.push({
      kind: "weather",
      level: "info",
      title: `Mañana: ${wt.title}`,
      body: wt.tips.join(" "),
      url: "/",
      key: `weather:${addDays(input.today, 1)}`,
    });
  }

  for (const g of input.gear ?? []) {
    out.push({
      kind: "gear",
      level: "info",
      title: `${g.label}: ${r(g.km)} km`,
      body: `Llegan al aviso de ${r(g.notifyKm)} km. Revisa si toca cambiarlos.`,
      url: "/ajustes/material",
      key: `gear:${g.id}`,
    });
  }

  const h = input.garminHoursSinceSync;
  if (h != null && h > 36) {
    const days = Math.floor(h / 24);
    out.push({
      kind: "sync",
      level: "info",
      title: `Garmin sin sincronizar desde hace ${days >= 2 ? `${days} días` : `${r(h)} h`}`,
      body: "Abre Garmin Connect en el móvil para que suba las actividades del reloj.",
      url: "/ajustes/garmin",
      key: "sync",
    });
  }

  return out.filter((x) => !off.has(x.kind));
}

/** Texto del aviso del móvil con los avisos nuevos. */
export function alertsPushMessage(alerts: readonly Alert[]): { title: string; body: string } | null {
  if (!alerts.length) return null;
  if (alerts.length === 1) return { title: alerts[0]!.title, body: alerts[0]!.body };
  return { title: `${alerts.length} avisos de Trainiq`, body: alerts.map((a) => `• ${a.title}`).join("\n") };
}
