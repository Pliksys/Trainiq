import type { Sport } from "@trainiq/core";
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Appearance, useColorScheme } from "react-native";

/**
 * Identidad de Trainiq (logo nuevo): marino de fondo en oscuro, cian como color principal
 * de relleno, aguamarina y verde para el progreso. En claro, el texto de acento va en cian
 * oscuro para que se lea sobre blanco.
 */
export const BRAND = {
  navy: "#0b1424",
  navyPanel: "#121e33",
  cyan: "#04c8f8",
  aqua: "#0ff2eb",
  green: "#18e88f",
} as const;

const light = {
  /** Fondo de pantalla. */
  bg: "#f4f6f9",
  /** Tarjetas y filas de lista. */
  panel: "#ffffff",
  /** Relleno secundario: controles segmentados, botones de escala sin elegir. */
  panel2: "#e9edf2",
  /** Fondo de los campos de texto dentro de una tarjeta. */
  inputBg: "#f4f6f9",
  text: "#0f1b2d",
  muted: "#64748b",
  /** Chevrons, placeholders y trazos muy suaves. */
  faint: "#b4bdc9",
  border: "#e2e8f0",
  /** Texto de acento (enlaces, «Editar», marcas). */
  accent: "#0891b2",
  /** Relleno de acento (botón principal, día elegido, FAB). */
  accentFill: BRAND.cyan,
  /** Texto sobre `accentFill`. */
  onAccent: BRAND.navy,
  /** Fondo suave de acento (fila seleccionada, avisos). */
  accentSoft: "rgba(8,145,178,0.10)",
  /** Progreso / hecho. */
  progress: BRAND.green,
  danger: "#dc2626",
  ok: "#16a34a",
  warn: "#d97706",
  missed: "#ef4444",
  /** Atleta IA (violeta). */
  ai: "#6d28d9",
  /** Texto sobre un relleno `ai`. */
  onAi: "#ffffff",
  aiText: "#7c3aed",
  aiInk: "#1e1b4b",
  aiSoft: "#f3f0ff",
  aiBorder: "#e0e7ff",
  /** Nota del día (amarillo). */
  noteBg: "#fef9c3",
  noteBgPressed: "#fef08a",
  noteBorder: "#fde68a",
  noteInk: "#713f12",
  /** Evento (azul). */
  eventBg: "#dbe4ff",
  eventBgPressed: "#cfdcff",
  eventBorder: "#b4c6fc",
  eventInk: "#1e293b",
  eventMuted: "#475569",
  /** Cuenta atrás del evento. */
  eventAccent: "#1d4ed8",
  /** Fondo de la serie en curso en el modo entrenamiento. */
  strengthSoft: "#f3e8ff",
  cardShadow: "#0f1b2d",
};
export type Colors = typeof light;

const dark: Colors = {
  bg: BRAND.navy,
  panel: BRAND.navyPanel,
  panel2: "#1b2a44",
  inputBg: "#0e192c",
  text: "#e6edf7",
  muted: "#8a9ab5",
  faint: "#4a5b7a",
  border: "#22314d",
  accent: "#22d3ee",
  accentFill: BRAND.cyan,
  onAccent: BRAND.navy,
  accentSoft: "rgba(4,200,248,0.12)",
  progress: BRAND.green,
  danger: "#f87171",
  ok: "#34d399",
  warn: "#fbbf24",
  missed: "#f87171",
  ai: "#a78bfa",
  onAi: "#1e1035",
  aiText: "#c4b5fd",
  aiInk: "#ece8ff",
  aiSoft: "rgba(139,92,246,0.14)",
  aiBorder: "rgba(139,92,246,0.30)",
  noteBg: "rgba(234,179,8,0.14)",
  noteBgPressed: "rgba(234,179,8,0.24)",
  noteBorder: "rgba(234,179,8,0.35)",
  noteInk: "#fde68a",
  eventBg: "rgba(59,130,246,0.16)",
  eventBgPressed: "rgba(59,130,246,0.26)",
  eventBorder: "rgba(96,165,250,0.35)",
  eventInk: "#e6edf7",
  eventMuted: "#a5b4cf",
  eventAccent: "#60a5fa",
  strengthSoft: "rgba(168,85,247,0.18)",
  cardShadow: "#000000",
};

export const PALETTES = { light, dark } as const;
export type Scheme = keyof typeof PALETTES;

// ── Preferencia de apariencia ──────────────────────────────────────────────────────

export type ThemePref = "system" | "light" | "dark";
export const THEME_PREF_LABELS: Record<ThemePref, string> = { system: "Sistema", light: "Claro", dark: "Oscuro" };
const PREF_KEY = "trainiq.appearance";

let pref: ThemePref = "system";
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Fuerza claro u oscuro en toda la app (también lo nativo: pestañas, alertas, teclado). */
function applyNative(p: ThemePref) {
  try {
    Appearance.setColorScheme(p === "system" ? "unspecified" : p);
  } catch {
    // En web o sin el módulo nativo basta con la paleta.
  }
}

/** Lee la preferencia guardada (llavero). Se llama una vez al arrancar. */
export async function loadThemePref(): Promise<void> {
  try {
    const v = await SecureStore.getItemAsync(PREF_KEY);
    if (v === "light" || v === "dark" || v === "system") pref = v;
  } catch {
    // Sin llavero (web): por defecto, la del sistema.
  }
  loaded = true;
  applyNative(pref);
  emit();
}

export async function setThemePref(p: ThemePref): Promise<void> {
  pref = p;
  applyNative(p);
  emit();
  try {
    await SecureStore.setItemAsync(PREF_KEY, p);
  } catch {
    // Se queda en memoria.
  }
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, () => pref);
}

export function useThemeLoaded(): boolean {
  return useSyncExternalStore(subscribe, () => loaded);
}

/** Tema efectivo: el elegido o, con «Sistema», el del iPhone. */
export function useScheme(): Scheme {
  const p = useThemePref();
  const system = useColorScheme();
  if (p !== "system") return p;
  return system === "dark" ? "dark" : "light";
}

export function useColors(): Colors {
  return PALETTES[useScheme()];
}

// ── Deportes y cumplimiento ────────────────────────────────────────────────────────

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
type ComplianceColors = Record<ComplianceKey, { fg: string; bg: string }>;

/** En oscuro, fondos translúcidos (no pastel) y el acento algo más claro. */
const COMPLIANCE_DARK: ComplianceColors = {
  green: { fg: "#22c55e", bg: "rgba(34,197,94,0.16)" },
  yellow: { fg: "#eab308", bg: "rgba(234,179,8,0.16)" },
  orange: { fg: "#f97316", bg: "rgba(249,115,22,0.17)" },
  missed: { fg: "#f87171", bg: "rgba(248,113,113,0.16)" },
};

export function useCompliance(): ComplianceColors {
  return useScheme() === "dark" ? COMPLIANCE_DARK : COMPLIANCE;
}
