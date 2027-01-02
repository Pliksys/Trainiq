import { activityLabel, formatDuration, mainSession, type HomeTrack, type Sport } from "@trainiq/core";
import type { ActivitySummary, CalendarWorkout, Dashboard, HomeDetail } from "./types";

// Lo que Inicio enseña de hoy, igual en la web y en la app. Sin Intl: Hermes no lo trae completo.

/** «1.234,5» con los decimales pedidos. */
const num = (v: number, digits = 0) => {
  const [int, dec] = v.toFixed(digits).split(".");
  return int!.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (dec ? `,${dec}` : "");
};

/** Una sesión de hoy: un entreno del plan (hecho o no) o una actividad suelta. */
export interface TodaySession {
  id: string;
  title: string;
  sport: Sport;
  workout: CalendarWorkout | null;
  activity: ActivitySummary | null;
  /** Actividad de la que sale el recorrido. */
  trackId: string | null;
  track: HomeTrack | null;
}

export function todaySessions(d: Dashboard, home?: HomeDetail): TodaySession[] {
  const day = d.week.days.find((x) => x.date === d.today);
  const tracks = home?.tracks ?? {};
  // Hecho en varias partes: el recorrido de la que tenga GPS.
  const pick = (ids: string[]) => {
    const list = ids.filter((id) => tracks[id]);
    const trackId = list.find((id) => tracks[id]!.lat) ?? list[0] ?? null;
    return { trackId, track: trackId ? tracks[trackId]! : null };
  };
  return [
    ...(day?.workouts ?? []).map((w): TodaySession => ({
      id: w.id,
      title: w.title,
      sport: w.sport,
      workout: w,
      activity: w.activity,
      ...pick([...(w.activityId ? [w.activityId] : []), ...(w.parts ?? []).map((p) => p.id)]),
    })),
    ...(day?.activities ?? []).map((a): TodaySession => ({ id: a.id, title: a.title ?? activityLabel(a), sport: a.sport, workout: null, activity: a, ...pick([a.id]) })),
  ];
}

/** La que sale en grande al abrir Inicio. */
export const defaultSession = (list: TodaySession[]): TodaySession | undefined =>
  list[mainSession(list.map((s) => ({ done: !!s.activity, sport: s.sport, durationS: s.activity?.durationS ?? s.workout?.plannedDurationS ?? null, gps: !!s.track?.lat })))];

/** Ritmo a pie y nadando; en lo demás, velocidad (de m/s). */
function paceOf(sport: Sport, speed: number): [string, string] {
  if (sport === "swim") return [formatDuration(100 / speed), "/100m"];
  if (sport === "run" || sport === "walk" || sport === "hike") return [formatDuration(1000 / speed), "/km"];
  return [num(speed * 3.6, 1), "km/h"];
}

/** Cifras de la sesión: [valor, unidad o nombre]. */
export function sessionKpis(s: TodaySession): [string, string][] {
  const km = (m: number) => num(m / 1000, m < 100_000 ? 2 : 1);
  const a = s.activity;
  const out: [string, string][] = [];
  if (a) {
    if (a.distanceM) out.push(a.sport === "swim" ? [num(a.distanceM), "m"] : [km(a.distanceM), "km"]);
    out.push([formatDuration(a.durationS), "tiempo"]);
    if (a.avgSpeed && a.distanceM) out.push(paceOf(a.sport, a.avgSpeed));
    if (a.avgPower) out.push([num(a.avgPower), "W"]);
    if (a.avgHr) out.push([num(a.avgHr), "ppm"]);
    if (a.tss != null) out.push([num(a.tss), "TSS"]);
    return out;
  }
  const w = s.workout!;
  if (w.plannedDurationS) out.push([formatDuration(w.plannedDurationS), "previsto"]);
  if (w.plannedDistanceM) out.push([km(w.plannedDistanceM), "km"]);
  if (w.plannedTss != null) out.push([num(w.plannedTss), "TSS"]);
  return out;
}

/** Texto de un punto de la sesión: «km 3,3 · 4:57 /km · 58 m · 264 W · 144 ppm»; en bici, la velocidad. */
export function trackPoint(t: HomeTrack, i: number): string {
  const part = (c: (number | null)[] | null, unit: string) => (c?.[i] != null ? `${Math.round(c[i]!)} ${unit}` : null);
  const speed = t.speed?.[i];
  const pace = speed && t.sport ? paceOf(t.sport, speed).join(" ") : null;
  return [t.axis === "km" ? `km ${num(t.x[i]!, 1)}` : `min ${Math.round(t.x[i]!)}`, pace, part(t.altitude, "m"), part(t.power, "W"), part(t.hr, "ppm")].filter(Boolean).join(" · ");
}

/** Con qué se compara lo hecho en la semana: lo planificado más lo hecho sin plan. */
export const weekGoal = (t: { plannedDurationS: number; plannedDistanceM?: number; plannedTss: number; expectedDurationS?: number; expectedDistanceM?: number; expectedTss?: number }) => ({
  durationS: t.expectedDurationS ?? t.plannedDurationS,
  distanceM: t.expectedDistanceM ?? t.plannedDistanceM ?? 0,
  tss: t.expectedTss ?? t.plannedTss,
});

/** Sesiones hechas de las de la semana; si aún no toca ninguna, lo dice sin negar que hay plan. */
export function weekStatus(d: Dashboard): string {
  const c = d.week.compliance;
  const t = d.week.totals;
  const planned = d.week.days.reduce((s, x) => s + x.workouts.length, 0);
  const done = d.week.days.reduce((s, x) => s + x.workouts.filter((w) => w.activity).length, 0);
  // La semana sigue en curso: ir por debajo del total aún no dice nada; por encima, sí.
  const goal = weekGoal(t).tss;
  const over = goal > 0 ? Math.round(((t.completedTss - goal) / goal) * 100) : 0;
  const text = !planned ? "Nada planificado aún" : c.planned || done ? `${done} de ${planned} sesiones hechas` : "Lo planificado es para los próximos días";
  return `${text}${c.missed ? ` · ${c.missed} sin hacer` : ""}${over >= 10 ? ` · TSS un ${over} % por encima de lo planificado` : ""}`;
}
