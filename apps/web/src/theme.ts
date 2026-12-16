import { useSyncExternalStore } from "react";

/** Preferencia de tema: la del sistema o una fija. Se guarda en localStorage. */
export type ThemePref = "system" | "light" | "dark";
export type Theme = "light" | "dark";

/** Misma clave que el script inline de index.html, que aplica el tema antes de pintar. */
const KEY = "trainiq-theme";
const DARK = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function systemTheme(): Theme {
  return window.matchMedia(DARK).matches ? "dark" : "light";
}

export function resolveTheme(pref: ThemePref = getThemePref()): Theme {
  return pref === "system" ? systemTheme() : pref;
}

/** Pone `data-theme` y `color-scheme` en <html>. */
export function applyTheme(pref: ThemePref = getThemePref()) {
  const t = resolveTheme(pref);
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
}

export function setThemePref(p: ThemePref) {
  try {
    if (p === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    // Sin localStorage (modo privado): se aplica solo en esta pestaña.
  }
  applyTheme(p);
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const m = window.matchMedia(DARK);
  // Si la preferencia es «sistema», sigue los cambios del sistema operativo.
  const onSystem = () => {
    if (getThemePref() === "system") applyTheme("system");
    cb();
  };
  // Otra pestaña cambió la preferencia.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    applyTheme();
    cb();
  };
  m.addEventListener("change", onSystem);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    m.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onStorage);
  };
}

/** Preferencia actual y su setter. */
export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const pref = useSyncExternalStore(subscribe, getThemePref, () => "system" as ThemePref);
  return [pref, setThemePref];
}

/** Tema efectivo ("light" | "dark"), atento a los cambios del sistema y de la preferencia. */
export function useResolvedTheme(): Theme {
  return useSyncExternalStore(subscribe, () => resolveTheme(), () => "light" as Theme);
}
