import { useQuery } from "@tanstack/react-query";
import type { CalendarResponse, FitnessDay } from "@trainiq/client";
import {
  addDays,
  buildFormWidget,
  buildTodayWidget,
  buildWeekWidget,
  type FormWidgetProps,
  fromDate,
  nextLiveSet,
  SIGNED_OUT_FORM_WIDGET,
  SIGNED_OUT_WEEK_WIDGET,
  SIGNED_OUT_WIDGET,
  startOfWeek,
  type TodayWidgetProps,
  type WeekWidgetProps,
  type WidgetLiveInput,
  type WidgetWorkoutInput,
  widgetPlain,
} from "@trainiq/core";
import { requireOptionalNativeModule } from "expo";
import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import type { Widget } from "expo-widgets";
import { api } from "./api";
import { allInProgress, subscribeInProgress, type InProgress } from "./liveWorkout";

/**
 * Widgets de iOS: «Entreno de hoy», «Forma» y «Semana» (`widgets/*.tsx`), también en la
 * pantalla de bloqueo. La app les deja escrita una línea de tiempo con hoy y los días
 * siguientes, así que cambian solos a medianoche; y la reescribe al abrir la app, al cambiar
 * el calendario (sincronizar, editar, terminar un entreno) y al avanzar el modo entreno.
 *
 * El módulo nativo solo existe en la app compilada: en Expo Go y en web no se carga.
 */
export const widgetsAvailable = Platform.OS === "ios" && !!requireOptionalNativeModule("ExpoWidgets");

/* eslint-disable @typescript-eslint/no-require-imports */
const widgets = widgetsAvailable
  ? {
      today: (require("../widgets/TodayWidget") as { default: Widget<TodayWidgetProps> }).default,
      form: (require("../widgets/FormWidget") as { default: Widget<FormWidgetProps> }).default,
      week: (require("../widgets/WeekWidget") as { default: Widget<WeekWidgetProps> }).default,
    }
  : null;
/* eslint-enable @typescript-eslint/no-require-imports */

const DAYS_AHEAD = 7;

/** Medianoche local de un día `YYYY-MM-DD`. */
function localMidnight(d: string) {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, day);
}

/** La línea de tiempo: la primera entrada vale ya; las demás, desde la medianoche de su día. */
function timeline<P>(entries: { date: string; props: P }[]) {
  return entries.map((e, i) => ({ date: i === 0 ? new Date() : localMidnight(e.date), props: widgetPlain(e.props) }));
}

/** Lo que el widget enseña del entreno de fuerza a medias. */
export function widgetLive(p: InProgress): WidgetLiveInput {
  const { exercise, set, doneSets, totalSets } = nextLiveSet(p.live, p.skipped);
  return { id: p.id, exercise, set, doneSets, totalSets };
}

function workoutInput(w: CalendarResponse["days"][number]["workouts"][number]): WidgetWorkoutInput {
  return {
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
  };
}

/** Escribe las líneas de tiempo de los widgets con el calendario, la forma y el entreno en curso. */
export function writeWidgets(cal: CalendarResponse, fitness: FitnessDay[] | undefined, inProgress: InProgress[]) {
  if (!widgets) return;
  const today = cal.today;
  const days = cal.days.filter((d) => d.date >= today);
  const todayIds = new Set(days.find((d) => d.date === today)?.workouts.map((w) => w.id));
  const live = inProgress.find((p) => todayIds.has(p.id));
  const tsb = Object.fromEntries((fitness ?? []).map((f) => [f.date, f.tsb]));
  const todayDays = days.filter((d) => d.date <= addDays(today, DAYS_AHEAD)).map((d) => ({ date: d.date, workouts: d.workouts.map(workoutInput) }));
  widgets.today.updateTimeline(timeline(buildTodayWidget(todayDays, today, live ? widgetLive(live) : null, tsb)));

  const weekDays = cal.days
    .filter((d) => d.date >= startOfWeek(today))
    .map((d) => ({
      date: d.date,
      workouts: d.workouts.map(workoutInput),
      activities: d.activities.map((a) => ({ id: a.id, sport: a.sport, title: a.title, durationS: a.durationS, tss: a.tss })),
    }));
  widgets.week.updateTimeline(timeline(buildWeekWidget(weekDays, today)));

  if (fitness?.length) widgets.form.updateTimeline(timeline(buildFormWidget(fitness, today).slice(0, DAYS_AHEAD + 1)));
}

/** Al cerrar sesión, los widgets dejan de enseñar los datos. */
export function clearWidgets() {
  widgets?.today.updateSnapshot(widgetPlain(SIGNED_OUT_WIDGET));
  widgets?.form.updateSnapshot(widgetPlain(SIGNED_OUT_FORM_WIDGET));
  widgets?.week.updateSnapshot(widgetPlain(SIGNED_OUT_WEEK_WIDGET));
}

/**
 * Mantiene los widgets al día mientras la app está abierta con la sesión iniciada. Las dos
 * consultas empiezan por `"calendar"`: lo que invalida el calendario (sincronizar con Garmin,
 * editar o terminar un entreno) también las vuelve a pedir.
 */
export function useWidgetsSync() {
  const local = fromDate(new Date(Date.now() - new Date().getTimezoneOffset() * 60_000));
  // Desde el lunes (para «Semana») y un día de margen por cada lado: el «hoy» que manda es el
  // del atleta (`cal.today`). Hasta el domingo de la semana que viene.
  const monday = startOfWeek(local);
  const from = addDays(local, -1) < monday ? addDays(local, -1) : monday;
  const to = addDays(monday, 14);
  const cal = useQuery({
    queryKey: ["calendar", "widget", from, to],
    queryFn: () => api.calendar(from, to),
    enabled: !!widgets,
  });
  // Forma: 6 semanas hacia atrás y los días siguientes previstos.
  const fFrom = addDays(local, -50);
  const fTo = addDays(local, 2 * DAYS_AHEAD + 1);
  const fitness = useQuery({
    queryKey: ["calendar", "widget-fitness", fFrom, fTo],
    queryFn: () => api.fitness(fFrom, fTo),
    enabled: !!widgets,
  });
  const inProgress = useSyncExternalStore(subscribeInProgress, allInProgress, allInProgress);
  useEffect(() => {
    if (cal.data) writeWidgets(cal.data, fitness.data, Object.values(inProgress));
  }, [cal.data, fitness.data, inProgress]);
}
