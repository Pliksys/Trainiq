import type { LiveSession } from "@trainiq/core";
import { File, Paths } from "expo-file-system";
import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Entrenos de fuerza o movilidad en curso, guardados en el móvil: se puede salir al
 * calendario (o cerrar la app) y el entreno sigue donde estaba, con el reloj en marcha.
 */
export type InProgress = {
  id: string;
  title: string;
  startedAt: string;
  pausedMs: number;
  pausedAt: number | null;
  live: LiveSession;
  rest: { until: number; total: number } | null;
  skipped: string[];
  view: "list" | "card";
};

type Store = Record<string, InProgress>;

const FILE_NAME = "entrenos-en-curso.json";
let cache: Store | null = null;
const listeners = new Set<() => void>();

function file() {
  return new File(Paths.document, FILE_NAME);
}

function read(): Store {
  if (cache) return cache;
  try {
    const f = file();
    cache = f.exists ? (JSON.parse(f.textSync()) as Store) : {};
  } catch {
    cache = {};
  }
  return cache;
}

function write(next: Store) {
  cache = next;
  try {
    const f = file();
    if (!f.exists) f.create();
    f.writeSync(JSON.stringify(next));
  } catch {
    // Sin disco no se pierde nada de la sesión abierta: sigue en memoria.
  }
  listeners.forEach((l) => l());
}

export function getInProgress(id: string): InProgress | null {
  return read()[id] ?? null;
}

export function saveInProgress(p: InProgress) {
  write({ ...read(), [p.id]: p });
}

export function clearInProgress(id: string) {
  const cur = read();
  if (!cur[id]) return;
  const { [id]: _, ...rest } = cur;
  write(rest);
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Todos los entrenos en curso (para `useSyncExternalStore`: el mismo objeto mientras no cambie). */
export const allInProgress = read;
export const subscribeInProgress = subscribe;

/** El entreno en curso con ese id (o null), y se actualiza al cambiar. */
export function useInProgress(id: string | undefined): InProgress | null {
  const store = useSyncExternalStore(subscribe, read, read);
  return id ? store[id] ?? null : null;
}

/** Segundos de entreno (sin las pausas). */
export function elapsedOf(p: Pick<InProgress, "startedAt" | "pausedMs" | "pausedAt">, now = Date.now()) {
  return Math.max(0, ((p.pausedAt ?? now) - Date.parse(p.startedAt) - p.pausedMs) / 1000);
}

/** Reloj que avanza cada `ms` mientras `active`. */
export function useTick(active: boolean, ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}
