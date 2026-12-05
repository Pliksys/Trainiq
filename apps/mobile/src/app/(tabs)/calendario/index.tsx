import type { CalendarResponse } from "@trainiq/client";
import { addDays, startOfWeek } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PanResponder, Pressable, RefreshControl, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { ActivityItem, EventItem, WorkoutItem } from "../../../components/items";
import { ErrorText, Loading, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { capitalize, fmt } from "../../../lib/format";
import { sportColor, useColors } from "../../../lib/theme";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
function shiftMonth(m: string, n: number) {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  const t = new Date(Date.UTC(y, mo - 1 + n, 1));
  return t.toISOString().slice(0, 10);
}
function monthRange(m: string) {
  const last = addDays(shiftMonth(m, 1), -1);
  return { from: startOfWeek(m), to: addDays(startOfWeek(last), 6) };
}
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/**
 * Calendario al estilo de TrainingPeaks móvil: el mes arriba con puntos (eventos,
 * entrenos —huecos si están pendientes— y actividades) y la agenda debajo. Tocar un
 * día lleva a él; al desplazar la agenda se marca el día en el mes.
 */
export default function Calendario() {
  const [month, setMonth] = useState(() => monthStart(localToday()));
  const { from, to } = monthRange(month);
  const q = useQuery({ queryKey: ["calendar", from, to], queryFn: () => api.calendar(from, to) });

  const insets = useSafeAreaInsets();
  const c = useColors();
  return (
    // Sin cabecera nativa (con el título grande se dibujaba encima del mes): barra propia
    // bajo la barra de estado.
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: c.panel }}>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <View style={{ padding: 16 }}>
          <ErrorText error={q.error} />
        </View>
      ) : (
        <MonthView
          key={month}
          data={q.data}
          month={month}
          onMonth={(n) => setMonth((m) => shiftMonth(m, n))}
          onToday={() => setMonth(monthStart(q.data.today))}
          refreshing={q.isRefetching}
          onRefresh={q.refetch}
        />
      )}
    </View>
  );
}

function MonthView(props: {
  data: CalendarResponse;
  month: string;
  onMonth: (n: number) => void;
  onToday: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { data, month } = props;
  const c = useColors();
  const inMonth = (d: string) => d.slice(0, 7) === month.slice(0, 7);
  const [selected, setSelected] = useState(inMonth(data.today) ? data.today : month);
  const [collapsed, setCollapsed] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const offsets = useRef(new Map<string, number>());
  const lockUntil = useRef(0);

  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const agendaDays = data.days.filter((d) => inMonth(d.date));
  const weeks: string[][] = [];
  for (let i = 0; i < data.days.length; i += 7) weeks.push(data.days.slice(i, i + 7).map((d) => d.date));
  const selWeek = startOfWeek(selected);
  const visibleWeeks = collapsed ? weeks.filter((w) => w[0] === selWeek) : weeks;

  const scrollToDay = (date: string, animated = true) => {
    const y = offsets.current.get(date);
    if (y == null) return;
    lockUntil.current = Date.now() + 600;
    scroll.current?.scrollTo({ y, animated });
  };

  // Al abrir el mes de hoy, ir a hoy cuando la agenda se haya maquetado.
  const scrolledInitially = useRef(false);
  const onDayLayout = (date: string, y: number) => {
    offsets.current.set(date, y);
    if (!scrolledInitially.current && date === data.today) {
      scrolledInitially.current = true;
      setTimeout(() => scrollToDay(date, false), 0);
    }
  };

  const pick = (date: string) => {
    if (!inMonth(date)) return props.onMonth(date < month ? -1 : 1);
    setSelected(date);
    scrollToDay(date);
  };

  // Deslizar el mes a izquierda/derecha cambia de mes.
  const onMonth = useRef(props.onMonth);
  useEffect(() => {
    onMonth.current = props.onMonth;
  });
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) > 60) onMonth.current(g.dx < 0 ? 1 : -1);
      },
    }),
  ).current;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View {...pan.panHandlers} style={[styles.head, { backgroundColor: c.panel, borderBottomColor: c.border }]}>
        <View style={styles.bar}>
          <Pressable onPress={() => props.onMonth(-1)} hitSlop={10}>
            <T style={{ fontSize: 24, color: c.accent }}>‹</T>
          </Pressable>
          <T style={{ fontSize: 20, fontWeight: "700", minWidth: 150, textAlign: "center" }}>{capitalize(fmt.month(month))}</T>
          <Pressable onPress={() => props.onMonth(1)} hitSlop={10}>
            <T style={{ fontSize: 24, color: c.accent }}>›</T>
          </Pressable>
          <View style={{ flex: 1 }} />
          {month !== monthStart(data.today) && (
            <Pressable onPress={props.onToday} hitSlop={6}>
              <T style={{ color: c.accent, fontWeight: "600" }}>Hoy</T>
            </Pressable>
          )}
          <Pressable onPress={() => setCollapsed((x) => !x)} hitSlop={6}>
            <T style={{ color: c.accent }}>{collapsed ? "Ver mes" : "Ocultar"}</T>
          </Pressable>
          <Pressable onPress={() => router.push({ pathname: "/workout/edit", params: { date: selected } })} hitSlop={8} accessibilityLabel="Nuevo entreno">
            <T style={{ fontSize: 26, color: c.accent, lineHeight: 28 }}>+</T>
          </Pressable>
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
            return (
              <Pressable key={date} style={styles.cell} onPress={() => pick(date)}>
                <View style={[styles.num, isSel && { backgroundColor: isToday ? c.accent : c.text }]}>
                  <T
                    style={{
                      fontSize: 15,
                      fontWeight: isToday || isSel ? "700" : "400",
                      color: isSel ? c.panel : isToday ? c.accent : inMonth(date) ? c.text : c.muted,
                      opacity: inMonth(date) ? 1 : 0.5,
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

      <ScrollView
        ref={scroll}
        contentContainerStyle={{ paddingBottom: 120 }}
        scrollEventThrottle={64}
        refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} />}
        onScroll={(e) => {
          if (Date.now() < lockUntil.current) return;
          const y = e.nativeEvent.contentOffset.y + 8;
          let current = agendaDays[0]?.date;
          for (const d of agendaDays) {
            const off = offsets.current.get(d.date);
            if (off != null && off <= y) current = d.date;
          }
          if (current && current !== selected) setSelected(current);
        }}
      >
        {agendaDays.map((day) => {
          const empty = !day.workouts.length && !day.activities.length && !day.events.length;
          const isSunday = new Date(`${day.date}T12:00:00Z`).getUTCDay() === 0;
          const wk = isSunday ? data.weeks[addDays(day.date, -6)] : undefined;
          const isToday = day.date === data.today;
          return (
            <View key={day.date} onLayout={(e) => onDayLayout(day.date, e.nativeEvent.layout.y)} style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
              <T small style={{ color: isToday ? c.accent : c.muted, fontWeight: "600", textTransform: "uppercase" }}>
                {fmt.day(day.date)}
                {isToday ? " · hoy" : ""}
              </T>
              {day.events.map((e) => <EventItem key={e.id} e={e} />)}
              {day.workouts.map((w) => <WorkoutItem key={w.id} w={w} />)}
              {day.activities.map((a) => <ActivityItem key={a.id} a={a} />)}
              {empty && <View style={{ height: 1, backgroundColor: c.border, marginBottom: 4 }} />}
              {wk && (wk.plannedTss > 0 || wk.completedTss > 0) && (
                <View style={{ backgroundColor: c.accentSoft, borderRadius: 10, padding: 10 }}>
                  <T small>
                    <T small bold>Semana</T> · {Math.round(wk.completedTss)} / {Math.round(wk.plannedTss)} TSS · {fmt.dur(wk.completedDurationS)} /{" "}
                    {fmt.dur(wk.plannedDurationS)}
                    {wk.completedDistanceM > 0 ? ` · ${fmt.dist(wk.completedDistanceM)}` : ""}
                  </T>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Hasta 4 puntos: eventos, entrenos (huecos si están pendientes) y actividades. */
function Dots({ day }: { day: CalendarResponse["days"][number] }) {
  const dots = [
    ...day.events.map((e) => ({ key: e.id, color: "#dc2626", hollow: false })),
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
  head: { paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 8, paddingVertical: 6 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, alignItems: "center", paddingVertical: 3, gap: 2 },
  num: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", gap: 2, height: 6 },
});
