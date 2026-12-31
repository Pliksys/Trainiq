import { weekGoal, type CalendarResponse, type CalendarWorkout, type WeekTotals } from "@trainiq/client";
import { SPORT_LABELS, addDays, startOfWeek, type Sport } from "@trainiq/core";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, PanResponder, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActivityItem, EventItem, NoteItem, WorkoutItem } from "../../../components/items";
import { Icon } from "../../../components/Icon";
import { TerrainLayer, useTerrain } from "../../../components/home/Terrain";
import { SwipeRow } from "../../../components/SwipeRow";
import { ErrorText, Loading, OfflineBanner, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { askDeleteActivity } from "../../../lib/activityActions";
import { ProfileButton } from "../../../components/ProfileButton";
import { onCalendarGoTo } from "../../../lib/calendarNav";
import { capitalize, fmt } from "../../../lib/format";
import { sportColor, useColors, useScheme } from "../../../lib/theme";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
/** La agenda se carga en bloques de 4 semanas hacia atrás y hacia delante. */
const CHUNK = 28;

const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
function shiftMonth(m: string, n: number) {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 10);
}
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/**
 * Calendario como agenda continua al estilo de TrainingPeaks móvil: se abre en hoy; hacia
 * abajo lo que viene y hacia arriba lo ya hecho (carga más semanas al acercarse al borde).
 * Arriba, el mes del día visible con puntos; tocar un día lleva a él.
 */
export default function Calendario() {
  const insets = useSafeAreaInsets();
  const c = useColors();
  const qc = useQueryClient();
  const base = useMemo(() => startOfWeek(localToday()), []);
  const [span, setSpan] = useState({ before: 2, after: 3 });
  const starts = useMemo(() => {
    const out: string[] = [];
    for (let i = -span.before; i < span.after; i++) out.push(addDays(base, i * CHUNK));
    return out;
  }, [base, span]);
  const results = useQueries({
    queries: starts.map((from) => ({ queryKey: ["calendar", from, addDays(from, CHUNK - 1)], queryFn: () => api.calendar(from, addDays(from, CHUNK - 1)) })),
  });
  const loaded = results.filter((r) => r.data).map((r) => r.data!);
  const data = useMemo(() => merge(loaded), [loaded.map((d) => `${d.from}:${d.days.length}`).join(), results.map((r) => r.dataUpdatedAt).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = results[0];
  const error = results.find((r) => r.error)?.error;
  const loadingEdges = results.some((r) => r.isPending);

  const { terrain } = useTerrain();
  const screen = useWindowDimensions();
  // El relieve queda quieto detrás de la agenda.
  const [still] = useState(() => new Animated.Value(0));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, overflow: "hidden" }}>
      {terrain && <TerrainLayer id={terrain} scroll={still} center={screen.height * 0.35} />}
      {!data ? (
        error ? (
          <View style={{ padding: 16, paddingTop: insets.top + 16 }}>
            <ErrorText error={error} />
          </View>
        ) : (
          <Loading />
        )
      ) : (
        <Agenda
          data={data}
          firstLoaded={first?.data?.from ?? null}
          busy={loadingEdges}
          onMore={(dir) => setSpan((s) => (dir < 0 ? { ...s, before: s.before + 1 } : { ...s, after: s.after + 1 }))}
          onCover={(date) =>
            setSpan((s) => {
              const k = Math.floor((Date.parse(date) - Date.parse(base)) / 86400000 / CHUNK);
              return { before: Math.max(s.before, -k + 1), after: Math.max(s.after, k + 2) };
            })
          }
          refreshing={results.some((r) => r.isRefetching)}
          onRefresh={() => void qc.invalidateQueries({ queryKey: ["calendar"] })}
        />
      )}
    </View>
  );
}

/** Une los bloques cargados en una sola respuesta ordenada. */
function merge(parts: CalendarResponse[]): CalendarResponse | null {
  if (!parts.length) return null;
  const days = new Map<string, CalendarResponse["days"][number]>();
  const weeks: Record<string, WeekTotals> = {};
  for (const p of parts) {
    for (const d of p.days) days.set(d.date, d);
    Object.assign(weeks, p.weeks);
  }
  const sorted = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  return { from: sorted[0]!.date, to: sorted.at(-1)!.date, today: parts[0]!.today, days: sorted, weeks };
}

function Agenda(props: {
  data: CalendarResponse;
  firstLoaded: string | null;
  busy: boolean;
  onMore: (dir: -1 | 1) => void;
  onCover: (date: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { data } = props;
  const c = useColors();
  const dark = useScheme() === "dark";
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [selected, setSelected] = useState(data.today);
  const [collapsed, setCollapsed] = useState(false);
  const [pending, setPending] = useState<string | null>(data.today);
  const scroll = useRef<ScrollViewInstance>(null);
  const offsets = useRef(new Map<string, number>());
  const lockUntil = useRef(0);
  const month = monthStart(selected);

  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const monthDays = useMemo(() => {
    const out: string[] = [];
    for (let d = startOfWeek(month); d <= addDays(startOfWeek(addDays(shiftMonth(month, 1), -1)), 6); d = addDays(d, 1)) out.push(d);
    return out;
  }, [month]);
  const weeksOfMonth: string[][] = [];
  for (let i = 0; i < monthDays.length; i += 7) weeksOfMonth.push(monthDays.slice(i, i + 7));
  const visibleWeeks = collapsed ? weeksOfMonth.filter((w) => w[0] === startOfWeek(selected)) : weeksOfMonth;

  const scrollToDay = (date: string, animated = true) => {
    const y = offsets.current.get(date);
    if (y == null) return false;
    lockUntil.current = Date.now() + 700;
    scroll.current?.scrollTo({ y: Math.max(0, y - 4), animated });
    setSelected(date);
    return true;
  };
  /** Ir a un día: si aún no está cargado, se amplía el rango y se va al maquetarlo. */
  const goTo = (date: string) => {
    setSelected(date);
    if (!scrollToDay(date)) {
      setPending(date);
      props.onCover(date);
    }
  };
  // Los bloques llegan en cualquier orden y la posición de cada día cambia mientras se
  // maquetan los de antes: durante un momento tras cargar, la agenda «sigue» al día
  // pendiente (vuelve a saltar si su posición cambia) hasta que el usuario desplaza.
  const onDayLayout = (date: string, y: number) => {
    offsets.current.set(date, y);
    if (pending === date && !props.busy) scrollToDay(date, false);
  };
  useEffect(() => {
    if (!pending || props.busy) return;
    scrollToDay(pending, false);
    const t = setTimeout(() => setPending(null), 1500);
    return () => clearTimeout(t);
  }, [pending, props.busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) > 60) monthNav.current(g.dx < 0 ? 1 : -1);
      },
    }),
  ).current;
  const monthNav = useRef((n: number) => {});
  useEffect(() => {
    monthNav.current = (n: number) => goTo(shiftMonth(month, n));
  });

  const remove = (w: CalendarWorkout) =>
    Alert.alert("Eliminar entreno", `¿Eliminar «${w.title}»?`, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Eliminar",
        style: "destructive",
        onPress: () =>
          void api.workouts.remove(w.id).then(() => {
            for (const k of ["calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
          }),
      },
    ]);
  const refreshAll = () => {
    for (const k of ["calendar", "dashboard", "activities", "workout", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const [syncing, setSyncing] = useState(false);
  const sync = () => {
    setSyncing(true);
    api.garmin
      .sync()
      .catch(() => {})
      .finally(() => {
        setSyncing(false);
        for (const k of ["calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      });
  };
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  useEffect(() => onCalendarGoTo((d) => goToRef.current(d)), []);

  const pickDate = (w: CalendarWorkout, mode: "copy" | "move") => router.push({ pathname: "/workout/date", params: { id: w.id, mode, date: w.date, title: w.title } });

  return (
    <View style={{ flex: 1 }}>
      <View {...pan.panHandlers} style={[styles.head, { paddingTop: insets.top, backgroundColor: `${c.panel}d9`, borderBottomColor: c.border }]}>
        <View style={styles.top}>
          <View style={[styles.pill, { borderColor: c.border }]}>
            <Pressable
              onPress={() => router.push({ pathname: "/calendar-goto", params: { date: selected } })}
              hitSlop={6}
              accessibilityLabel="Ir a fecha"
              style={styles.pillBtn}
            >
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
          <Pressable onPress={() => monthNav.current(-1)} hitSlop={10}>
            <T style={{ fontSize: 24, color: c.accent }}>‹</T>
          </Pressable>
          <T numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 20, fontWeight: "700", minWidth: 90, flexShrink: 1, textAlign: "center" }}>{capitalize(fmt.month(month))}</T>
          <Pressable onPress={() => monthNav.current(1)} hitSlop={10}>
            <T style={{ fontSize: 24, color: c.accent }}>›</T>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 14, marginLeft: "auto" }}>
            {selected !== data.today && (
              <Pressable onPress={() => goTo(data.today)} hitSlop={6}>
                <T style={{ color: c.accent, fontWeight: "600" }}>Hoy</T>
              </Pressable>
            )}
            <Pressable onPress={() => setCollapsed((x) => !x)} hitSlop={6}>
              <T style={{ color: c.accent }}>{collapsed ? "Ver mes" : "Ocultar"}</T>
            </Pressable>
          </View>
        </View>
        <View style={styles.grid}>
          {WEEKDAYS.map((d) => (
            <View key={d} style={styles.cell}>
              <T muted small>{d}</T>
            </View>
          ))}
          {visibleWeeks.flat().map((date) => {
            const day = byDate.get(date);
            const isSel = date === selected;
            const isToday = date === data.today;
            const inMonth = date.slice(0, 7) === month.slice(0, 7);
            return (
              <Pressable key={date} style={styles.cell} onPress={() => goTo(date)}>
                <View style={[styles.num, isSel && { backgroundColor: isToday ? c.accent : c.text }]}>
                  <T
                    style={{
                      fontSize: 15,
                      fontWeight: isToday || isSel ? "700" : "400",
                      color: isSel ? c.panel : isToday ? c.accent : inMonth ? c.text : c.muted,
                      opacity: inMonth ? 1 : 0.5,
                    }}
                  >
                    {Number(date.slice(8))}
                  </T>
                </View>
                <View style={styles.dots}>{day && <Dots day={day} />}</View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Pressable
        onPress={() => router.push({ pathname: "/add", params: { date: selected } })}
        accessibilityLabel="Añadir entreno o evento"
        style={({ pressed }) => [styles.fab, { backgroundColor: c.accentFill, opacity: pressed ? 0.8 : 1 }]}
      >
        <T style={{ color: c.onAccent, fontSize: 30, lineHeight: 32, fontWeight: "400" }}>+</T>
      </Pressable>
      <OfflineBanner style={{ marginHorizontal: 12, marginTop: 8 }} />
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ paddingBottom: 140 }}
        scrollEventThrottle={64}
        // Al añadir semanas por arriba, la vista se queda donde estaba.
        maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
        refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} />}
        onScrollBeginDrag={() => setPending(null)}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          if (!props.busy && !pending) {
            if (contentOffset.y < 300) props.onMore(-1);
            else if (contentOffset.y + layoutMeasurement.height > contentSize.height - 600) props.onMore(1);
          }
          if (Date.now() < lockUntil.current) return;
          const y = contentOffset.y + 8;
          let current = data.days[0]?.date;
          for (const d of data.days) {
            const off = offsets.current.get(d.date);
            if (off != null && off <= y) current = d.date;
          }
          if (current && current !== selected) setSelected(current);
        }}
      >
        {props.busy && <T muted small style={{ textAlign: "center", paddingTop: 8 }}>Cargando…</T>}
        {data.days.map((day) => {
          const isSunday = new Date(`${day.date}T12:00:00Z`).getUTCDay() === 0;
          const isToday = day.date === data.today;
          // Resumen de la semana: la semana en curso, arriba del día de hoy (lo hecho hasta ahora
          // y lo que queda); las demás, al final del domingo.
          const thisWeek = startOfWeek(day.date) === startOfWeek(data.today);
          const wkTop = isToday ? data.weeks[startOfWeek(day.date)] : undefined;
          const wk = isSunday && !thisWeek ? data.weeks[addDays(day.date, -6)] : undefined;
          return (
            <View key={day.date} onLayout={(e) => onDayLayout(day.date, e.nativeEvent.layout.y)} style={{ paddingHorizontal: 8, paddingTop: 8 }}>
              {/* Hueco oscuro y transparente, como los días del calendario de la web. */}
              <View style={{ gap: 8, padding: 8, borderRadius: 14, borderWidth: isToday ? 1.5 : StyleSheet.hairlineWidth, borderColor: isToday ? c.accent : dark ? "rgba(148, 178, 220, 0.22)" : "rgba(15, 35, 62, 0.16)", backgroundColor: dark ? "rgba(4, 9, 19, 0.5)" : "rgba(15, 35, 62, 0.1)" }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <T small style={{ flex: 1, color: isToday ? c.accent : c.text, fontWeight: "600", textTransform: "uppercase" }}>
                  {fmt.day(day.date)}
                  {isToday ? " · hoy" : ""}
                </T>
                <Pressable
                  onPress={() => router.push({ pathname: "/add", params: { date: day.date } })}
                  hitSlop={10}
                  accessibilityLabel={`Añadir el ${fmt.dayLong(day.date)}`}
                  style={({ pressed }) => [styles.add, { borderColor: c.border, opacity: pressed ? 0.5 : 1 }]}
                >
                  <T style={{ color: c.accent, fontSize: 18, lineHeight: 20 }}>+</T>
                </Pressable>
              </View>
              {wkTop && (wkTop.plannedDurationS > 0 || wkTop.completedDurationS > 0) && <WeekCard wk={wkTop} />}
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
              {wk && (wk.plannedDurationS > 0 || wk.completedDurationS > 0) && <WeekCard wk={wk} />}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Resumen de la semana: forma al final de la semana, tiempo y TSS, y por deporte. */
function WeekCard({ wk }: { wk: WeekTotals }) {
  const c = useColors();
  const sports = (Object.entries(wk.bySport ?? {}) as [Sport, NonNullable<WeekTotals["bySport"][Sport]>][]).filter(
    ([, s]) => s.plannedDurationS > 0 || s.completedDurationS > 0,
  );
  const bar = (done: number, plan: number, color: string) => (
    <View style={{ height: 4, backgroundColor: c.border, borderRadius: 2, overflow: "hidden" }}>
      <View style={{ height: 4, width: `${plan > 0 ? Math.min(100, (done / plan) * 100) : done > 0 ? 100 : 0}%`, backgroundColor: color }} />
    </View>
  );
  const row = (label: string, value: string, b: React.ReactNode) => (
    <View key={label} style={{ gap: 3 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <T small>{label}</T>
        <T small bold>{value}</T>
      </View>
      {b}
    </View>
  );
  const f = wk.fitness;
  return (
    <View style={{ backgroundColor: c.panel, borderRadius: 12, padding: 12, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
      <T small bold style={{ textTransform: "uppercase", color: c.muted }}>Resumen de la semana</T>
      {f?.projected && <T muted small>Previsión para el domingo</T>}
      {f && (
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Fit label="Estado físico" value={f.ctl} unit="CTL" color={c.accent} />
          <Fit label="Fatiga" value={f.atl} unit="ATL" color="#db2777" />
          <Fit label="Forma" value={f.tsb} unit="TSB" color="#f97316" />
        </View>
      )}
      {row("Duración", `${fmt.dur(wk.completedDurationS)} / ${fmt.dur(weekGoal(wk).durationS)}`, bar(wk.completedDurationS, weekGoal(wk).durationS, c.accentFill))}
      {row("TSS", `${Math.round(wk.completedTss)} / ${Math.round(weekGoal(wk).tss)}`, bar(wk.completedTss, weekGoal(wk).tss, c.accentFill))}
      {sports.map(([sp, s]) =>
        row(
          `${SPORT_LABELS[sp]}${s.completedDistanceM > 0 ? ` · ${fmt.dist(s.completedDistanceM)}` : s.plannedDistanceM > 0 ? ` · plan ${fmt.dist(s.plannedDistanceM)}` : ""}`,
          `${fmt.dur(s.completedDurationS)} / ${fmt.dur(weekGoal(s).durationS)}`,
          bar(s.completedDurationS, weekGoal(s).durationS, sportColor(sp)),
        ),
      )}
      {(wk.elevationGainM > 0 || wk.workKj > 0) && (
        <T muted small>
          {[wk.elevationGainM > 0 && `Desnivel ${Math.round(wk.elevationGainM)} m`, wk.workKj > 0 && `Trabajo ${Math.round(wk.workKj)} kJ`].filter(Boolean).join(" · ")}
        </T>
      )}
    </View>
  );
}

function Fit({ label, value, unit, color }: { label: string; value: number; unit: string; color: string }) {
  return (
    <View>
      <T small style={{ color }}>{label}</T>
      <T style={{ color, fontSize: 20, fontWeight: "700" }}>
        {value} <T muted small>{unit}</T>
      </T>
    </View>
  );
}

const hours = (s: number) => `${Math.floor(s / 3600)}:${String(Math.round((s % 3600) / 60)).padStart(2, "0")} h`;

/** Métricas del día (Garmin) en una línea: sueño, Body Battery, VFC y FC en reposo. Se abren con todo. */
function MetricsRow({ m, onPress }: { m: NonNullable<CalendarResponse["days"][number]["metrics"]>; onPress: () => void }) {
  const c = useColors();
  const parts = [
    m.sleepSeconds != null && `Sueño ${hours(m.sleepSeconds)}${m.sleepScore != null ? ` (${m.sleepScore})` : ""}`,
    m.bodyBatteryLow != null && m.bodyBatteryHigh != null && `Body Battery ${m.bodyBatteryLow}–${m.bodyBatteryHigh}`,
    m.hrvLastNight != null && `VFC ${Math.round(m.hrvLastNight)} ms`,
    m.restingHr != null && `FC reposo ${m.restingHr}`,
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Abrir las métricas del día"
      style={({ pressed }) => ({ backgroundColor: c.panel, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, flexDirection: "row", alignItems: "center", opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2 }}>
        {parts.map((p) => (
          <T key={p as string} small muted>{p}</T>
        ))}
      </View>
      <T style={{ color: c.faint, fontSize: 18, marginLeft: 6 }}>›</T>
    </Pressable>
  );
}

/** Hasta 4 puntos: eventos, entrenos (huecos si están pendientes) y actividades. */
function Dots({ day }: { day: CalendarResponse["days"][number] }) {
  const c = useColors();
  const dots = [
    ...day.events.map((e) => ({ key: e.id, color: c.eventAccent, hollow: false })),
    ...day.notes.map((n) => ({ key: n.id, color: "#eab308", hollow: false })),
    ...day.workouts.map((w) => ({ key: w.id, color: sportColor(w.sport), hollow: !w.activity })),
    ...day.activities.map((a) => ({ key: a.id, color: sportColor(a.sport), hollow: false })),
  ].slice(0, 4);
  return (
    <>
      {dots.map((d) => (
        <View
          key={d.key}
          style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: d.hollow ? "transparent" : d.color, borderWidth: d.hollow ? 1.2 : 0, borderColor: d.color }}
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 4, paddingBottom: 2 },
  pill: { flexDirection: "row", gap: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, paddingHorizontal: 6, paddingVertical: 3 },
  pillBtn: { width: 38, height: 34, alignItems: "center", justifyContent: "center" },
  fab: { position: "absolute", right: 18, bottom: 100, zIndex: 10, width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  head: { paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, paddingVertical: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, alignItems: "center", paddingVertical: 3, gap: 2 },
  num: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", gap: 2, height: 6 },
  add: { width: 30, height: 26, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
});
