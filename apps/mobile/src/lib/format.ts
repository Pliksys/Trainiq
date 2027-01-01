import { decimal, formatDistance, formatDuration, type Sport } from "@trainiq/core";

/** Fechas en español sin depender de Intl (Hermes). Fechas ISO YYYY-MM-DD. */
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const parts = (d: string) => {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number) as [number, number, number];
  const wd = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return { y, m, day, wd };
};

export const fmt = {
  dur: formatDuration,
  dist: formatDistance,
  tss: (n: number | null | undefined) => (n == null ? "—" : String(Math.round(n))),
  /** "martes, 4 dic" */
  day: (d: string) => {
    const p = parts(d);
    return `${WEEKDAYS[p.wd]}, ${p.day} ${MONTHS[p.m - 1]!.slice(0, 3)}`;
  },
  /** "martes 4 de diciembre" */
  dayLong: (d: string) => {
    const p = parts(d);
    return `${WEEKDAYS[p.wd]} ${p.day} de ${MONTHS[p.m - 1]}`;
  },
  /** "4 dic" */
  short: (d: string) => {
    const p = parts(d);
    return `${p.day} ${MONTHS[p.m - 1]!.slice(0, 3)}`;
  },
  /** "diciembre 2026" */
  month: (d: string) => {
    const p = parts(d);
    return `${MONTHS[p.m - 1]} ${p.y}`;
  },
  weekdayShort: (d: string) => WEEKDAYS[parts(d).wd]!.slice(0, 3),
  /** Hora local "07:45" de un ISO con hora. */
  time: (iso: string) => {
    const t = new Date(iso);
    return `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  },
};

/** Ritmo o velocidad según el deporte. */
export function speedLabel(sport: Sport, mps: number | null | undefined): string {
  if (!mps) return "—";
  if (sport === "swim") return `${formatDuration(100 / mps)} /100m`;
  if (sport === "run" || sport === "walk" || sport === "hike") return `${formatDuration(1000 / mps)} /km`;
  return `${decimal(mps * 3.6, 1)} km/h`;
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
