import type { Sport } from "./sports.js";
import { addDays, startOfWeek } from "./dates.js";

/**
 * Inicio: lo que se pinta de la sesión del día (recorrido, perfil y series) y la constancia de las
 * últimas semanas.
 */

interface TrackStreams {
  t: number[];
  hr?: (number | null)[];
  power?: (number | null)[];
  speed?: (number | null)[];
  altitude?: (number | null)[];
  distance?: (number | null)[];
  lat?: (number | null)[];
  lng?: (number | null)[];
}

interface TrackLap {
  startOffsetS: number;
  durationS: number;
  avgPower: number | null;
  avgSpeed: number | null;
}

/** Sesión hecha, reducida a unos cientos de puntos a la misma distancia (o tiempo). */
export interface HomeTrack {
  /** Eje del perfil: kilómetros o, sin distancia, minutos. */
  axis: "km" | "min";
  x: number[];
  altitude: (number | null)[] | null;
  hr: (number | null)[] | null;
  power: (number | null)[] | null;
  /** Velocidad (m/s); null parado. Falta, como el deporte, en lo guardado por versiones anteriores de la app. */
  speed?: (number | null)[] | null;
  sport?: Sport;
  /** Recorrido (null sin GPS). */
  lat: number[] | null;
  lng: number[] | null;
  /** 1 dentro de una serie. */
  fast: (0 | 1)[];
  /** «4 × 1 min y 4 × 2 min» (null sin series). */
  series: string | null;
}

export const HOME_TRACK_POINTS = 240;

/** Coordenadas sin huecos: donde el GPS se pierde se repite el último punto. */
function fixCoords(lat?: (number | null)[], lng?: (number | null)[]): { lat: number[]; lng: number[] } | null {
  if (!lat || !lng) return null;
  const ok = (i: number) => lat[i] != null && lng[i] != null && (lat[i] !== 0 || lng[i] !== 0);
  let last = -1;
  let valid = 0;
  for (let i = 0; i < lat.length; i++) {
    if (!ok(i)) continue;
    if (last < 0) last = i;
    valid++;
  }
  if (valid < 10) return null;
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < lat.length; i++) {
    if (ok(i)) last = i;
    a.push(lat[last]!);
    b.push(lng[last]!);
  }
  return { lat: a, lng: b };
}

/** Distancia que no baja nunca (los huecos, con la última). */
function risingDistance(d?: (number | null)[]): number[] | null {
  if (!d) return null;
  let max = 0;
  const out = d.map((v) => (max = Math.max(max, v ?? 0)));
  return max >= 200 ? out : null;
}

/**
 * Vueltas que son series: bastante más fuertes que la media de la sesión, por potencia si la hay y
 * si no por velocidad. Las vueltas automáticas de un rodaje no lo son.
 */
export function seriesLaps<L extends TrackLap>(laps: L[], sport: Sport): L[] {
  if (laps.length < 3 || sport === "strength" || sport === "mobility") return [];
  const byPower = (sport === "bike" || sport === "mtb") && laps.filter((l) => l.avgPower).length >= laps.length * 0.8;
  const v = (l: L) => (byPower ? l.avgPower : l.avgSpeed) ?? 0;
  const total = laps.reduce((s, l) => s + l.durationS, 0);
  const mean = laps.reduce((s, l) => s + v(l) * l.durationS, 0) / Math.max(1, total);
  if (mean <= 0) return [];
  const fast = laps.filter((l) => l.durationS >= 15 && v(l) > mean * 1.12);
  const time = fast.reduce((s, l) => s + l.durationS, 0);
  return fast.length >= 2 && time < total * 0.7 ? fast : [];
}

/**
 * «Vuelta a vuelta»: el alto de cada una (0 a 1), por potencia en bici y si no por velocidad, y si es
 * suave (cuando hay series). `null` si no hay nada que comparar.
 */
export function lapBars<L extends TrackLap>(laps: L[], sport: Sport): { byPower: boolean; bars: { lap: L; height: number; easy: boolean }[] } | null {
  if (laps.length < 2 || laps.length > 80) return null;
  const byPower = (sport === "bike" || sport === "mtb") && laps.some((l) => l.avgPower);
  const v = (l: L) => (byPower ? l.avgPower : l.avgSpeed) ?? 0;
  const top = Math.max(...laps.map(v));
  if (!top) return null;
  const low = Math.min(...laps.map(v)) * 0.6;
  const fast = new Set(seriesLaps(laps, sport));
  return { byPower, bars: laps.map((lap) => ({ lap, height: Math.max(0.06, (v(lap) - low) / (top - low)), easy: fast.size > 0 && !fast.has(lap) })) };
}

const round = (s: number) => {
  const step = s < 90 ? 5 : s < 300 ? 15 : 60;
  return Math.max(step, Math.round(s / step) * step);
};
const duration = (s: number) => {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m}:${String(s % 60).padStart(2, "0")} min` : `${m} min`;
};

/** «4 × 1 min y 4 × 2 min»: series seguidas de la misma duración, juntas. */
export function seriesLabel(laps: Pick<TrackLap, "durationS">[]): string | null {
  const groups: { s: number; n: number }[] = [];
  for (const l of laps) {
    const s = round(l.durationS);
    const g = groups.at(-1);
    if (g && Math.abs(g.s - s) <= g.s * 0.12) g.n++;
    else groups.push({ s, n: 1 });
  }
  if (!groups.length) return null;
  if (groups.length > 3) return `${laps.length} series`;
  const parts = groups.map((g) => (g.n > 1 ? `${g.n} × ${duration(g.s)}` : duration(g.s)));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}` : parts[0]!;
}

/** Recorrido y perfil de una sesión hecha, a partir de sus series y vueltas. */
export function homeTrack(s: TrackStreams, laps: TrackLap[], sport: Sport, points = HOME_TRACK_POINTS): HomeTrack | null {
  const n = s.t.length;
  if (n < 20) return null;
  const dist = risingDistance(s.distance);
  const xs = dist ? dist.map((d) => d / 1000) : s.t.map((t) => (t - s.t[0]!) / 60);
  const end = xs[n - 1]!;
  if (!(end > 0)) return null;
  const count = Math.min(points, n);
  // Índice de cada punto, a la misma distancia uno de otro.
  const idx: number[] = [];
  for (let k = 0, i = 0; k < count; k++) {
    const want = (k / (count - 1)) * end;
    while (i < n - 1 && xs[i]! < want) i++;
    idx.push(i);
  }
  const mean = (col: (number | null)[] | undefined, digits = 0) => {
    if (!col || !col.some((v) => v != null)) return null;
    return idx.map((i, k) => {
      const a = k ? Math.floor((idx[k - 1]! + i) / 2) : i;
      const b = k < count - 1 ? Math.max(a + 1, Math.ceil((i + idx[k + 1]!) / 2)) : i + 1;
      const v = col.slice(a, b).filter((x): x is number => x != null);
      return v.length ? Math.round((v.reduce((p, q) => p + q, 0) / v.length) * 10 ** digits) / 10 ** digits : null;
    });
  };
  const fastLaps = seriesLaps(laps, sport);
  const gps = fixCoords(s.lat, s.lng);
  const at = (col: number[]) => idx.map((i) => Math.round(col[i]! * 1e6) / 1e6);
  return {
    axis: dist ? "km" : "min",
    x: idx.map((_, k) => Math.round((k / (count - 1)) * end * 1000) / 1000),
    altitude: mean(s.altitude, 1),
    hr: mean(s.hr),
    power: mean(s.power),
    // Parado, el ritmo no dice nada.
    speed: mean(s.speed, 2)?.map((v) => (v != null && v >= 0.3 ? v : null)) ?? null,
    sport,
    lat: gps && at(gps.lat),
    lng: gps && at(gps.lng),
    fast: idx.map((i) => {
      const t = s.t[i]! - s.t[0]!;
      return fastLaps.some((l) => t >= l.startOffsetS && t < l.startOffsetS + l.durationS) ? 1 : 0;
    }),
    series: seriesLabel(fastLaps),
  };
}

/**
 * Qué sesión del día va en grande: la de resistencia que falta por hacer; si ya están hechas, la que
 * tiene recorrido o la más larga. Devuelve su posición (−1 sin sesiones).
 */
export function mainSession(list: { done: boolean; sport: Sport; durationS: number | null; gps: boolean }[]): number {
  const score = (s: (typeof list)[number]) => {
    const gym = s.sport === "strength" || s.sport === "mobility";
    return (gym ? 0 : s.done ? (s.gps ? 2e6 : 1e6) : 3e6) + (gym && !s.done ? 5e5 : 0) + Math.min(4e5, s.durationS ?? 0);
  };
  return list.reduce((best, s, i) => (best < 0 || score(s) > score(list[best]!) ? i : best), -1);
}

// ── Constancia ──────────────────────────────────────────────────────────────────

export const CONSISTENCY_WEEKS = 13;

export type SportGroup = "run" | "bike" | "swim" | "strength" | "other";

export function sportGroup(s: Sport): SportGroup {
  if (s === "mtb") return "bike";
  if (s === "mobility") return "strength";
  return s === "run" || s === "bike" || s === "swim" || s === "strength" ? s : "other";
}

/** Lo entrenado cada día (segundos por grupo de deportes) desde un lunes. */
export interface Consistency {
  from: string;
  sessions: number;
  days: { date: string; seconds: Partial<Record<SportGroup, number>> }[];
}

export const consistencyStart = (today: string) => addDays(startOfWeek(today), -7 * (CONSISTENCY_WEEKS - 1));

export function consistencyOf(today: string, acts: { date: string; sport: Sport; seconds: number }[]): Consistency {
  const from = consistencyStart(today);
  const days = Array.from({ length: CONSISTENCY_WEEKS * 7 }, (_, i): Consistency["days"][number] => ({ date: addDays(from, i), seconds: {} }));
  const by = new Map(days.map((d) => [d.date, d.seconds]));
  let sessions = 0;
  for (const a of acts) {
    const s = by.get(a.date);
    if (!s) continue;
    const g = sportGroup(a.sport);
    s[g] = Math.round((s[g] ?? 0) + a.seconds);
    sessions++;
  }
  return { from, sessions, days };
}

/** Deporte al que más se dedicó un día y el tiempo total (null si no se entrenó). */
export function mainSportOf(seconds: Consistency["days"][number]["seconds"]): { sport: SportGroup; total: number } | null {
  const e = Object.entries(seconds) as [SportGroup, number][];
  if (!e.length) return null;
  return { sport: e.reduce((a, b) => (b[1] > a[1] ? b : a))[0], total: e.reduce((s, x) => s + x[1], 0) };
}

/** Horas de cada semana, por grupo de deportes. */
export function weeklyHours(c: Consistency): { from: string; seconds: Partial<Record<SportGroup, number>>; total: number }[] {
  return Array.from({ length: c.days.length / 7 }, (_, w) => {
    const seconds: Partial<Record<SportGroup, number>> = {};
    let total = 0;
    for (const d of c.days.slice(w * 7, w * 7 + 7)) {
      for (const [g, s] of Object.entries(d.seconds) as [SportGroup, number][]) {
        seconds[g] = (seconds[g] ?? 0) + s;
        total += s;
      }
    }
    return { from: c.days[w * 7]!.date, seconds, total };
  });
}
