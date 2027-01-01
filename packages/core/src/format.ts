/** Formateo para mostrar en la web, el móvil y las respuestas del MCP. */

import type { StepDuration, StepKind, StepTarget } from "./structure.js";
import type { StrengthSet } from "./strength.js";

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Ritmo en s/km (o s/100 m) a "m:ss". */
export function formatPace(secondsPerUnit: number | null | undefined): string {
  if (!secondsPerUnit || !Number.isFinite(secondsPerUnit)) return "—";
  const s = Math.round(secondsPerUnit);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "4:30" -> 270. Devuelve null si no es válido. */
export function parsePace(text: string): number | null {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(text.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Número con decimales y coma: «3,42». */
export const decimal = (n: number, digits: number) => n.toFixed(digits).replace(".", ",");

export function formatDistance(meters: number | null | undefined): string {
  if (meters == null) return "—";
  return meters >= 1000 ? `${decimal(meters / 1000, meters >= 10_000 ? 1 : 2)} km` : `${Math.round(meters)} m`;
}

// ── Descripción de pasos y series (vista de solo lectura: móvil, MCP) ──────────────

export const STEP_KIND_LABELS: Record<StepKind, string> = {
  warmup: "Calentamiento",
  active: "Trabajo",
  recovery: "Recuperación",
  rest: "Descanso",
  cooldown: "Vuelta a la calma",
  other: "Otro",
};

/** "10:00", "400 m", "Hasta pulsar vuelta". */
/** "10 min", "1 h 40 min", "45 s", "2 min 30 s" (pasos, como en TrainingPeaks). */
export function formatDurationWords(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (r || !parts.length) parts.push(`${r} s`);
  return parts.join(" ");
}

export function describeDuration(d: StepDuration): string {
  if (d.type === "time") return formatDuration(d.seconds);
  if (d.type === "distance") return formatDistance(d.meters);
  return "Hasta pulsar vuelta";
}

const range = (low: number, high: number, f: (n: number) => string, suffix = "") =>
  (low === high || !high ? f(low) : `${f(low)}–${f(high)}`) + suffix;
const pct = (n: number) => String(Math.round(n * 100));

/**
 * Objetivo legible: "88–94 % FTP", "Z2 pulso", "4:30–4:45 /km". El ritmo de natación va
 * por 100 m.
 */
export function describeTarget(t: StepTarget, sport?: string): string {
  const paceUnit = sport === "swim" ? "/100m" : "/km";
  switch (t.unit) {
    case "pct_ftp":
      return range(t.low, t.high, pct, " % FTP");
    case "pct_lthr":
      return range(t.low, t.high, pct, " % FC umbral");
    case "pct_max_hr":
      return range(t.low, t.high, pct, " % FC máx");
    case "pct_threshold_pace":
      return range(t.low, t.high, pct, " % ritmo umbral");
    case "pct_css":
      return range(t.low, t.high, pct, " % CSS");
    case "watts":
      return range(t.low, t.high, (n) => String(Math.round(n)), " W");
    case "bpm":
      return range(t.low, t.high, (n) => String(Math.round(n)), " ppm");
    case "rpm":
      return range(t.low, t.high, (n) => String(Math.round(n)), " rpm");
    case "rpe":
      return `RPE ${range(t.low, t.high, (n) => String(n))}`;
    case "pace":
      // Más lento (más segundos) primero: "4:45–4:30 /km" se lee raro; se ordena.
      return range(Math.min(t.low, t.high || t.low), Math.max(t.low, t.high), formatPace, ` ${paceUnit}`);
    case "zone": {
      const m = t.metric === "power" ? "potencia" : t.metric === "pace" ? "ritmo" : "pulso";
      return `${range(t.low, t.high, (n) => `Z${n}`)} ${m}`;
    }
  }
}

/** "3 × 10 reps · 60 kg · desc. 1:30" para una serie de fuerza. */
export function describeSet(s: StrengthSet): string {
  const parts: string[] = [];
  if (s.reps) parts.push(`${s.reps} reps`);
  if (s.durationS) parts.push(formatDuration(s.durationS));
  if (s.distanceM) parts.push(formatDistance(s.distanceM));
  if (s.load?.type === "kg") parts.push(`${s.load.value} kg`);
  else if (s.load?.type === "pct_1rm") parts.push(`${Math.round(s.load.value * 100)} % 1RM`);
  else if (s.load?.type === "bodyweight") parts.push("peso corporal");
  else if (s.load?.type === "rir") parts.push(`RIR ${s.load.value}`);
  if (s.rpe) parts.push(`RPE ${s.rpe}`);
  if (s.tempo) parts.push(`tempo ${s.tempo}`);
  if (s.restS) parts.push(`desc. ${formatDuration(s.restS)}`);
  return parts.join(" · ") || "—";
}
