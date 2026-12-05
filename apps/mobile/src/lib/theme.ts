import type { Sport } from "@trainiq/core";

/** Paleta de la web (styles.css). La app va siempre en modo claro (app.json: userInterfaceStyle). */
const light = {
  bg: "#f2f2f7",
  panel: "#ffffff",
  text: "#0f172a",
  muted: "#64748b",
  border: "#e2e8f0",
  accent: "#2563eb",
  accentSoft: "#dbeafe",
  danger: "#dc2626",
  ok: "#16a34a",
  warn: "#d97706",
  missed: "#ef4444",
};
export type Colors = typeof light;

export function useColors(): Colors {
  return light;
}

const SPORT_COLORS: Partial<Record<Sport, string>> = {
  run: "#f97316",
  bike: "#22c55e",
  mtb: "#22c55e",
  swim: "#0ea5e9",
  strength: "#a855f7",
  mobility: "#a855f7",
};
export const sportColor = (s: Sport | null | undefined) => (s && SPORT_COLORS[s]) || "#64748b";

/** Colores de cumplimiento como TrainingPeaks (fondo de la tarjeta y acento). */
export const COMPLIANCE = {
  green: { fg: "#16a34a", bg: "#dcfce7" },
  yellow: { fg: "#ca8a04", bg: "#fef9c3" },
  orange: { fg: "#ea580c", bg: "#ffedd5" },
  missed: { fg: "#dc2626", bg: "#fee2e2" },
} as const;
export type ComplianceKey = keyof typeof COMPLIANCE;
