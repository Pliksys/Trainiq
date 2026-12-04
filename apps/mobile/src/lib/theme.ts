import { useColorScheme } from "react-native";
import type { Sport } from "@trainiq/core";

/** Paleta de la web (styles.css) con variante oscura. */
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
const dark: typeof light = {
  bg: "#000000",
  panel: "#1c1c1e",
  text: "#f1f5f9",
  muted: "#94a3b8",
  border: "#2c2c2e",
  accent: "#3b82f6",
  accentSoft: "#1e3a8a",
  danger: "#f87171",
  ok: "#4ade80",
  warn: "#fbbf24",
  missed: "#f87171",
};
export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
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
