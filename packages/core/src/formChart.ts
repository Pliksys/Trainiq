/**
 * La evolución de la forma como un perfil de montaña (pantalla Forma): el estado físico relleno, la
 * fatiga por encima y, en una banda debajo, la forma. Aquí va la geometría, para que la web y la app
 * dibujen lo mismo.
 */
import { diffDays } from "./dates.js";
import { FORM_STATES, eventFormTarget, type FormStatus } from "./form.js";

export interface FormPoint {
  date: string;
  ctl: number;
  atl: number;
  tsb: number;
}

export interface FormChart {
  /** Lo real, hasta hoy, y lo previsto con lo planificado (vacío si no hay). */
  past: { area: string; ctl: string; atl: string };
  next: { area: string; ctl: string; atl: string };
  tsb: string;
  /** Franja de la forma recomendada para competir, en la banda de la forma. */
  ideal: { y: number; height: number };
  /** Posición de un día, de 0 a 1 (null fuera del gráfico). */
  at: (date: string) => number | null;
  /** Primer día de cada mes que cabe en el eje. */
  months: { date: string; x: number }[];
}

/** Forma recomendada el día de una carrera importante. */
const IDEAL = eventFormTarget("A")!;

export function formChart(points: readonly FormPoint[], today: string, width: number, height: number, band: number): FormChart {
  const n = points.length;
  const x = (i: number) => (i / Math.max(1, n - 1)) * width;
  const top = Math.max(20, ...points.map((p) => Math.max(p.ctl, p.atl)));
  const y = (v: number) => height - (Math.max(0, v) / top) * height * 0.88;
  const reach = Math.max(35, ...points.map((p) => Math.abs(p.tsb))) * 1.08;
  const yt = (v: number) => band / 2 - (v / reach) * (band / 2);
  const now = points.findIndex((p) => p.date === today);
  const last = now < 0 ? n - 1 : now;
  const line = (from: number, to: number, f: (p: FormPoint) => number) => {
    if (to <= from) return "";
    return `M${points.slice(from, to + 1).map((p, k) => `${x(from + k).toFixed(1)} ${f(p).toFixed(1)}`).join("L")}`;
  };
  const part = (from: number, to: number) => {
    const ctl = line(from, to, (p) => y(p.ctl));
    return { ctl, atl: line(from, to, (p) => y(p.atl)), area: ctl && `${ctl}L${x(to).toFixed(1)} ${height}L${x(from).toFixed(1)} ${height}Z` };
  };
  return {
    past: part(0, last),
    next: part(last, n - 1),
    tsb: line(0, n - 1, (p) => yt(p.tsb)),
    ideal: { y: yt(IDEAL.max), height: yt(IDEAL.min) - yt(IDEAL.max) },
    at: (date) => {
      const i = n ? diffDays(date, points[0]!.date) : -1;
      return i >= 0 && i < n ? i / Math.max(1, n - 1) : null;
    },
    months: points.flatMap((p, i) => (i === 0 || p.date.endsWith("-01") ? [{ date: p.date, x: i / Math.max(1, n - 1) }] : [])).filter((m, k, all) => k > 0 || !all[1] || all[1].x - m.x > 0.06),
  };
}

/** Los estados de forma de más cargado a más descansado, con su tramo de TSB (`formStatus`). */
export const FORM_SCALE: { status: FormStatus; from: number; to: number }[] = [
  { status: "high_risk", from: -50, to: -30 },
  { status: "optimal", from: -30, to: -10 },
  { status: "neutral", from: -10, to: 5 },
  { status: "fresh", from: 5, to: 25 },
  { status: "transition", from: 25, to: 45 },
];

/** Lugar de un TSB en la escala, de 0 a 1; lo que se sale se queda en el borde. */
export function formScaleAt(tsb: number): number {
  const from = FORM_SCALE[0]!.from;
  const to = FORM_SCALE.at(-1)!.to;
  return Math.min(1, Math.max(0, (tsb - from) / (to - from)));
}

export const formScaleSteps = () => FORM_SCALE.map((s) => ({ ...s, ...FORM_STATES[s.status], span: s.to - s.from }));
