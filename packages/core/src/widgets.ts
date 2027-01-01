/**
 * Datos de los widgets «Forma» y «Semana» y de la Live Activity del modo entreno de fuerza
 * (app de iOS). Como en «Entreno de hoy» (`widget.ts`), el widget corre aislado: la app le
 * pasa todo ya calculado y en texto, una entrada por día para que cambie solo a medianoche.
 * Boceto aprobado: project-files/bocetos/widgets-mas.html.
 */
import { addDays, diffDays, type IsoDate, startOfWeek, toDate } from "./dates.js";
import { expectedLoad } from "./expected.js";
import { FORM_STATES, formStatus, type FormStatus } from "./form.js";
import type { Sport } from "./sports.js";
import { SPORT_LABELS, activityLabel } from "./sports.js";
import type { LiveSession } from "./strengthSession.js";
import { MONTHS, signedInt, WEEKDAYS, widgetDuration, type WidgetWorkoutInput, widgetSportColor } from "./widget.js";

// ── Forma ────────────────────────────────────────────────────────────────────────

/** Un día de la curva de forma (GET /api/fitness). */
export interface WidgetPmcDay {
  date: IsoDate;
  ctl: number;
  atl: number;
  tsb: number;
  projected: boolean;
}

export interface FormWidgetProps {
  signedIn: boolean;
  /** "sáb 19 dic". */
  dayLabel: string;
  ctl: number;
  atl: number;
  tsb: number;
  /** "−13". */
  tsbText: string;
  status: FormStatus;
  /** "Cargado". */
  label: string;
  /** Color del estado (FORM_STATES). */
  color: string;
  /** Las 6 semanas hasta el día y, si las hay, los días siguientes previstos. */
  ctlSeries: number[];
  atlSeries: number[];
  tsbSeries: number[];
  /** Índice del primer punto previsto (= longitud si no hay ninguno). */
  split: number;
  /** Escala común de la gráfica (cada línea es un gráfico aparte superpuesto). */
  min: number;
  max: number;
  /** Anillo de la pantalla de bloqueo: TSB entre −40 y +30, de 0 a 1. */
  ring: number;
}

export interface FormWidgetEntry {
  date: IsoDate;
  props: FormWidgetProps;
}

export const SIGNED_OUT_FORM_WIDGET: FormWidgetProps = {
  signedIn: false,
  dayLabel: "",
  ctl: 0,
  atl: 0,
  tsb: 0,
  tsbText: "0",
  status: "neutral",
  label: "",
  color: "#64748b",
  ctlSeries: [],
  atlSeries: [],
  tsbSeries: [],
  split: 0,
  min: 0,
  max: 1,
  ring: 0,
};

const HISTORY_DAYS = 42;
const AHEAD_DAYS = 7;

function dayLabel(date: IsoDate) {
  const d = toDate(date);
  return `${WEEKDAYS[d.getUTCDay()]!.slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/**
 * Una entrada por día desde `today` hasta el último día con curva (lo de después de hoy es
 * la forma prevista con lo planificado, como en la pantalla Forma).
 */
export function buildFormWidget(pmc: WidgetPmcDay[], today: IsoDate): FormWidgetEntry[] {
  const sorted = [...pmc].sort((a, b) => a.date.localeCompare(b.date));
  const entries: FormWidgetEntry[] = [];
  for (const day of sorted) {
    if (day.date < today) continue;
    const from = addDays(day.date, -(HISTORY_DAYS - 1));
    const to = addDays(day.date, AHEAD_DAYS);
    const window = sorted.filter((p) => p.date >= from && p.date <= to);
    const split = window.findIndex((p) => p.projected);
    const values = window.flatMap((p) => [p.ctl, p.atl, p.tsb]);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = Math.max(2, (hi - lo) * 0.08);
    const status = formStatus(day.tsb);
    const r1 = (x: number) => Math.round(x * 10) / 10;
    entries.push({
      date: day.date,
      props: {
        signedIn: true,
        dayLabel: dayLabel(day.date),
        ctl: Math.round(day.ctl),
        atl: Math.round(day.atl),
        tsb: Math.round(day.tsb),
        tsbText: signedInt(day.tsb),
        status,
        label: FORM_STATES[status].label,
        color: FORM_STATES[status].color,
        ctlSeries: window.map((p) => r1(p.ctl)),
        atlSeries: window.map((p) => r1(p.atl)),
        tsbSeries: window.map((p) => r1(p.tsb)),
        split: split < 0 ? window.length : split,
        min: Math.floor(lo - pad),
        max: Math.ceil(hi + pad),
        ring: Math.max(0, Math.min(1, (day.tsb + 40) / 70)),
      },
    });
  }
  return entries;
}

// ── Semana ───────────────────────────────────────────────────────────────────────

/** Actividad sin entreno planificado (cuenta como hecha). */
export interface WidgetActivityInput {
  id: string;
  sport: Sport;
  title: string | null;
  durationS: number;
  tss: number | null;
}

export interface WidgetWeekDayInput {
  date: IsoDate;
  workouts: WidgetWorkoutInput[];
  activities: WidgetActivityInput[];
}

export type WeekItemState = "completed" | "planned" | "missed";

export interface WeekWidgetProps {
  signedIn: boolean;
  /** "SEMANA 51 · 14–20 DIC". */
  header: string;
  tssDone: number;
  tssPlanned: number;
  /** "5:40 de 8:15 h". */
  hours: string;
  /** "4 de 6 hechos". */
  doneText: string;
  /** TSS hecho frente al planificado, de 0 a 1 (barra y anillo). */
  pct: number;
  /** "65%" (sin tope: puede pasar de 100). */
  pctText: string;
  days: {
    letter: string;
    num: string;
    today: boolean;
    dots: { color: string; state: WeekItemState }[];
  }[];
  /** Filas del grande: un entreno (o actividad suelta) por fila. */
  rows: {
    key: string;
    /** "Lun" en la primera fila del día; "" en las demás. */
    day: string;
    today: boolean;
    title: string;
    color: string;
    dur: string;
    state: WeekItemState;
    /** Color del icono de hecho (el del cumplimiento). */
    stateColor: string;
    /** Abrir: el entreno o la actividad. */
    url: string;
  }[];
  /** Filas que no caben en el grande. */
  moreRows: number;
  /** Horas hechas por deporte: "Carrera 2:10". */
  sports: { label: string; color: string; dur: string }[];
}

export interface WeekWidgetEntry {
  date: IsoDate;
  props: WeekWidgetProps;
}

export const SIGNED_OUT_WEEK_WIDGET: WeekWidgetProps = {
  signedIn: false,
  header: "",
  tssDone: 0,
  tssPlanned: 0,
  hours: "",
  doneText: "",
  pct: 0,
  pctText: "0%",
  days: [],
  rows: [],
  moreRows: 0,
  sports: [],
};

const DAY_LETTERS = ["L", "M", "X", "J", "V", "S", "D"];
const DAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MAX_ROWS = 9;
const COMPLIANCE_COLORS = { green: "#16a34a", yellow: "#ca8a04", orange: "#ea580c" } as const;

const SPORT_SHORT: Partial<Record<Sport, string>> = { bike: "Bici", mtb: "Bici", swim: "Nado" };
const sportGroup = (s: Sport): Sport => (s === "mtb" ? "bike" : s);

/** Número de semana ISO (la que contiene el jueves). */
export function isoWeek(date: IsoDate): number {
  const thursday = addDays(startOfWeek(date), 3);
  const jan1 = `${thursday.slice(0, 4)}-01-01`;
  return Math.floor(diffDays(thursday, jan1) / 7) + 1;
}

/** "5:40" (horas:minutos), también por debajo de una hora ("0:45"). */
function hm(seconds: number) {
  const m = Math.round(seconds / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

function weekProps(byDate: Map<IsoDate, WidgetWeekDayInput>, today: IsoDate): WeekWidgetProps {
  const monday = startOfWeek(today);
  const sunday = addDays(monday, 6);
  const m1 = toDate(monday);
  const m2 = toDate(sunday);
  const range =
    m1.getUTCMonth() === m2.getUTCMonth()
      ? `${m1.getUTCDate()}–${m2.getUTCDate()} ${MONTHS[m2.getUTCMonth()]}`
      : `${m1.getUTCDate()} ${MONTHS[m1.getUTCMonth()]}–${m2.getUTCDate()} ${MONTHS[m2.getUTCMonth()]}`;

  let tssDone = 0;
  let tssPlanned = 0;
  let durDone = 0;
  let durPlanned = 0;
  let done = 0;
  let total = 0;
  const bySport = new Map<Sport, number>();
  const days: WeekWidgetProps["days"] = [];
  const rows: WeekWidgetProps["rows"] = [];

  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    const day = byDate.get(date) ?? { date, workouts: [], activities: [] };
    const isToday = date === today;
    const dots: WeekWidgetProps["days"][number]["dots"] = [];
    let first = true;
    const pushRow = (r: Omit<WeekWidgetProps["rows"][number], "day" | "today">) => {
      rows.push({ ...r, day: first ? DAY_SHORT[i]! : "", today: isToday });
      first = false;
    };
    for (const w of day.workouts) {
      total++;
      const goal = expectedLoad({ tss: w.plannedTss, durationS: w.plannedDurationS }, w.activity);
      tssPlanned += goal.tss;
      durPlanned += goal.durationS;
      const color = widgetSportColor(w.sport);
      // Lo de días que aún no han llegado está pendiente aunque el calendario diga otra cosa.
      const state: WeekItemState = w.status === "completed" && w.activity ? "completed" : w.status === "missed" ? "missed" : "planned";
      if (state === "completed") {
        done++;
        tssDone += w.activity!.tss ?? 0;
        durDone += w.activity!.durationS;
        bySport.set(sportGroup(w.sport), (bySport.get(sportGroup(w.sport)) ?? 0) + w.activity!.durationS);
      }
      dots.push({ color, state });
      const d = widgetDuration(state === "completed" ? w.activity!.durationS : w.plannedDurationS);
      pushRow({
        key: w.id,
        title: w.title || SPORT_LABELS[w.sport],
        color,
        dur: d.unit === "min" ? `${d.big} min` : d.unit ? d.big : "",
        state,
        stateColor: state === "completed" ? COMPLIANCE_COLORS[w.compliance?.color ?? "green"] : state === "missed" ? "#dc2626" : "",
        url: `trainiq://workout/${encodeURIComponent(w.id)}`,
      });
    }
    for (const a of day.activities) {
      tssDone += a.tss ?? 0;
      durDone += a.durationS;
      // Sin plan: cuenta también en lo previsto.
      tssPlanned += a.tss ?? 0;
      durPlanned += a.durationS;
      bySport.set(sportGroup(a.sport), (bySport.get(sportGroup(a.sport)) ?? 0) + a.durationS);
      const color = widgetSportColor(a.sport);
      dots.push({ color, state: "completed" });
      const d = widgetDuration(a.durationS);
      pushRow({
        key: a.id,
        title: a.title || activityLabel(a),
        color,
        dur: d.unit === "min" ? `${d.big} min` : d.unit ? d.big : "",
        state: "completed",
        stateColor: COMPLIANCE_COLORS.green,
        url: `trainiq://activity/${encodeURIComponent(a.id)}`,
      });
    }
    const n = toDate(date);
    days.push({ letter: DAY_LETTERS[i]!, num: String(n.getUTCDate()), today: isToday, dots: dots.slice(0, 3) });
  }

  const ratio = tssPlanned > 0 ? tssDone / tssPlanned : 0;
  const pct = Math.min(1, ratio);
  const sports = [...bySport.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([sport, s]) => ({ label: SPORT_SHORT[sport] ?? SPORT_LABELS[sport], color: widgetSportColor(sport), dur: hm(s) }));

  return {
    signedIn: true,
    header: `SEMANA ${isoWeek(today)} · ${range.toUpperCase()}`,
    tssDone: Math.round(tssDone),
    tssPlanned: Math.round(tssPlanned),
    hours: durPlanned > 0 ? `${hm(durDone)} de ${hm(durPlanned)} h` : `${hm(durDone)} h`,
    doneText: `${done} de ${total} hechos`,
    pct,
    // El anillo se llena al 100 %; el texto dice lo que haya (p. ej. 146 %).
    pctText: `${Math.round(ratio * 100)}%`,
    days,
    rows: rows.slice(0, MAX_ROWS),
    moreRows: Math.max(0, rows.length - MAX_ROWS),
    sports,
  };
}

/** Una entrada por día desde `today` hasta el último día de `days` (la semana de cada día). */
export function buildWeekWidget(days: WidgetWeekDayInput[], today: IsoDate): WeekWidgetEntry[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const last = days.reduce((m, d) => (d.date > m ? d.date : m), today);
  const entries: WeekWidgetEntry[] = [];
  for (let date = today; date <= last; date = addDays(date, 1)) entries.push({ date, props: weekProps(byDate, date) });
  return entries;
}

// ── Live Activity del modo entreno de fuerza ─────────────────────────────────────

/** Entreno de fuerza en curso tal como lo guarda la app (`lib/liveWorkout.ts`). */
export interface StrengthLiveInput {
  id: string;
  title: string;
  startedAt: string;
  pausedMs: number;
  pausedAt: number | null;
  live: LiveSession;
  rest: { until: number; total: number } | null;
  skipped: string[];
}

/** La siguiente serie por hacer y el recuento de series. */
export interface NextLiveSet {
  exercise: string | null;
  set: { n: number; of: number } | null;
  /** "12 kg × 10", "× 10" o "45 s". */
  detail: string | null;
  doneSets: number;
  totalSets: number;
}

export function nextLiveSet(live: LiveSession, skipped: string[] = []): NextLiveSet {
  let doneSets = 0;
  let totalSets = 0;
  let exercise: string | null = null;
  let set: NextLiveSet["set"] = null;
  let detail: string | null = null;
  const skip = new Set(skipped);
  for (const block of live.blocks) {
    const rounds = Math.max(0, ...block.exercises.map((e) => e.sets.length));
    // En superseries y circuitos se alternan los ejercicios por rondas.
    for (let r = 0; r < rounds; r++) {
      for (const ex of block.exercises) {
        const s = ex.sets[r];
        if (!s) continue;
        totalSets++;
        if (s.done) doneSets++;
        else if (!exercise && !skip.has(s.key)) {
          exercise = ex.name;
          set = { n: r + 1, of: ex.sets.length };
          const kg = s.loadKg != null ? `${String(s.loadKg).replace(".", ",")} kg` : null;
          detail = s.reps != null ? (kg ? `${kg} × ${s.reps}` : `× ${s.reps}`) : s.durationS != null ? `${s.durationS} s` : kg;
        }
      }
    }
  }
  return { exercise, set, detail, doneSets, totalSets };
}

export interface StrengthLiveProps {
  id: string;
  /** Nombre del entreno. */
  title: string;
  /** Ejercicio de la siguiente serie, o "Todo hecho". */
  exercise: string;
  /** "Serie 3 de 4 · 12 kg × 10". */
  setLine: string;
  /** "9 de 20 series". */
  sets: string;
  /** Series hechas, de 0 a 1. */
  progress: number;
  /** Desde cuándo cuenta el reloj del entreno (ms, ya descontadas las pausas). */
  clockFrom: number;
  /** Pausado desde (ms), o 0. */
  pausedAt: number;
  /** Fin del descanso (ms), o 0 si no hay descanso. */
  restUntil: number;
  /** Duración del descanso (s). */
  restTotal: number;
}

export function strengthLiveProps(p: StrengthLiveInput, now = Date.now()): StrengthLiveProps {
  const next = nextLiveSet(p.live, p.skipped);
  const resting = p.rest && p.rest.until > now && !p.pausedAt;
  return {
    id: p.id,
    title: p.title,
    exercise: next.exercise ?? "Todo hecho",
    setLine: next.set ? [`Serie ${next.set.n} de ${next.set.of}`, next.detail].filter(Boolean).join(" · ") : "Pulsa «Finalizar entrenamiento»",
    sets: `${next.doneSets} de ${next.totalSets} series`,
    progress: next.totalSets ? next.doneSets / next.totalSets : 0,
    clockFrom: Date.parse(p.startedAt) + p.pausedMs,
    pausedAt: p.pausedAt ?? 0,
    restUntil: resting ? p.rest!.until : 0,
    restTotal: resting ? p.rest!.total : 0,
  };
}

