import { parseHeartRate, recordHr } from "@trainiq/core";
import { File, Paths } from "expo-file-system";
import { useEffect, useSyncExternalStore } from "react";
import { bleAvailable, connectHeartRate, disconnectDevice, readBattery, type FoundDevice } from "./ble";
import { allInProgress, elapsedOf, subscribeInProgress, useTick } from "./liveWorkout";

/**
 * Pulsómetro de la app: el emparejado (se guarda en el móvil), la conexión con reintentos y
 * el pulso del entreno de fuerza en curso, una muestra por segundo. Funciona fuera de React
 * para seguir apuntando con la pantalla bloqueada o en otra pantalla de la app.
 */

type Saved = { id: string; name: string };
type Prefs = { device: Saved | null; auto: boolean };
export type HrState = Prefs & {
  connected: boolean;
  /** Se está usando (hay una pantalla o un entreno que lo pide). */
  active: boolean;
  /** Último pulso y cuándo llegó. */
  bpm: number | null;
  at: number;
  /** Ya ha dado pulso desde que se empezó a usar: si se corta, es señal perdida. */
  seen: boolean;
  battery: number | null;
  error: string | null;
};

const PREFS_FILE = "pulsometro.json";
const SAMPLES_FILE = "pulso-en-curso.json";
/** Sin lecturas en este tiempo, la señal se da por perdida. */
const STALE_MS = 10_000;
const SAVE_EVERY_MS = 10_000;
/** Un entreno a medias de otro día no enciende el pulsómetro. */
const MAX_AGE_MS = 8 * 3600_000;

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

const prefs = readJson<Prefs>(PREFS_FILE);
let state: HrState = { device: prefs?.device ?? null, auto: prefs?.auto ?? true, connected: false, active: false, bpm: null, at: 0, seen: false, battery: null, error: null };
const listeners = new Set<() => void>();

function set(patch: Partial<HrState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function setPrefs(p: Partial<Prefs>) {
  set(p);
  writeJson(PREFS_FILE, { device: state.device, auto: state.auto } satisfies Prefs);
}

// ── Conexión ────────────────────────────────────────────────────────────────────────

/** Quién lo está usando. Sin nadie, se desconecta para no gastar batería. */
const users = new Set<string>();
/** Cambia al soltar o cambiar de pulsómetro: lo pendiente de antes ya no vale. */
let run = 0;
let openId: string | null = null;
let off: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Al pasar de una pantalla a otra hay un momento sin nadie: no se corta enseguida. */
let closing: ReturnType<typeof setTimeout> | null = null;
const LINGER_MS = 4000;

function close() {
  run++;
  if (timer) clearTimeout(timer);
  timer = null;
  off?.();
  off = null;
  const id = openId;
  openId = null;
  set({ connected: false, active: false, bpm: null, seen: false, battery: null, error: null });
  if (id) void disconnectDevice(id);
}

async function open(id: string, me: number, attempt: number): Promise<void> {
  const retry = (n: number) => {
    if (me === run) timer = setTimeout(() => void open(id, me, n), Math.min(10_000, 1000 * 2 ** n));
  };
  try {
    const stop = await connectHeartRate(id, onData, () => {
      if (me !== run) return;
      off = null;
      set({ connected: false });
      retry(0);
    });
    if (me !== run) {
      stop();
      return;
    }
    off = stop;
    set({ connected: true, error: null });
    const battery = await readBattery(id);
    if (me === run) set({ battery });
  } catch (e) {
    if (me !== run) return;
    set({ connected: false, error: e instanceof Error ? e.message : String(e) });
    retry(attempt + 1);
  }
}

function sync() {
  const id = bleAvailable ? (state.device?.id ?? null) : null;
  if (closing) clearTimeout(closing);
  closing = null;
  if (!users.size && openId && openId === id) {
    closing = setTimeout(close, LINGER_MS);
    return;
  }
  if (id === openId) return;
  if (openId) close();
  if (!id || !users.size) return;
  openId = id;
  set({ active: true });
  void open(id, ++run, 0);
}

function onData(bytes: number[]) {
  const bpm = parseHeartRate(bytes);
  if (bpm == null) return;
  set({ bpm, at: Date.now(), seen: true });
  record(bpm);
}

/** Usa el pulsómetro hasta que se llame a lo devuelto. */
export function holdHeartRate(who: string): () => void {
  users.add(who);
  sync();
  return () => {
    users.delete(who);
    sync();
  };
}

export function pairHeartRate(d: FoundDevice) {
  setPrefs({ device: { id: d.id, name: d.name } });
  sync();
}

export function forgetHeartRate() {
  setPrefs({ device: null });
  sync();
}

export function setAutoHeartRate(auto: boolean) {
  setPrefs({ auto });
  syncWorkout();
}

// ── Pulso del entreno en curso ──────────────────────────────────────────────────────

let rec: { id: string; samples: (number | null)[] } | null = readJson(SAMPLES_FILE);
let savedAt = 0;

/** El entreno en curso (el último empezado), como en la Live Activity. */
const currentWorkout = () =>
  Object.values(allInProgress())
    .filter((p) => Date.now() - Date.parse(p.startedAt) < MAX_AGE_MS)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

function record(bpm: number) {
  const p = currentWorkout();
  if (!p || p.pausedAt != null) return;
  if (rec?.id !== p.id) rec = { id: p.id, samples: [] };
  recordHr(rec.samples, elapsedOf(p), bpm);
  if (Date.now() - savedAt > SAVE_EVERY_MS) {
    savedAt = Date.now();
    writeJson(SAMPLES_FILE, rec);
  }
}

/** Pulso apuntado de un entreno en curso, por segundos (vacío si no hay). */
export const workoutHr = (id: string): readonly (number | null)[] => (rec?.id === id ? rec.samples : []);

/** Con un entreno en curso el pulsómetro sigue conectado aunque se salga de su pantalla. */
function syncWorkout() {
  if (rec && !allInProgress()[rec.id]) {
    rec = null;
    writeJson(SAMPLES_FILE, null);
  }
  if (state.auto && currentWorkout()) users.add("workout");
  else users.delete("workout");
  sync();
}

/** Sigue los entrenos en curso mientras la sesión está iniciada (una vez, en la raíz). */
export function useHeartRateSync(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    syncWorkout();
    const stop = subscribeInProgress(syncWorkout);
    return () => {
      stop();
      users.delete("workout");
      sync();
    };
  }, [enabled]);
}

// ── Para las pantallas ──────────────────────────────────────────────────────────────

/** none: sin emparejar · idle: emparejado sin usar · find: buscando · on: con pulso · lost: se cortó. */
export type HeartStatus = "none" | "idle" | "find" | "on" | "lost";

export function useHeartRate(): HrState & { status: HeartStatus; lostS: number } {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  // La señal se pierde por silencio: hay que mirar el reloj aunque no llegue nada.
  const now = useTick(s.active);
  const silent = Math.max(now, s.at) - s.at;
  const fresh = s.connected && s.bpm != null && silent < STALE_MS;
  const status: HeartStatus = !s.device ? "none" : !s.active ? "idle" : fresh ? "on" : s.seen ? "lost" : "find";
  return { ...s, bpm: fresh ? s.bpm : null, status, lostS: s.seen ? Math.round(silent / 1000) : 0 };
}
