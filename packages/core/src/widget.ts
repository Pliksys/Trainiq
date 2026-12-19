/**
 * Datos del widget «Entreno de hoy» de la app de iOS (los demás, en `widgets.ts`). El widget corre en un entorno aislado
 * (sin red ni lógica propia), así que la app le pasa todo ya calculado y en texto: una
 * entrada por día (hoy y los siguientes), para que cambie solo a medianoche.
 */
import { addDays, type IsoDate, toDate } from "./dates.js";
import { FORM_STATES, formStatus } from "./form.js";
import { formatDistance } from "./format.js";
import { SPORT_LABELS, type Sport, thresholdFamily } from "./sports.js";

/** Lo que el widget necesita de cada entreno del calendario. */
export interface WidgetWorkoutInput {
  id: string;
  sport: Sport;
  title: string;
  plannedDurationS: number | null;
  plannedDistanceM: number | null;
  plannedTss: number | null;
  plannedIf: number | null;
  status: "planned" | "completed" | "missed";
  compliance: { pct: number | null; color: "green" | "yellow" | "orange" } | null;
  activity: { durationS: number; distanceM: number | null; tss: number | null } | null;
  /** Tiene pasos (entreno estructurado): los de bici se pueden abrir en MapRide. */
  hasSteps: boolean;
}

export interface WidgetDayInput {
  date: IsoDate;
  workouts: WidgetWorkoutInput[];
}

/** Entreno de fuerza a medias en el modo entreno (se guarda en el móvil). */
export interface WidgetLiveInput {
  id: string;
  /** Ejercicio de la siguiente serie por hacer. */
  exercise: string | null;
  /** Número de esa serie dentro de su ejercicio y cuántas tiene. */
  set: { n: number; of: number } | null;
  doneSets: number;
  totalSets: number;
}

export type WidgetItemStatus = "planned" | "completed" | "missed" | "live";

export interface TodayWidgetItem {
  id: string;
  sport: Sport;
  title: string;
  /** "Movilidad". */
  sportLabel: string;
  /** Color del deporte (el mismo que en el calendario). */
  color: string;
  /** SF Symbol del deporte. */
  symbol: string;
  status: WidgetItemStatus;
  /** Cifra grande: lo hecho si está hecho; si no, lo previsto ("1:15" / "45"). */
  big: string;
  bigUnit: "h" | "min" | "";
  /** Línea bajo la cifra: "TSS 52 · 11 km" o "TSS 55 de 52 · 96 %". */
  sub: string;
  /** Línea corta para la lista del mediano: "45 min · TSS 38". */
  compact: string;
  /** Hasta tres cifras para el mediano (Duración, TSS, IF o distancia). */
  stats: { value: string; label: string }[];
  /** Barra (0–1): cumplimiento si está hecho, series hechas si está en curso. */
  bar: number | null;
  barColor: "green" | "yellow" | "orange" | "live" | null;
  /** Entreno de bici con pasos sin hacer: botón «MapRide». */
  mapride: boolean;
  /** En curso: "Sentadilla búlgara · serie 3 de 4" y "9 de 20 series". */
  liveNow: string | null;
  liveSets: string | null;
  /** En curso, para la cifra grande del pequeño: "9/20". */
  liveCount: string | null;
}

export interface TodayWidgetProps {
  signedIn: boolean;
  /** "Sábado". */
  weekday: string;
  /** "19". */
  dayNum: string;
  /** "sáb 19 dic". */
  dayLabel: string;
  items: TodayWidgetItem[];
  /** El que enseña el pequeño: el que está en curso, el primero sin hacer o el primero (-1 si no hay). */
  main: number;
  doneCount: number;
  tssDone: number;
  tssPlanned: number;
  /** "Fuerza · 45 min", "Descanso" o null si no se sabe. */
  tomorrow: string | null;
  /** Para la pantalla de bloqueo: "Forma −13 · Cargado" (falta si no se sabe). */
  form?: string;
}

export interface TodayWidgetEntry {
  date: IsoDate;
  props: TodayWidgetProps;
}

export const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const SPORT_COLORS: Partial<Record<Sport, string>> = {
  run: "#f97316",
  bike: "#22c55e",
  mtb: "#22c55e",
  swim: "#0ea5e9",
  strength: "#a855f7",
  mobility: "#a855f7",
};

const SPORT_SYMBOLS: Record<Sport, string> = {
  run: "figure.run",
  bike: "figure.outdoor.cycle",
  mtb: "figure.outdoor.cycle",
  swim: "figure.pool.swim",
  strength: "dumbbell.fill",
  mobility: "figure.flexibility",
  walk: "figure.walk",
  hike: "figure.hiking",
  row: "figure.rower",
  ski: "figure.skiing.downhill",
  brick: "arrow.triangle.2.circlepath",
  other: "figure.mixed.cardio",
};

/** Color del deporte en los widgets (el mismo que en el calendario). */
export const widgetSportColor = (sport: Sport) => SPORT_COLORS[sport] ?? "#64748b";

/** SF Symbol del deporte en los widgets. */
export const widgetSportSymbol = (sport: Sport) => SPORT_SYMBOLS[sport];

/** Props del widget sin sesión iniciada. */
export const SIGNED_OUT_WIDGET: TodayWidgetProps = {
  signedIn: false,
  weekday: "",
  dayNum: "",
  dayLabel: "",
  items: [],
  main: -1,
  doneCount: 0,
  tssDone: 0,
  tssPlanned: 0,
  tomorrow: null,
};

/** Duración para la cifra grande: "1:15" h o "45" min. */
export function widgetDuration(seconds: number | null | undefined): { big: string; unit: "h" | "min" | "" } {
  if (seconds == null || seconds <= 0) return { big: "—", unit: "" };
  const m = Math.round(seconds / 60);
  if (m < 60) return { big: String(m), unit: "min" };
  return { big: `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`, unit: "h" };
}

export const durText = (s: number | null | undefined) => {
  const d = widgetDuration(s);
  return d.unit ? `${d.big} ${d.unit}` : null;
};

const distText = (m: number | null | undefined) => (m ? formatDistance(m).replace(".", ",") : null);

function liveItemLines(live: WidgetLiveInput) {
  const now = live.exercise ? `${live.exercise}${live.set ? ` · serie ${live.set.n} de ${live.set.of}` : ""}` : null;
  return { now, sets: `${live.doneSets} de ${live.totalSets} series`, count: `${live.doneSets}/${live.totalSets}` };
}

function toItem(w: WidgetWorkoutInput, live: WidgetLiveInput | null): TodayWidgetItem {
  const done = w.status === "completed" && w.activity;
  const status: WidgetItemStatus = live && !done ? "live" : w.status;
  const dur = widgetDuration(done ? w.activity!.durationS : w.plannedDurationS);
  const tss = done ? w.activity!.tss : w.plannedTss;

  let sub: string;
  if (done) {
    const pct = w.compliance?.pct;
    const tssPart = w.activity!.tss != null ? `TSS ${Math.round(w.activity!.tss)}${w.plannedTss ? ` de ${Math.round(w.plannedTss)}` : ""}` : null;
    sub = [tssPart, pct != null ? `${pct} %` : null].filter(Boolean).join(" · ") || "Hecho";
  } else {
    sub = [w.plannedTss != null ? `TSS ${Math.round(w.plannedTss)}` : null, distText(w.plannedDistanceM)].filter(Boolean).join(" · ") || SPORT_LABELS[w.sport];
  }
  const compact = [durText(done ? w.activity!.durationS : w.plannedDurationS), tss != null ? `TSS ${Math.round(tss)}` : null].filter(Boolean).join(" · ") || SPORT_LABELS[w.sport];

  const stats: TodayWidgetItem["stats"] = [];
  if (dur.unit) stats.push({ value: dur.unit === "min" ? `${dur.big} min` : dur.big, label: "Duración" });
  if (tss != null) stats.push({ value: String(Math.round(tss)), label: "TSS" });
  if (!done && w.plannedIf) stats.push({ value: w.plannedIf.toFixed(2).replace(".", ","), label: "IF" });
  const dist = distText(done ? w.activity!.distanceM : w.plannedDistanceM);
  if (stats.length < 3 && dist) stats.push({ value: dist, label: "Distancia" });

  const lines = live && !done ? liveItemLines(live) : null;
  let bar: number | null = null;
  let barColor: TodayWidgetItem["barColor"] = null;
  if (status === "live" && live) {
    bar = live.totalSets ? live.doneSets / live.totalSets : 0;
    barColor = "live";
  } else if (done) {
    const pct = w.compliance?.pct;
    bar = pct == null ? 1 : Math.min(pct, 100) / 100;
    barColor = w.compliance?.color ?? "green";
  }

  return {
    id: w.id,
    sport: w.sport,
    title: w.title || SPORT_LABELS[w.sport],
    sportLabel: SPORT_LABELS[w.sport],
    color: widgetSportColor(w.sport),
    symbol: widgetSportSymbol(w.sport),
    status,
    big: dur.big,
    bigUnit: dur.unit,
    sub,
    compact,
    stats,
    bar,
    barColor,
    mapride: !done && w.hasSteps && thresholdFamily(w.sport) === "bike",
    liveNow: lines?.now ?? null,
    liveSets: lines?.sets ?? null,
    liveCount: lines?.count ?? null,
  };
}

/** "Fuerza · 45 min" (o "Descanso", o "Carrera y 1 más"). */
function tomorrowLine(day: WidgetDayInput | undefined): string | null {
  if (!day) return null;
  const first = day.workouts[0];
  if (!first) return "Descanso";
  const base = [SPORT_LABELS[first.sport], durText(first.plannedDurationS)].filter(Boolean).join(" · ");
  return day.workouts.length > 1 ? `${base} y ${day.workouts.length - 1} más` : base;
}

function dayProps(day: WidgetDayInput, next: WidgetDayInput | undefined, live: WidgetLiveInput | null, tsb: number | undefined): TodayWidgetProps {
  const d = toDate(day.date);
  const wd = WEEKDAYS[d.getUTCDay()]!;
  const items = day.workouts.map((w) => toItem(w, live && live.id === w.id ? live : null));
  return {
    signedIn: true,
    weekday: wd.charAt(0).toUpperCase() + wd.slice(1),
    dayNum: String(d.getUTCDate()),
    dayLabel: `${wd.slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`,
    items,
    main: mainIndex(items),
    doneCount: items.filter((i) => i.status === "completed").length,
    tssDone: Math.round(day.workouts.reduce((a, w) => a + (w.status === "completed" ? w.activity?.tss ?? 0 : 0), 0)),
    tssPlanned: Math.round(day.workouts.reduce((a, w) => a + (w.plannedTss ?? 0), 0)),
    tomorrow: tomorrowLine(next),
    ...(tsb != null ? { form: `Forma ${signedInt(tsb)} · ${FORM_STATES[formStatus(tsb)].label}` } : {}),
  };
}

/** "−13", "+4" o "0" (con el signo menos tipográfico). */
export function signedInt(x: number): string {
  const n = Math.round(x);
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0";
}

/**
 * Una entrada por día desde `today` hasta el último día de `days` (los que falten, como
 * descanso). Lo de días futuros aún no puede estar hecho ni en curso.
 */
export function buildTodayWidget(
  days: WidgetDayInput[],
  today: IsoDate,
  live: WidgetLiveInput | null = null,
  /** TSB de cada día (de la curva de forma), para la pantalla de bloqueo. */
  tsbByDate: Record<IsoDate, number> = {},
): TodayWidgetEntry[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const last = days.reduce((m, d) => (d.date > m ? d.date : m), today);
  const entries: TodayWidgetEntry[] = [];
  for (let date = today; date <= last; date = addDays(date, 1)) {
    const day = byDate.get(date) ?? { date, workouts: [] };
    const nextDate = addDays(date, 1);
    const next = nextDate <= last ? byDate.get(nextDate) ?? { date: nextDate, workouts: [] } : undefined;
    entries.push({ date, props: dayProps(day, next, date === today ? live : null, tsbByDate[date]) });
  }
  return entries;
}

function mainIndex(items: TodayWidgetItem[]): number {
  const live = items.findIndex((i) => i.status === "live");
  if (live >= 0) return live;
  const todo = items.findIndex((i) => i.status === "planned");
  return todo >= 0 ? todo : items.length ? 0 : -1;
}

/**
 * Quita los `null` (también dentro de los entrenos). El widget guarda las props en las
 * preferencias compartidas de iOS (UserDefaults), que no admiten nulos: un `null` cierra la
 * app al arrancar. El widget trata igual una clave que falta que una a null.
 */
export function widgetPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v: unknown) => (v === null ? undefined : v))) as T;
}
