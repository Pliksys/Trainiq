import { type StrengthLiveProps, strengthLiveProps, widgetPlain } from "@trainiq/core";
import type { LiveActivity, LiveActivityFactory } from "expo-widgets";
import { useEffect, useSyncExternalStore } from "react";
import { allInProgress, type InProgress, subscribeInProgress } from "./liveWorkout";
import { widgetsAvailable } from "./widget";

/**
 * Live Activity del modo entreno de fuerza (`widgets/StrengthLiveActivity.tsx`): sale al
 * empezar un entreno, se actualiza en cada serie y descanso y se quita al finalizarlo o
 * descartarlo. Sigue lo que guarda el modo entreno (`liveWorkout.ts`), así que no hace falta
 * tocar la pantalla del entreno.
 */
const factory: LiveActivityFactory<StrengthLiveProps> | null = widgetsAvailable
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("../widgets/StrengthLiveActivity") as { default: LiveActivityFactory<StrengthLiveProps> }).default
  : null;

/** La actividad que lleva esta ejecución de la app y de qué entreno es. */
let current: { workoutId: string; activity: LiveActivity<StrengthLiveProps>; last: string } | null = null;

const MAX_AGE_MS = 8 * 3600_000;

function endAll() {
  for (const a of factory?.getInstances() ?? []) void a.end("immediate").catch(() => {});
  current = null;
}

/** Pone la Live Activity al día con el entreno en curso (el último empezado), o la quita. */
export function syncLiveActivity(store: Record<string, InProgress>) {
  if (!factory) return;
  try {
    // iOS no deja una Live Activity más de 8 h: un entreno a medias de otro día no la saca.
    const p = Object.values(store)
      .filter((x) => Date.now() - Date.parse(x.startedAt) < MAX_AGE_MS)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    if (!p) {
      if (current || factory.getInstances().length) endAll();
      return;
    }
    const props = widgetPlain(strengthLiveProps(p));
    // Al acabar el descanso caduca y vuelve a enseñar el tiempo del entreno.
    const stale = props.restUntil ? new Date(props.restUntil) : undefined;
    const key = JSON.stringify(props);
    if (current?.workoutId === p.id) {
      if (current.last !== key) {
        current.last = key;
        void current.activity.update(props, stale).catch(() => {});
      }
      return;
    }
    // Otro entreno, o la app se ha vuelto a abrir: se empieza de nuevo.
    endAll();
    const activity = factory.start(props, `trainiq://workout/train?id=${encodeURIComponent(p.id)}`, stale);
    current = { workoutId: p.id, activity, last: key };
  } catch {
    // Live Activities desactivadas en Ajustes (o iOS sin ellas): el entreno sigue igual.
  }
}

/** Mantiene la Live Activity mientras la app está abierta con la sesión iniciada. */
export function useLiveActivitySync() {
  const store = useSyncExternalStore(subscribeInProgress, allInProgress, allInProgress);
  useEffect(() => syncLiveActivity(store), [store]);
}

/** Al cerrar sesión. */
export function endLiveActivity() {
  if (factory) endAll();
}
