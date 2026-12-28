import { dehydrate, hydrate, onlineManager, type QueryClient } from "@tanstack/react-query";
import type { StrengthResult } from "@trainiq/core";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

/**
 * Modo sin conexión (solo JS): lo último que ha cargado la app se guarda en un fichero y se
 * enseña al abrirla sin red, con una franja «Sin conexión · datos de hace X». El final de
 * un entreno hecho sin conexión queda «pendiente de enviar» y se manda solo al volver.
 */

const CACHE_FILE = "datos-sin-conexion.json";
const PENDING_FILE = "pendiente-de-enviar.json";
/** Consultas que no se guardan (búsquedas y datos de administración). */
const SKIP = new Set(["places", "admin", "exercise-search", "foods"]);
/** Lo guardado sirve hasta una semana. */
const MAX_AGE_MS = 7 * 24 * 3600_000;

export type CompleteInput = { result: StrengthResult; rpe?: number | null; feel?: number | null; athleteNotes?: string | null; hr?: (number | null)[] | null };
export type Pending = { id: string; title: string; at: string; input: CompleteInput };

let offline = false;
let savedAt: number | null = null;
let pending: Pending[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function readJson<T>(name: string): T | null {
  try {
    const f = new File(Paths.document, name);
    return f.exists ? (JSON.parse(f.textSync()) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(name: string, data: unknown) {
  try {
    const f = new File(Paths.document, name);
    if (!f.exists) f.create();
    f.writeSync(JSON.stringify(data));
  } catch {
    // Sin disco no pasa nada: la app sigue con lo que tiene en memoria.
  }
}

function remove(name: string) {
  try {
    const f = new File(Paths.document, name);
    if (f.exists) f.delete();
  } catch {
    // Nada.
  }
}

// ── Estado de la conexión ─────────────────────────────────────────────────────────

let probe: ReturnType<typeof setInterval> | null = null;
let healthUrl = "";
let onBackOnline: (() => void) | null = null;

async function ping(): Promise<boolean> {
  try {
    const res = await fetch(healthUrl, { signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Lo llama el cliente de la API tras cada petición. */
export function reportNetwork(ok: boolean) {
  if (ok === !offline) return;
  offline = !ok;
  onlineManager.setOnline(ok);
  emit();
  if (offline && !probe) {
    // Sin red: se prueba cada 15 s (y al volver la app a primer plano).
    probe = setInterval(() => void ping().then((up) => up && reportNetwork(true)), 15_000);
  } else if (!offline && probe) {
    clearInterval(probe);
    probe = null;
    onBackOnline?.();
  }
}

// ── Caché en disco ────────────────────────────────────────────────────────────────

type Saved = { savedAt: number; version?: string; state: ReturnType<typeof dehydrate> };

/** Versión de la app, también con una actualización en caliente. */
const VERSION = Constants.expoConfig?.version;
/** Lo que no se aprovecha si lo guardó otra versión: puede faltarle lo que la nueva espera. */
const SAME_VERSION = new Set(["nutrition"]);

/**
 * Restaura en el `QueryClient` lo guardado (al arrancar, antes de pintar nada). El calendario y los
 * entrenos valen aunque la app se haya actualizado: sin red, hacen falta igual.
 */
export function restoreOffline(qc: QueryClient) {
  const saved = readJson<Saved>(CACHE_FILE);
  if (saved && Date.now() - saved.savedAt < MAX_AGE_MS) {
    const queries = saved.version === VERSION ? saved.state.queries : saved.state.queries.filter((q) => !SAME_VERSION.has(String(q.queryKey[0])));
    hydrate(qc, { ...saved.state, queries });
    savedAt = saved.savedAt;
  }
  pending = readJson<Pending[]>(PENDING_FILE) ?? [];
}

/**
 * Va guardando lo que carga la app (cada pocos segundos, solo lo que llegó bien) y envía lo
 * pendiente al volver la conexión (`also`: lo pendiente de otros, como los pesajes). Devuelve la función para parar.
 */
export function startOffline(qc: QueryClient, apiUrl: string, flush: (p: Pending) => Promise<void>, also: () => void = () => {}): () => void {
  healthUrl = `${apiUrl}/healthz`;

  let timer: ReturnType<typeof setTimeout> | null = null;
  const persist = () => {
    timer = null;
    // Sin conexión no se reescribe: lo de disco es lo último bueno.
    if (offline) return;
    const state = dehydrate(qc, { shouldDehydrateQuery: (q) => q.state.status === "success" && !SKIP.has(String(q.queryKey[0])) });
    savedAt = Date.now();
    writeJson(CACHE_FILE, { savedAt, version: VERSION, state } satisfies Saved);
    emit();
  };
  const unsub = qc.getQueryCache().subscribe((e) => {
    if (e.type === "updated" && e.action.type === "success" && !timer) timer = setTimeout(persist, 3000);
  });

  const sendPending = async () => {
    for (const p of [...pending]) {
      try {
        await flush(p);
        pending = pending.filter((x) => x.id !== p.id);
        writeJson(PENDING_FILE, pending);
        emit();
      } catch {
        return;
      }
    }
  };
  onBackOnline = () => {
    void sendPending();
    also();
  };
  also();
  if (pending.length) void sendPending();
  const app = AppState.addEventListener("change", (s) => {
    if (s === "active" && offline) void ping().then((up) => up && reportNetwork(true));
  });

  return () => {
    unsub();
    app.remove();
    if (timer) clearTimeout(timer);
    onBackOnline = null;
  };
}

/** Tras un fallo al pintar: fuera los datos cargados, por si son la causa (lo pendiente de enviar se queda). */
export function dropSaved(qc: QueryClient) {
  qc.clear();
  remove(CACHE_FILE);
  savedAt = null;
}

/** Al cerrar sesión: fuera los datos guardados (no lo pendiente de otro usuario tampoco). */
export function clearOffline() {
  remove(CACHE_FILE);
  remove(PENDING_FILE);
  savedAt = null;
  pending = [];
  emit();
}

/** Guarda el final de un entreno para enviarlo al volver la conexión. */
export function queueCompletion(p: Pending) {
  pending = [...pending.filter((x) => x.id !== p.id), p];
  writeJson(PENDING_FILE, pending);
  emit();
}

/** Error de red (no del servidor): sin conexión. */
export function isNetworkError(e: unknown): boolean {
  return offline || (e instanceof TypeError && /network|fetch|internet/i.test(e.message));
}

export function isOffline() {
  return offline;
}

/** { offline, savedAt, pending } reactivo. */
export function useOffline() {
  useSyncExternalStore(subscribe, () => `${offline}|${savedAt}|${pending.length}`);
  return { offline, savedAt, pending };
}

/** «hace 5 min», «hace 2 h», «hace 3 días». */
export function ago(ts: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - ts) / 60_000));
  if (m < 1) return "ahora mismo";
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} ${d === 1 ? "día" : "días"}`;
}
