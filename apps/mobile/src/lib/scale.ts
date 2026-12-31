import type { QueryClient } from "@tanstack/react-query";
import { ApiError, type WeighIn } from "@trainiq/client";
import { MIN_WEIGHT_KG, WEIGHING_START, parseMiScale, weighingStep, weighingTimeout, type WeighInInput, type Weighing } from "@trainiq/core";
import { File, Paths } from "expo-file-system";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { api } from "./api";
import { bleAvailable, listenScale } from "./ble";
import { isNetworkError } from "./offline";

/**
 * Báscula Xiaomi (Mi Body Composition Scale): emite sus lecturas por Bluetooth sin emparejar.
 * La primera con la que te pesas se guarda en el móvil y después solo se atiende a esa. Un
 * pesaje hecho sin conexión queda pendiente y se envía al volver.
 */

type Saved = { id: string; name: string };
type Prefs = { device: Saved | null; auto: boolean };

const PREFS_FILE = "bascula.json";
const PENDING_FILE = "pesajes-pendientes.json";
/** Peso listo y sin impedancia en este tiempo (calcetines): se guarda solo el peso. */
const IMPEDANCE_MS = 15_000;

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
    // Sin disco sigue en memoria.
  }
}

// ── Báscula guardada ────────────────────────────────────────────────────────────────

const stored = readJson<Prefs>(PREFS_FILE);
let prefs: Prefs = { device: stored?.device ?? null, auto: stored?.auto ?? true };
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  writeJson(PREFS_FILE, prefs);
  listeners.forEach((l) => l());
}

export const useScale = (): Prefs => useSyncExternalStore(subscribe, () => prefs);
export const forgetScale = () => setPrefs({ device: null });
export const setAutoScale = (auto: boolean) => setPrefs({ auto });
const isMine = (id: string) => !prefs.device || prefs.device.id === id;

// ── Pesarse ─────────────────────────────────────────────────────────────────────────

/** El pesaje en curso mientras la pantalla está abierta. `restart` empieza otro. */
export function useWeighing() {
  const [weighing, setWeighing] = useState<Weighing>(WEIGHING_START);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!bleAvailable) return;
    let alive = true;
    let stop: (() => void) | null = null;
    let state = WEIGHING_START;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Si aún no hay báscula guardada, la primera a la que se sube alguien.
    let using: string | null = null;
    const apply = (next: Weighing, from?: Saved) => {
      if (next === state) return;
      if (next.phase === "measuring" && state.phase !== "measuring") timer = setTimeout(() => apply(weighingTimeout(state), from), IMPEDANCE_MS);
      else if (next.phase !== "measuring" && timer) {
        clearTimeout(timer);
        timer = null;
      }
      state = next;
      using = next.phase === "wait" ? null : (from?.id ?? using);
      if (!alive) return;
      setWeighing(next);
      if (next.phase === "done") {
        stop?.();
        if (from && !prefs.device) setPrefs({ device: { id: from.id, name: from.name } });
      }
    };
    setWeighing(WEIGHING_START);
    setError(null);
    listenScale(({ id, name, bytes }) => {
      if (!isMine(id) || (using && using !== id)) return;
      const p = parseMiScale(bytes);
      if (p) apply(weighingStep(state, p), { id, name });
    }, () => alive)
      .then((s) => {
        // Se cerró la pantalla mientras iOS pedía permiso.
        if (alive) stop = s;
        else s();
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      stop?.();
    };
  }, [round]);

  return { weighing, error, restart: useCallback(() => setRound((r) => r + 1), []) };
}

/** En Inicio: al subirse a la báscula guardada se abre el pesaje. Solo con la app en primer plano. */
export function useScaleWatch() {
  const { device, auto } = useScale();
  const id = device?.id;
  const opening = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!bleAvailable || !id || !auto) return;
      opening.current = false;
      let stop: (() => void) | null = null;
      // Cambia al parar: lo que llegue de una escucha anterior ya no vale.
      let run = 0;
      const start = () => {
        const me = ++run;
        listenScale((d) => {
          const p = d.id === id && !opening.current ? parseMiScale(d.bytes) : null;
          // Peso bailando: alguien se acaba de subir. Lo ya terminado se sigue emitiendo un rato y no cuenta.
          if (!p || p.stable || p.removed || p.weightKg < MIN_WEIGHT_KG) return;
          opening.current = true;
          router.push("/peso/pesar");
        }, () => me === run)
          .then((s) => (me === run ? (stop = s) : s()))
          // Bluetooth apagado o sin permiso: aquí no se molesta, lo dice la pantalla de pesarse.
          .catch(() => {});
      };
      const end = () => {
        run++;
        stop?.();
        stop = null;
      };
      if (AppState.currentState === "active") start();
      const sub = AppState.addEventListener("change", (s) => {
        end();
        if (s === "active") start();
      });
      return () => {
        sub.remove();
        end();
      };
    }, [id, auto]),
  );
}

// ── Guardar ─────────────────────────────────────────────────────────────────────────

export function weightChanged(qc: QueryClient) {
  for (const k of ["weight", "dashboard", "me", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
}

let pending: WeighInInput[] = readJson<WeighInInput[]>(PENDING_FILE) ?? [];
const setPending = (p: WeighInInput[]) => {
  pending = p;
  writeJson(PENDING_FILE, p);
};

/** Guarda un pesaje; null si no hay conexión y queda pendiente de enviar. */
export async function saveWeighIn(qc: QueryClient, input: WeighInInput): Promise<WeighIn | null> {
  try {
    const w = await api.weight.add(input);
    weightChanged(qc);
    return w;
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    setPending([...pending, input]);
    return null;
  }
}

/** Quita uno pendiente (no era yo). */
export const dropPendingWeighIn = (measuredAt: string) => setPending(pending.filter((p) => p.measuredAt !== measuredAt));

let sending = false;
/** Envía los pendientes; repetir uno ya enviado no lo duplica. */
export async function sendWeighIns(qc: QueryClient) {
  if (sending || !pending.length) return;
  sending = true;
  try {
    for (const p of [...pending]) {
      try {
        await api.weight.add(p);
      } catch (e) {
        // Solo se descarta lo que el servidor no admite; con cualquier otro fallo se reintenta después.
        if (!(e instanceof ApiError && e.status === 400)) return;
      }
      setPending(pending.filter((x) => x !== p));
    }
    weightChanged(qc);
  } finally {
    sending = false;
  }
}

/** Al cerrar sesión, lo pendiente no debe acabar en otra cuenta. */
export const clearWeighIns = () => setPending([]);
