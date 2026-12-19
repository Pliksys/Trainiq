import { useQuery } from "@tanstack/react-query";
import type { CalendarResponse } from "@trainiq/client";
import {
  addDays,
  buildTodayWidget,
  fromDate,
  SIGNED_OUT_WIDGET,
  type TodayWidgetProps,
  type WidgetLiveInput,
  widgetPlain,
} from "@trainiq/core";
import { requireOptionalNativeModule } from "expo";
import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import type { Widget } from "expo-widgets";
import { api } from "./api";
import { allInProgress, subscribeInProgress, type InProgress } from "./liveWorkout";

/**
 * Widget de iOS «Entreno de hoy» (`widgets/TodayWidget.tsx`). La app le deja escrita una
 * línea de tiempo con hoy y los 7 días siguientes, así que cambia solo a medianoche; y la
 * reescribe al abrir la app, al cambiar el calendario (sincronizar, editar, terminar un
 * entreno) y al avanzar el modo entreno de fuerza.
 *
 * El módulo nativo solo existe en la app compilada: en Expo Go y en web no se carga.
 */
const widget: Widget<TodayWidgetProps> | null =
  Platform.OS === "ios" && requireOptionalNativeModule("ExpoWidgets")
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require("../widgets/TodayWidget") as { default: Widget<TodayWidgetProps> }).default
    : null;

const DAYS_AHEAD = 7;

/** Medianoche local de un día `YYYY-MM-DD`. */
function localMidnight(d: string) {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, day);
}

/** Lo que el widget enseña del entreno de fuerza a medias. */
export function widgetLive(p: InProgress): WidgetLiveInput {
  let doneSets = 0;
  let totalSets = 0;
  let next: WidgetLiveInput["set"] = null;
  let exercise: string | null = null;
  const skipped = new Set(p.skipped);
  for (const block of p.live.blocks) {
    const rounds = Math.max(0, ...block.exercises.map((e) => e.sets.length));
    // En superseries y circuitos se alternan los ejercicios por rondas.
    for (let r = 0; r < rounds; r++) {
      for (const ex of block.exercises) {
        const set = ex.sets[r];
        if (!set) continue;
        totalSets++;
        if (set.done) doneSets++;
        else if (!exercise && !skipped.has(set.key)) {
          exercise = ex.name;
          next = { n: r + 1, of: ex.sets.length };
        }
      }
    }
  }
  return { id: p.id, exercise, set: next, doneSets, totalSets };
}

/** Escribe la línea de tiempo del widget con el calendario y el entreno en curso. */
export function writeTodayWidget(cal: CalendarResponse, inProgress: InProgress[]) {
  if (!widget) return;
  const today = cal.today;
  const days = cal.days
    .filter((d) => d.date >= today)
    .map((d) => ({
      date: d.date,
      workouts: d.workouts.map((w) => ({
        id: w.id,
        sport: w.sport,
        title: w.title,
        plannedDurationS: w.plannedDurationS,
        plannedDistanceM: w.plannedDistanceM,
        plannedTss: w.plannedTss,
        plannedIf: w.plannedIf,
        status: w.status,
        compliance: w.compliance,
        activity: w.activity,
        hasSteps: !!w.structure?.items.length,
      })),
    }));
  const todayIds = new Set(days.find((d) => d.date === today)?.workouts.map((w) => w.id));
  const live = inProgress.find((p) => todayIds.has(p.id));
  const entries = buildTodayWidget(days, today, live ? widgetLive(live) : null);
  widget.updateTimeline(entries.map((e, i) => ({ date: i === 0 ? new Date() : localMidnight(e.date), props: widgetPlain(e.props) })));
}

/** Al cerrar sesión, el widget deja de enseñar los entrenos. */
export function clearTodayWidget() {
  widget?.updateSnapshot(widgetPlain(SIGNED_OUT_WIDGET));
}

/**
 * Mantiene el widget al día mientras la app está abierta con la sesión iniciada. Usa la
 * misma clave que el calendario (`["calendar", …]`): lo que invalida el calendario
 * (sincronizar con Garmin, editar o terminar un entreno) lo vuelve a escribir.
 */
export function useTodayWidgetSync() {
  const local = fromDate(new Date(Date.now() - new Date().getTimezoneOffset() * 60_000));
  // Un día de margen por cada lado: el «hoy» que manda es el del atleta (`cal.today`).
  const from = addDays(local, -1);
  const to = addDays(local, DAYS_AHEAD + 1);
  const cal = useQuery({
    queryKey: ["calendar", "widget", from, to],
    queryFn: () => api.calendar(from, to),
    enabled: !!widget,
  });
  const inProgress = useSyncExternalStore(subscribeInProgress, allInProgress, allInProgress);
  useEffect(() => {
    if (cal.data) writeTodayWidget(cal.data, Object.values(inProgress));
  }, [cal.data, inProgress]);
}
