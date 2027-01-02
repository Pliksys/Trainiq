import { sessionKpis, type Dashboard, type TodaySession } from "@trainiq/client";
import type { DayWeather } from "@trainiq/client";
import { estimateStep, flattenStructure, type HomeTrack, type Relief, type Sport, type WorkoutStructure } from "@trainiq/core";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, ScrollView, View, type LayoutChangeEvent, type ScrollViewInstance } from "react-native";
import Svg, { Line, Polygon, Polyline, Rect } from "react-native-svg";
import { fmt } from "../../lib/format";
import { useInProgress } from "../../lib/liveWorkout";
import { sportColor, useColors, useCompliance } from "../../lib/theme";
import { Key, Keys, n1 } from "../GarminHome";
import { Icon } from "../Icon";
import { LiveBadge, workoutLook } from "../items";
import { SportDot, T } from "../ui";
import { WeatherCard } from "../Weather";
import { RouteSpace, type RouteControl } from "./RouteMap";

/** Fondo de las tarjetas de Inicio: dejan ver un poco el terreno. */
export const useGlass = () => ({ backgroundColor: `${useColors().panel}e6` });

const open = (s: TodaySession) => router.push(s.workout ? `/workout/${s.workout.id}` : `/activity/${s.id}`);

/** Las sesiones del día. La elegida se lleva a la vista: con letra grande o varias, quedaba cortada. */
function SessionChips({ sessions, current, onPick }: { sessions: TodaySession[]; current: TodaySession | undefined; onPick: (id: string) => void }) {
  const c = useColors();
  const glass = useGlass();
  const list = useRef<ScrollViewInstance>(null);
  const xs = useRef<Record<string, number>>({});
  const id = current?.id;
  const show = (x: number | undefined, animated: boolean) => x != null && list.current?.scrollTo({ x: Math.max(0, x - 24), animated });
  const place = (k: string, x: number) => {
    xs.current[k] = x;
    if (k === id) show(x, false);
  };
  useEffect(() => void (id && show(xs.current[id], true)), [id]);
  return (
    <ScrollView ref={list} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {sessions.map((s) => {
        const on = s === current;
        return (
          <Pressable key={s.id} onLayout={(ev) => place(s.id, ev.nativeEvent.layout.x)} onPress={() => onPick(s.id)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? c.accent : c.border, ...glass }}>
            <SportDot sport={s.sport} size={9} />
            <T small bold={on} numberOfLines={1} style={{ maxWidth: 190 }}>{s.title}</T>
            {s.activity ? <Icon name="checkmark" glyph="✓" size={11} color={c.ok} /> : <T muted small>por hacer</T>}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Lo de hoy, en grande: la sesión con sus cifras y su perfil, sobre el terreno. */
export function Hero({ d, sessions, current, onPick, relief, control, onSpace, wx }: {
  d: Dashboard;
  sessions: TodaySession[];
  current: TodaySession | undefined;
  onPick: (id: string) => void;
  /** El terreno sobre el que se pinta su ruta, que necesita un hueco; null: no hay ruta. */
  relief: Relief | null;
  control: RouteControl;
  /** Dónde ha quedado el centro del hueco, dentro de este bloque. */
  onSpace: (y: number) => void;
  wx: DayWeather | null | undefined;
}) {
  const c = useColors();
  const glass = useGlass();
  const compliance = useCompliance();
  const w = current?.workout;
  const done = !!current?.activity;
  // Como en el calendario: si se hizo a medias, se dice.
  const look = w?.status === "completed" ? workoutLook(w) : undefined;
  const doneColor = look?.key && look.key !== "green" ? compliance[look.key].fg : c.ok;
  // Entreno de fuerza en curso en este móvil: se vuelve a él.
  const live = useInProgress(w && !done ? w.id : undefined);
  const next = d.week.days.filter((x) => x.date > d.today).flatMap((x) => x.workouts)[0];
  const e = d.nextKeyEvent;
  const exercises = w?.strength?.blocks.flatMap((b) => b.exercises.map((x) => x.name ?? x.exerciseId)) ?? [];
  // Entreno largo de resistencia por hacer: plan de avituallamiento propuesto.
  const long = sessions.map((s) => s.workout).find((x) => x && !x.activityId && (x.plannedDurationS ?? 0) >= 90 * 60 && !["strength", "mobility", "swim"].includes(x.sport));
  const go = () => current && (live ? router.push({ pathname: "/workout/train", params: { id: w!.id } }) : open(current));
  return (
    <View style={{ gap: 10 }} onLayout={relief ? undefined : (ev) => onSpace(ev.nativeEvent.layout.height / 2)}>
      {e && (
        <Pressable onPress={() => router.push({ pathname: "/event/edit", params: { id: e.id } })}>
          <T small numberOfLines={1}>
            <T bold style={{ fontSize: 17, color: c.accent }}>{e.daysToGo === 0 ? "Hoy" : `${e.daysToGo} ${e.daysToGo === 1 ? "día" : "días"}`}</T>  <T small bold>{e.name}</T>  {fmt.short(e.date)}
          </T>
        </Pressable>
      )}
      {current ? (
        <Pressable onPress={go} accessibilityRole="button" accessibilityLabel={`${current.title}, ${done ? "hecho" : "por hacer"}`} style={({ pressed }) => ({ gap: 8, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
            <SportDot sport={current.sport} size={12} />
            <T numberOfLines={2} style={{ fontSize: 24, fontWeight: "700", letterSpacing: -0.4, flexShrink: 1 }}>{current.title}</T>
            {done ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Icon name="checkmark" glyph="✓" size={13} color={doneColor} /><T small style={{ color: doneColor, fontWeight: "600" }}>{look?.label ?? "Hecho"}</T></View>
            ) : live ? null : w?.status === "missed" ? <T small style={{ color: c.missed, fontWeight: "600" }}>No hecho</T> : <T small>Por hacer</T>}
          </View>
          {live && <LiveBadge p={live} />}
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 4 }}>
            {sessionKpis(current).map(([v, label]) => (
              <View key={label}>
                <T style={{ fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{v}</T>
                <T small style={{ fontSize: 12 }}>{label}</T>
              </View>
            ))}
          </View>
        </Pressable>
      ) : (
        <View style={{ gap: 6 }}>
          <T style={{ fontSize: 24, fontWeight: "700", letterSpacing: -0.4 }}>Día de descanso</T>
          {next ? (
            <Pressable onPress={() => router.push(`/workout/${next.id}`)}><T>Siguiente: <T bold>{next.title}</T>, {fmt.day(next.date)}</T></Pressable>
          ) : (
            <T>Nada más planificado esta semana.</T>
          )}
        </View>
      )}
      {sessions.length > 1 && (
        <SessionChips sessions={sessions} current={current} onPick={onPick} />
      )}
      {relief && current?.track && <RouteSpace relief={relief} track={current.track} title={current.title} gain={current.activity?.elevationGainM ?? null} control={control} onCenter={onSpace} />}
      {current && done && current.track && (
        <Pressable onPress={() => open(current)} style={{ borderRadius: 14, padding: 12, gap: 8, backgroundColor: `${c.bg}a8`, marginHorizontal: -4 }}>
          <TrackProfile track={current.track} gain={current.activity!.elevationGainM ?? null} control={relief ? control : undefined} />
        </Pressable>
      )}
      {current && !done && (w?.structure?.items.length || exercises.length > 0 || w?.description) ? (
        <Pressable onPress={go} style={{ borderRadius: 14, padding: 14, gap: 10, ...glass }}>
          {w?.structure?.items.length ? <PlanBlocks structure={w.structure} sport={current.sport} /> : null}
          {!w?.structure?.items.length && exercises.slice(0, 5).map((n, i) => <T key={i} small numberOfLines={1}>{n}</T>)}
          {!w?.structure?.items.length && exercises.length > 5 && <T muted small>{exercises.length - 5} más</T>}
          {w?.description ? <T small numberOfLines={4}>{w.description}</T> : null}
        </Pressable>
      ) : null}
      {wx && sessions.some((s) => !s.activity) && <WeatherCard wx={wx} />}
      {long && (
        <Pressable onPress={() => router.push({ pathname: "/fueling", params: { workoutId: long.id, title: long.title } })} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, ...glass }}>
          <T style={{ flex: 1 }} numberOfLines={1}>Avituallamiento para {long.title}</T>
          <T style={{ color: c.faint, fontSize: 20 }}>›</T>
        </Pressable>
      )}
    </View>
  );
}

type Col = (number | null)[];
const range = (v: Col): [number, number] => {
  const ok = v.filter((x) => x != null);
  return [Math.min(...ok), Math.max(...ok)];
};

/** Perfil de lo hecho: la altitud (o la potencia si no hay desnivel) con las series y el pulso. */
export function TrackProfile({ track: t, gain, control, direct }: {
  track: HomeTrack;
  gain: number | null;
  /** El mapa de su ruta: una línea acompaña al punto y deslizar por el perfil lo mueve. */
  control?: RouteControl;
  /** Responde nada más tocarlo; si no, al deslizar de lado, para que el toque y el scroll sigan igual. */
  direct?: boolean;
}) {
  const c = useColors();
  const [w, setW] = useState(0);
  const handlers = useMemo(() => {
    if (!control || !w) return null;
    let [x0, from] = [0, 0];
    const point = (x: number) => (control.scrub.current = Math.max(0, Math.min(1, x / w)));
    const end = () => void (control.scrub.current = null);
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !!direct,
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        from = e.nativeEvent.pageX;
        x0 = e.nativeEvent.locationX;
        point(x0);
      },
      onPanResponderMove: (e) => point(x0 + e.nativeEvent.pageX - from),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    }).panHandlers;
  }, [control, direct, w]);
  const H = 92;
  const end = t.x.length - 1;
  const area = t.lat && t.altitude ? { col: t.altitude, label: "Altitud", pad: 12 } : t.power ? { col: t.power, label: "Potencia", pad: 0 } : null;
  const x = (i: number) => (i / end) * w;
  const scale = (col: Col, pad: number, top: number) => {
    const [a, b] = range(col);
    const size = Math.max(1, b - a, pad * 2);
    return (v: number) => H - 7 - ((v - a) / size) * (H - top);
  };
  const line = (col: Col, y: (v: number) => number, from = 0, to = end) => {
    const pts: string[] = [];
    for (let i = from; i <= to; i++) if (col[i] != null) pts.push(`${x(i).toFixed(1)},${y(col[i]!).toFixed(1)}`);
    return pts.join(" ");
  };
  const ya = area && scale(area.col, area.pad, 30);
  const yh = t.hr && scale(t.hr, 10, 18);
  const run = sportColor("run");
  const bands: [number, number][] = [];
  for (let i = 0; i <= end; i++) {
    if (!t.fast[i]) continue;
    let j = i;
    while (j < end && t.fast[j + 1]) j++;
    bands.push([i, j]);
    i = j;
  }
  const last = t.x[end]!;
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((s) => last / s <= 6) ?? 200;
  const ticks = Array.from({ length: Math.floor((last * 0.95) / step) }, (_, i) => (i + 1) * step);
  const facts = [gain ? `${Math.round(gain)} m de subida` : null, t.lat && t.altitude ? `cima ${Math.round(range(t.altitude)[1])} m` : null].filter(Boolean).join(" · ");
  return (
    <>
      <Keys>
        {t.series && <Key color={run}>Series: {t.series}</Key>}
        {area && <Key color={c.accent}>{area.label}</Key>}
        {t.hr && <Key color={c.heart}>Pulso</Key>}
      </Keys>
      <View {...handlers} style={{ height: H }} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <Svg width={w} height={H} pointerEvents="none">
            {area && ya && <Polygon points={`0,${H} ${line(area.col, ya)} ${w},${H}`} fill={c.accent} fillOpacity={0.2} />}
            {bands.map(([a, b]) =>
              area && ya ? (
                <Polygon key={a} points={`${x(a)},${H} ${line(area.col, ya, a, b)} ${x(b)},${H}`} fill={run} fillOpacity={0.6} />
              ) : (
                <Rect key={a} x={x(a)} width={x(b) - x(a)} y={H * 0.35} height={H * 0.65} fill={run} fillOpacity={0.35} />
              ),
            )}
            {area && ya && <Polyline points={line(area.col, ya)} fill="none" stroke={c.accent} strokeWidth={2} />}
            {t.hr && yh && <Polyline points={line(t.hr, yh)} fill="none" stroke={c.heart} strokeWidth={1.6} />}
            <Line x1={0} x2={w} y1={H - 0.5} y2={H - 0.5} stroke={c.border} />
          </Svg>
        )}
        {w > 0 && control && <Animated.View pointerEvents="none" style={{ position: "absolute", left: -1, top: 0, bottom: 0, width: 2, backgroundColor: c.text, transform: [{ translateX: control.at.interpolate({ inputRange: [0, 1], outputRange: [0, w] }) }] }} />}
      </View>
      <View style={{ height: 15 }}>
        {w > 0 && ticks.map((k) => <T key={k} small maxFontSizeMultiplier={1.1} style={{ position: "absolute", left: (k / last) * w - 30, width: 60, textAlign: "center", fontSize: 11 }}>{n1(k).replace(",0", "")} {t.axis}</T>)}
      </View>
      {facts ? <T small>{facts}</T> : null}
    </>
  );
}

/** Los bloques del plan: ancho = duración, alto = intensidad; lo fuerte, en el color de las series. */
function PlanBlocks({ structure, sport }: { structure: WorkoutStructure; sport: Sport }) {
  const c = useColors();
  const steps = flattenStructure(structure).map((s) => ({ s, e: estimateStep(s, sport, {}) }));
  const max = Math.max(1.1, ...steps.map((x) => x.e.intensity));
  const total = steps.reduce((a, x) => a + x.e.durationS, 0);
  return (
    <View style={{ gap: 4 }}>
      <View style={{ height: 84, flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
        {steps.map((x, i) => {
          const strong = x.s.kind === "active" && x.e.intensity >= 0.85;
          return <View key={i} style={{ flex: Math.max(1, x.e.durationS), minWidth: 2, height: `${Math.max(12, (x.e.intensity / max) * 100)}%`, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: strong ? sportColor("run") : c.accent, opacity: strong ? 1 : 0.55 }} />;
        })}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {[0, 0.5, 1].map((k) => <T key={k} muted small style={{ fontSize: 11 }}>{Math.round((total * k) / 60)} min</T>)}
      </View>
    </View>
  );
}
