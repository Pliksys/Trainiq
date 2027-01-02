import type { CalendarResponse, CalendarWorkout } from "@trainiq/client";
import { addDays, diffDays, isoWeek, startOfWeek } from "@trainiq/core";
import { keepPreviousData, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, Animated, PanResponder, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActivityItem, EventItem, NoteItem, WorkoutItem } from "../../../components/items";
import { Icon } from "../../../components/Icon";
import { TerrainCredit, TerrainLayer, useTerrain } from "../../../components/home/Terrain";
import { SwipeRow } from "../../../components/SwipeRow";
import { ErrorText, Loading, OfflineBanner, T } from "../../../components/ui";
import { SeasonStrip, WeekRidge, WeekRow, WeekSummary, useWeekColors, weekRange } from "../../../components/Week";
import { api } from "../../../lib/api";
import { askDeleteActivity } from "../../../lib/activityActions";
import { ProfileButton } from "../../../components/ProfileButton";
import { onCalendarGoTo } from "../../../lib/calendarNav";
import { capitalize, fmt } from "../../../lib/format";
import { useColors } from "../../../lib/theme";

/** Semanas que se ven debajo de la abierta: las siguientes y las anteriores. */
const AFTER = [1, 2, 3];
const BEFORE = [1, 2];
/** Días que se piden de una vez, en bloques fijos desde un lunes. */
const CHUNK = 28;
const FIRST_MONDAY = "2024-01-01";
const chunkStart = (date: string) => addDays(FIRST_MONDAY, Math.floor(diffDays(date, FIRST_MONDAY) / CHUNK) * CHUNK);
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};
const GAP = 14;

/**
 * Calendario por semanas, como el de la web: la temporada arriba, la semana abierta como una
 * cordillera (una cumbre por día) con sus días debajo, y las demás semanas en filas.
 */
export default function Calendario() {
  const insets = useSafeAreaInsets();
  const c = useColors();
  const k = useWeekColors();
  const qc = useQueryClient();
  const screen = useWindowDimensions();
  const { terrain } = useTerrain();
  // El relieve queda quieto detrás.
  const [still] = useState(() => new Animated.Value(0));
  const scroll = useRef<ScrollViewInstance>(null);

  // Día elegido: da la semana abierta y desde qué día empieza la lista.
  const [date, setDate] = useState(localToday);
  const week = startOfWeek(date);
  const needed = [...BEFORE.map((n) => addDays(week, -7 * n)), week, ...AFTER.map((n) => addDays(week, 7 * n))];
  const starts = [...new Set(needed.map(chunkStart))].sort();
  const results = useQueries({
    queries: starts.map((from) => ({ queryKey: ["calendar", from, addDays(from, CHUNK - 1)], queryFn: () => api.calendar(from, addDays(from, CHUNK - 1)) })),
  });
  const loaded = results.flatMap((r) => r.data ?? []);
  const today = loaded[0]?.today ?? localToday();
  const chunkOf = (w: string) => loaded.find((x) => w >= x.from && w <= x.to);
  const daysOf = (w: string) => chunkOf(w)?.days.filter((d) => startOfWeek(d.date) === w);
  const days = daysOf(week);
  const wk = chunkOf(week)?.weeks[week];
  const error = results.find((r) => r.error)?.error;

  const near = useQuery({ queryKey: ["calendar", "season"], queryFn: () => api.season() });
  const inside = near.data?.weeks.some((w) => w.week === week);
  const far = useQuery({ queryKey: ["calendar", "season", week], queryFn: () => api.season(week), enabled: !!near.data && !inside, placeholderData: keepPreviousData });
  const season = inside ? near.data : (far.data ?? near.data);

  const openWeek = (w: string) => {
    setDate(w === startOfWeek(today) ? today : w);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };
  useEffect(() => onCalendarGoTo((d) => { setDate(d); scroll.current?.scrollTo({ y: 0, animated: false }); }), []);
  // Deslizar la cordillera pasa de semana.
  const step = useRef((_: number) => {});
  useEffect(() => {
    step.current = (n) => openWeek(addDays(week, 7 * n));
  });
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) > 60) step.current(g.dx < 0 ? 1 : -1);
      },
    }),
  ).current;

  const remove = (w: CalendarWorkout) =>
    Alert.alert("Eliminar entreno", `¿Eliminar «${w.title}»?`, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Eliminar",
        style: "destructive",
        onPress: () =>
          void api.workouts.remove(w.id).then(() => {
            for (const key of ["calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [key] });
          }),
      },
    ]);
  const refreshAll = () => {
    for (const key of ["calendar", "dashboard", "activities", "workout", "activity"]) void qc.invalidateQueries({ queryKey: [key] });
  };
  const [syncing, setSyncing] = useState(false);
  const sync = () => {
    setSyncing(true);
    api.garmin
      .sync()
      .catch(() => {})
      .finally(() => {
        setSyncing(false);
        for (const key of ["calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [key] });
      });
  };
  const [down, setDown] = useState(false);
  const lastY = useRef(0);
  const onScroll = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => {
    // El rebote de arriba y de abajo no cuenta como cambio de sentido.
    const y = Math.min(Math.max(contentOffset.y, 0), Math.max(contentSize.height - layoutMeasurement.height, 0));
    if (Math.abs(y - lastY.current) < 12 && y > 0) return;
    setDown(y > lastY.current);
    lastY.current = y;
  };
  const pickDate = (w: CalendarWorkout, mode: "copy" | "move") => router.push({ pathname: "/workout/date", params: { id: w.id, mode, date: w.date, title: w.title } });
  const width = screen.width - GAP * 2;
  const rows = (offsets: number[]) =>
    offsets.flatMap((n) => {
      const w = addDays(week, 7 * n);
      const d = daysOf(w);
      return d ? [<WeekRow key={w} week={w} days={d} wk={chunkOf(w)?.weeks[w]} today={today} onOpen={() => openWeek(w)} />] : [];
    });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, overflow: "hidden" }}>
      {terrain && <TerrainLayer id={terrain} scroll={still} center={screen.height * 0.35} />}
      <View style={[styles.head, { paddingTop: insets.top, borderBottomColor: "transparent" }]}>
        <View style={styles.top}>
          <View style={[styles.pill, { borderColor: c.border }]}>
            <Pressable onPress={() => router.push({ pathname: "/calendar-goto", params: { date } })} hitSlop={6} accessibilityLabel="Ir a fecha" style={styles.pillBtn}>
              <Icon name="calendar" color={c.text} size={21} glyph="📅" />
            </Pressable>
            <Pressable onPress={sync} disabled={syncing} hitSlop={6} accessibilityLabel="Sincronizar con Garmin" style={[styles.pillBtn, syncing && { opacity: 0.4 }]}>
              <Icon name="arrow.clockwise" color={c.text} size={20} glyph="⟳" />
            </Pressable>
          </View>
          <T style={{ fontSize: 18, fontWeight: "700" }}>Calendario</T>
          <View style={{ minWidth: 92, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
            <View style={[styles.pill, { borderColor: c.border }]}>
              <Pressable onPress={() => router.push("/library")} hitSlop={6} accessibilityLabel="Biblioteca de entrenos" style={styles.pillBtn}>
                <Icon name="books.vertical" color={c.text} size={20} glyph="📚" />
              </Pressable>
            </View>
            <ProfileButton />
          </View>
        </View>
        <View style={styles.bar}>
          <Pressable onPress={() => openWeek(addDays(week, -7))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Semana anterior" style={styles.arrow}>
            <Icon name="chevron.left" color={c.accent} size={18} glyph="‹" />
          </Pressable>
          <View style={{ flexShrink: 1 }}>
            <T numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 24, lineHeight: 32, fontWeight: "700", letterSpacing: -0.5 }}>{weekRange(week)}</T>
            <T style={{ fontSize: 12, color: k.sub }}>{week === startOfWeek(today) ? "Esta semana" : `Semana ${isoWeek(week)}${week.slice(0, 4) === today.slice(0, 4) ? "" : ` · ${addDays(week, 3).slice(0, 4)}`}`}</T>
          </View>
          <Pressable onPress={() => openWeek(addDays(week, 7))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Semana siguiente" style={styles.arrow}>
            <Icon name="chevron.right" color={c.accent} size={18} glyph="›" />
          </Pressable>
          {date !== today && (
            <Pressable onPress={() => openWeek(startOfWeek(today))} hitSlop={10} accessibilityRole="button" style={{ marginLeft: "auto" }}>
              <T style={{ color: c.accent, fontWeight: "600" }}>Hoy</T>
            </Pressable>
          )}
        </View>
      </View>

      {/* Al bajar se quita, para no tapar las tarjetas; al subir vuelve. */}
      {!down && (
        <Pressable
          onPress={() => router.push({ pathname: "/add", params: { date } })}
          accessibilityLabel="Añadir entreno o evento"
          style={({ pressed }) => [styles.fab, { backgroundColor: c.accentFill, opacity: pressed ? 0.8 : 1 }]}
        >
          <T style={{ color: c.onAccent, fontSize: 30, lineHeight: 32, fontWeight: "400" }}>+</T>
        </Pressable>
      )}
      <OfflineBanner style={{ marginHorizontal: 12, marginTop: 8 }} />
      <ScrollView
        ref={scroll}
        onScroll={onScroll}
        scrollEventThrottle={64}
        contentContainerStyle={{ paddingHorizontal: GAP, paddingTop: 12, paddingBottom: 170, gap: 14 }}
        refreshControl={<RefreshControl refreshing={results.some((r) => r.isRefetching)} onRefresh={() => void qc.invalidateQueries({ queryKey: ["calendar"] })} />}
      >
        {season && <SeasonStrip season={season} week={week} width={width} onWeek={openWeek} />}
        {!days ? (
          error ? <ErrorText error={error} /> : <Loading />
        ) : (
          <>
            {wk && <WeekSummary wk={wk} />}
            <View {...pan.panHandlers} style={{ marginHorizontal: -GAP }}>
              <WeekRidge key={week} days={days} today={today} selected={date} width={screen.width} onPick={setDate} />
            </View>
            {days.filter((d) => d.date >= date).map((day) => {
              const isToday = day.date === today;
              return (
                <View key={day.date} style={{ gap: 8 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <T bold style={{ flexShrink: 1, color: isToday ? c.accent : c.text }}>
                      {capitalize(fmt.day(day.date))}{isToday ? " · hoy" : ""}
                    </T>
                    <Pressable
                      onPress={() => router.push({ pathname: "/add", params: { date: day.date } })}
                      hitSlop={10}
                      accessibilityLabel={`Añadir el ${fmt.dayLong(day.date)}`}
                      style={({ pressed }) => [styles.add, { borderColor: k.line, backgroundColor: k.cell, opacity: pressed ? 0.5 : 1 }]}
                    >
                      <T style={{ color: c.accent, fontSize: 18, lineHeight: 20 }}>+</T>
                    </Pressable>
                  </View>
                  {day.metrics && <MetricsRow m={day.metrics} onPress={() => router.push(`/metrics/${day.date}`)} />}
                  {day.events.map((e) => <EventItem key={e.id} e={e} />)}
                  {day.notes.map((n) => <NoteItem key={n.id} n={n} />)}
                  {day.workouts.map((w) => (
                    <SwipeRow
                      key={w.id}
                      left={[
                        { label: "Copiar", color: "#0891b2", onPress: () => pickDate(w, "copy") },
                        { label: "Editar", color: "#64748b", onPress: () => router.push({ pathname: "/workout/edit", params: { id: w.id } }) },
                        { label: "Eliminar", color: "#dc2626", onPress: () => remove(w) },
                      ]}
                      right={[{ label: "Mover", color: "#7c3aed", onPress: () => pickDate(w, "move") }]}
                    >
                      <WorkoutItem w={w} detailed />
                    </SwipeRow>
                  ))}
                  {day.activities.map((a) => (
                    <SwipeRow
                      key={a.id}
                      left={[
                        { label: "Datos", color: "#64748b", onPress: () => router.push({ pathname: "/activity/edit", params: { id: a.id } }) },
                        { label: "Eliminar", color: "#dc2626", onPress: () => askDeleteActivity(a, refreshAll) },
                      ]}
                    >
                      <ActivityItem a={a} />
                    </SwipeRow>
                  ))}
                </View>
              );
            })}
            <T bold style={{ marginTop: 6 }}>Después</T>
            {rows(AFTER)}
            <T bold style={{ marginTop: 6 }}>Antes</T>
            {rows(BEFORE.map((n) => -n))}
            {terrain && <TerrainCredit />}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const HRV_COLOR = { BALANCED: "ok", UNBALANCED: "warn", LOW: "danger", POOR: "danger" } as const;

/** Métricas del día (Garmin) en una línea: sueño, Body Battery, VFC y FC en reposo. Se abren con todo. */
function MetricsRow({ m, onPress }: { m: NonNullable<CalendarResponse["days"][number]["metrics"]>; onPress: () => void }) {
  const c = useColors();
  const k = useWeekColors();
  const hrv = m.hrvStatus ? HRV_COLOR[m.hrvStatus as keyof typeof HRV_COLOR] : undefined;
  const items: { v: string; l: string; color?: string }[] = [];
  if (m.sleepSeconds != null) items.push({ v: hours(m.sleepSeconds), l: `sueño${m.sleepScore != null ? ` ${m.sleepScore}` : ""}` });
  if (m.bodyBatteryLow != null && m.bodyBatteryHigh != null) items.push({ v: `${m.bodyBatteryLow}–${m.bodyBatteryHigh}`, l: "batería" });
  if (m.hrvLastNight != null) items.push({ v: String(Math.round(m.hrvLastNight)), l: "VFC", ...(hrv ? { color: c[hrv] } : {}) });
  if (m.restingHr != null) items.push({ v: String(m.restingHr), l: "reposo" });
  if (!items.length) return null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Métricas del día: ${items.map((x) => `${x.l} ${x.v}`).join(", ")}`}
      style={({ pressed }) => ({ flexDirection: "row", borderRadius: 24, paddingVertical: 8, backgroundColor: k.veil, opacity: pressed ? 0.6 : 1 })}
    >
      {items.map((x) => (
        <View key={x.l} style={{ flex: 1, alignItems: "center" }}>
          <T bold maxFontSizeMultiplier={1.4} style={{ fontSize: 15, color: x.color ?? c.text }}>{x.v}</T>
          <T maxFontSizeMultiplier={1.3} style={{ fontSize: 12, color: k.sub }}>{x.l}</T>
        </View>
      ))}
    </Pressable>
  );
}

const hours = (s: number) => {
  const min = Math.floor(s / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
};

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 4, paddingBottom: 2 },
  pill: { flexDirection: "row", gap: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, paddingHorizontal: 6, paddingVertical: 3 },
  pillBtn: { width: 38, height: 34, alignItems: "center", justifyContent: "center" },
  fab: { position: "absolute", right: 18, bottom: 100, zIndex: 10, width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  head: { paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 8, paddingVertical: 4 },
  arrow: { width: 28, height: 36, alignItems: "center", justifyContent: "center" },
  add: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
});
