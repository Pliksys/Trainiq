/**
 * La semana como una cordillera (Calendario): una cumbre por día, tan alta como su carga. Aquí van
 * la carga de cada día y la geometría, para que la web y la app dibujen lo mismo.
 */
import type { Sport } from "./sports.js";

export interface RidgeDay {
  workouts: { sport: Sport; status: string; plannedTss: number | null; activity: { tss: number | null } | null }[];
  activities: { sport: Sport; tss: number | null }[];
}

export interface DayLoad {
  /** TSS hecho. */
  done: number;
  /** TSS de lo que queda por hacer (lo que ya no se hizo no cuenta). */
  pending: number;
  /** Deporte con más carga: da el color de la cumbre. */
  sport: Sport | null;
}

export function dayLoad(day: RidgeDay | undefined): DayLoad {
  const out: DayLoad = { done: 0, pending: 0, sport: null };
  let top = -1;
  const add = (kind: "done" | "pending", sport: Sport, tss: number | null) => {
    out[kind] += tss ?? 0;
    if ((tss ?? 0) > top) {
      top = tss ?? 0;
      out.sport = sport;
    }
  };
  for (const w of day?.workouts ?? []) {
    if (w.activity) add("done", w.sport, w.activity.tss);
    else if (w.status !== "missed") add("pending", w.sport, w.plannedTss);
  }
  for (const a of day?.activities ?? []) add("done", a.sport, a.tss);
  return out;
}

export type RidgePoint = [x: number, y: number];

/** Perfil con una cumbre por valor (`heights`, en las unidades del dibujo). `sharp`: más alto, más estrechas. */
export function ridge(heights: number[], width: number, height: number, sharp = 2.1, samples = 320): RidgePoint[] {
  const step = width / Math.max(1, heights.length);
  const out: RidgePoint[] = [];
  for (let k = 0; k <= samples; k++) {
    const x = (k / samples) * width;
    let y = 0;
    heights.forEach((h, i) => {
      if (h <= 0) return;
      const u = Math.abs(x - (i + 0.5) * step) / step;
      // Rugosidad que se apaga en la cumbre: la altura exacta es la de la carga.
      const rough = Math.min(1, u * 5);
      const wave = 1 + rough * (0.09 * Math.sin((x / width) * 176 + i * 2) + 0.05 * Math.sin((x / width) * 496 + i));
      y = Math.max(y, h * Math.exp(-Math.pow(u * sharp, 1.55)) * wave);
    });
    out.push([x, height - y]);
  }
  return out;
}

const point = ([x, y]: RidgePoint) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** Trazo del perfil (SVG), sin los tramos a ras de suelo. */
export function ridgeLine(points: RidgePoint[], height: number): string {
  let out = "";
  let on = false;
  for (const p of points) {
    const up = height - p[1] > 1.2;
    if (up) out += (on ? "L" : "M") + point(p);
    on = up;
  }
  return out;
}

/** Relleno del perfil hasta el suelo (SVG). */
export function ridgeArea(points: RidgePoint[], height: number): string {
  if (!points.length) return "";
  return `M${points.map(point).join("L")}L${points.at(-1)![0].toFixed(1)} ${height}L${points[0]![0].toFixed(1)} ${height}Z`;
}
