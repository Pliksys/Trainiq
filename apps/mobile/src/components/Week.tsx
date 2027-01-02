import { weekGoal, type CalendarDay, type Season, type WeekTotals } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, addDays, dayLoad, diffDays, ridge, ridgeArea, ridgeLine, type RidgeDay, type Sport } from "@trainiq/core";
import { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Defs, G, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { capitalize, fmt } from "../lib/format";
import { useReduceMotion } from "../lib/reduceMotion";
import { sportColor, useColors, useScheme } from "../lib/theme";
import { T } from "./ui";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
const hm = (s: number) => {
  const min = Math.floor(s / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
};
const signed = (n: number) => String(n).replace("-", "−");

/** Colores de estado de forma y velos sobre el relieve, iguales que en la web. */
export function useWeekColors() {
  const dark = useScheme() === "dark";
  return dark
    ? { atl: "#f472b6", tsb: "#fbbf24", veil: "rgba(7, 14, 27, 0.66)", cell: "rgba(4, 9, 19, 0.5)", line: "rgba(148, 178, 220, 0.2)", sub: "#b4c1d6" }
    : { atl: "#be185d", tsb: "#b45309", veil: "rgba(244, 246, 249, 0.78)", cell: "rgba(255, 255, 255, 0.62)", line: "rgba(15, 35, 62, 0.16)", sub: "#475569" };
}

/** «28 dic – 3 ene», «4 – 10 ene». */
export function weekRange(week: string): string {
  const end = addDays(week, 6);
  return `${week.slice(0, 7) === end.slice(0, 7) ? Number(week.slice(8)) : fmt.short(week)} – ${fmt.short(end)}`;
}

/** Franja de la temporada: la carga de cada semana, las carreras y la semana abierta. */
export function SeasonStrip({ season, week, width, onWeek }: { season: Season; week: string; width: number; onWeek: (week: string) => void }) {
  const c = useColors();
  const k = useWeekColors();
  const H = 54;
  const { weeks } = season;
  const step = width / weeks.length;
  const scale = 46 / Math.max(1, ...weeks.map((w) => w.completedTss + w.pendingTss));
  const done = ridge(weeks.map((w) => w.completedTss * scale), width, H, 1.25, 200);
  const next = ridge(weeks.map((w) => (w.pendingTss ? (w.completedTss + w.pendingTss) * scale : 0)), width, H, 1.25, 200);
  const month = (i: number) => fmt.month(addDays(weeks[i]!.week, 3)).split(" ")[0]!;
  const months = weeks
    .flatMap((_, i) => (i === 0 || month(i - 1) !== month(i) ? [i] : []))
    .map((i, n, all) => ({ i, room: (all[n + 1] ?? weeks.length) - i }))
    .filter((m) => m.room > 2);
  // Si alguno no cabe entero (pantalla pequeña o letra grande), todos abreviados: «nov».
  const letter = 6.4 * Math.min(useWindowDimensions().fontScale, 1.2);
  const tight = months.some((m) => month(m.i).length * letter + 4 > m.room * step);
  return (
    <View style={{ width }}>
      <Svg width={width} height={H}>
        {weeks.map((w, i) => w.week === week && <Rect key={w.week} x={i * step} width={step} height={H} rx={5} fill={c.accent} opacity={0.24} />)}
        <Path d={ridgeArea(done, H)} fill={c.accent} opacity={0.38} />
        <Path d={ridgeLine(done, H)} fill="none" stroke={c.accent} strokeWidth={1.4} />
        <Path d={ridgeLine(next, H)} fill="none" stroke={k.sub} strokeWidth={1.3} strokeDasharray="4 4" />
        {season.events.map((e) => {
          const x = ((diffDays(e.date, season.from) + 0.5) / (weeks.length * 7)) * width;
          return <Line key={e.id} x1={x} x2={x} y1={2} y2={H} stroke={c.accent} strokeWidth={2} opacity={e.priority === "A" ? 1 : 0.6} />;
        })}
      </Svg>
      <View style={{ height: 17 }}>
        {months.map(({ i }) => (
          <T key={i} maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ position: "absolute", left: i * step, fontSize: 11.5, color: k.sub }}>{tight ? month(i).slice(0, 3) : month(i)}</T>
        ))}
      </View>
      <View style={[StyleSheet.absoluteFill, { flexDirection: "row" }]}>
        {weeks.map((w) => {
          const race = season.events.find((e) => e.date >= w.week && e.date <= addDays(w.week, 6));
          return (
            <Pressable
              key={w.week}
              style={{ flex: 1 }}
              onPress={() => onWeek(w.week)}
              accessibilityRole="button"
              accessibilityState={{ selected: w.week === week }}
              accessibilityLabel={`Semana del ${weekRange(w.week)}, ${w.completedTss + w.pendingTss} TSS${race ? `, ${race.name}` : ""}`}
            />
          );
        })}
      </View>
    </View>
  );
}

function Bar({ done, goal, color }: { done: number; goal: number; color: string }) {
  const k = useWeekColors();
  return (
    <View style={{ height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: `${k.sub}47`, marginTop: 4 }}>
      <View style={{ height: 4, borderRadius: 2, width: `${goal > 0 ? Math.min(100, (done / goal) * 100) : done > 0 ? 100 : 0}%`, backgroundColor: color }} />
    </View>
  );
}

/** Resumen de la semana: tiempo, TSS, por deporte y el estado de forma del domingo. */
export function WeekSummary({ wk }: { wk: WeekTotals }) {
  const c = useColors();
  const k = useWeekColors();
  const goal = weekGoal(wk);
  const f = wk.fitness;
  const sports = (Object.entries(wk.bySport ?? {}) as [Sport, NonNullable<WeekTotals["bySport"][Sport]>][]).filter(([, s]) => s.plannedDurationS > 0 || s.completedDurationS > 0);
  const big = (value: string, rest: string, done: number, total: number) => (
    <View style={{ flex: 1 }}>
      <T small style={{ color: k.sub }}><T style={{ fontSize: 20, fontWeight: "700" }}>{value}</T> {rest}</T>
      <Bar done={done} goal={total} color={c.accentFill} />
    </View>
  );
  const fit = (label: string, value: number, color: string) => (
    <View style={{ flexGrow: 1 }}>
      <T style={{ fontSize: 20, fontWeight: "700", color }}>{signed(value)}</T>
      <T small style={{ color: k.sub }}>{label}</T>
    </View>
  );
  const extra = [wk.elevationGainM > 0 && `Desnivel ${Math.round(wk.elevationGainM)} m`, wk.workKj > 0 && `Trabajo ${Math.round(wk.workKj)} kJ`].filter(Boolean).join(" · ");
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", gap: 16 }}>
        {big(hm(wk.completedDurationS), `de ${hm(goal.durationS)} h`, wk.completedDurationS, goal.durationS)}
        {big(String(Math.round(wk.completedTss)), `de ${Math.round(goal.tss)} TSS`, wk.completedTss, goal.tss)}
      </View>
      {sports.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 10 }}>
          {sports.map(([sp, s]) => (
            <View key={sp} style={{ flexGrow: 1 }}>
              <T small style={{ color: k.sub }}>{SPORT_LABELS[sp]} <T small bold>{hm(s.completedDurationS)}</T> / {hm(weekGoal(s).durationS)}</T>
              <Bar done={s.completedDurationS} goal={weekGoal(s).durationS} color={sportColor(sp)} />
              {(s.completedDistanceM > 0 || s.plannedDistanceM > 0) && (
                <T style={{ fontSize: 12, marginTop: 2, color: k.sub }}>
                  {s.completedDistanceM > 0 ? fmt.dist(s.completedDistanceM) : "—"}
                  {s.plannedDistanceM > 0 ? ` / ${fmt.dist(weekGoal(s).distanceM)}` : ""}
                </T>
              )}
            </View>
          ))}
        </View>
      )}
      {extra ? <T small style={{ color: k.sub }}>{extra}</T> : null}
      {f && (
        <View>
          <View style={{ flexDirection: "row", gap: 16 }}>
            {fit("Estado físico", f.ctl, c.accent)}
            {fit("Fatiga", f.atl, k.atl)}
            {fit("Forma", f.tsb, k.tsb)}
          </View>
          {f.projected && <T style={{ fontSize: 12, color: k.sub }}>Previsión para el domingo</T>}
        </View>
      )}
    </View>
  );
}

/** Los siete días como una cordillera: la altura es la carga; lo relleno, hecho; lo discontinuo, por hacer. */
export function WeekRidge({ days, today, selected, width, onPick }: { days: (RidgeDay & { date: string })[]; today: string; selected?: string; width: number; onPick: (date: string) => void }) {
  const c = useColors();
  const k = useWeekColors();
  const still = useReduceMotion();
  const H = 150;
  const loads = days.map(dayLoad);
  const scale = 112 / Math.max(120, ...loads.map((l) => l.done + l.pending));
  const done = ridge(loads.map((l) => l.done * scale), width, H, 2.1, 220);
  const next = ridge(loads.map((l) => (l.pending ? (l.done + l.pending) * scale : 0)), width, H, 2.1, 220);
  const doneLine = ridgeLine(done, H);
  const nextLine = ridgeLine(next, H);
  const step = width / 7;
  // La cordillera crece desde el suelo al abrir cada semana.
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) return rise.setValue(1);
    Animated.timing(rise, { toValue: 1, duration: 800, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [rise, still]);
  return (
    <View style={{ width }}>
      <View style={{ height: H }}>
        {days.map((d, i) => d.date === today && (
          <Svg key={d.date} width={step} height={H} style={{ position: "absolute", left: i * step }}>
            <Defs><LinearGradient id="beam" x2="0" y2="1"><Stop stopColor={c.accent} stopOpacity={0} /><Stop offset="1" stopColor={c.accent} stopOpacity={0.3} /></LinearGradient></Defs>
            <Rect x={step * 0.08} width={step * 0.84} height={H} fill="url(#beam)" />
          </Svg>
        ))}
        <Animated.View style={{ height: H, transformOrigin: "bottom", transform: [{ scaleY: rise }] }}>
          <Svg width={width} height={H}>
            <Defs>
              <LinearGradient id="sport" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="0">
                {loads.flatMap((l, i) => [0.12, 0.88].map((o) => <Stop key={`${i}${o}`} offset={(i + o) / 7} stopColor={sportColor(l.sport)} />))}
              </LinearGradient>
            </Defs>
            {/* Sin carga no hay trazo: en iOS, un trazado vacío con degradado pinta el rectángulo entero. */}
            {nextLine && (
              <G fill="none">
                <Path d={ridgeArea(next, H)} fill="url(#sport)" opacity={0.16} />
                <Path d={nextLine} stroke="url(#sport)" strokeWidth={2} strokeDasharray="5 5" />
              </G>
            )}
            {doneLine && (
              <G fill="none">
                <Path d={ridgeArea(done, H)} fill="url(#sport)" opacity={0.42} />
                <Path d={doneLine} stroke="url(#sport)" strokeWidth={2} />
              </G>
            )}
          </Svg>
        </Animated.View>
        {loads.map((l, i) => {
          const tss = l.done + l.pending;
          return tss > 0 && (
            <Animated.View key={i} pointerEvents="none" style={{ position: "absolute", left: i * step - 10, width: step + 20, bottom: tss * scale + 3, alignItems: "center", opacity: rise }}>
              <T maxFontSizeMultiplier={1.2} style={{ fontSize: 16, fontWeight: "700" }}>{Math.round(tss)}</T>
            </Animated.View>
          );
        })}
      </View>
      <View style={{ flexDirection: "row" }}>
        {days.map((d, i) => {
          const isToday = d.date === today;
          const tss = Math.round(loads[i]!.done + loads[i]!.pending);
          return (
            <Pressable
              key={d.date}
              onPress={() => onPick(d.date)}
              accessibilityRole="button"
              accessibilityState={{ selected: d.date === selected }}
              accessibilityLabel={`${capitalize(fmt.dayLong(d.date))}${isToday ? ", hoy" : ""}, ${tss} TSS`}
              style={{ flex: 1, alignItems: "center", paddingVertical: 4 }}
            >
              <View style={{ minWidth: 36, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: d.date === selected ? c.text : "transparent", backgroundColor: isToday ? c.accentFill : "transparent" }}>
                <T maxFontSizeMultiplier={1.2} style={{ fontSize: 17, fontWeight: "700", color: isToday ? c.onAccent : c.text }}>{Number(d.date.slice(8))}</T>
              </View>
              <T maxFontSizeMultiplier={1.2} style={{ fontSize: 12, color: isToday ? c.accent : k.sub }}>{WEEKDAYS[i]}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** La carga de varias semanas, una cumbre por semana; la última es la de ahora (Coach). Al tocar una se abre. */
export function LoadRidge({ weeks, width, onWeek }: { weeks: Season["weeks"]; width: number; onWeek: (week: string) => void }) {
  const c = useColors();
  const k = useWeekColors();
  const H = 140;
  const scale = 100 / Math.max(1, ...weeks.map((w) => w.completedTss + w.pendingTss));
  const done = ridge(weeks.map((w) => w.completedTss * scale), width, H, 1.8, 200);
  const next = ridge(weeks.map((w) => (w.pendingTss ? (w.completedTss + w.pendingTss) * scale : 0)), width, H, 1.8, 200);
  const step = width / weeks.length;
  return (
    <View style={{ width }}>
      <Svg width={width} height={H}>
        <Path d={ridgeArea(next, H)} fill={c.accent} opacity={0.14} />
        <Path d={ridgeArea(done, H)} fill={c.accent} opacity={0.36} />
        <Path d={ridgeLine(next, H)} fill="none" stroke={c.accent} strokeWidth={2} strokeDasharray="5 5" />
        <Path d={ridgeLine(done, H)} fill="none" stroke={c.accent} strokeWidth={2.2} />
      </Svg>
      {weeks.map((w, i) => {
        const tss = w.completedTss + w.pendingTss;
        return tss > 0 && (
          <View key={w.week} pointerEvents="none" style={{ position: "absolute", left: i * step, width: step, top: H - tss * scale - 24, alignItems: "center" }}>
            <T maxFontSizeMultiplier={1.2} style={{ fontSize: 16, fontWeight: "700" }}>{Math.round(tss)}</T>
          </View>
        );
      })}
      <View style={{ flexDirection: "row" }}>
        {weeks.map((w, i) => (
          <Pressable key={w.week} onPress={() => onWeek(w.week)} accessibilityRole="button" accessibilityLabel={`Semana del ${weekRange(w.week)}, ${Math.round(w.completedTss + w.pendingTss)} TSS`} style={{ flex: 1, alignItems: "center", minHeight: 44, paddingTop: 6 }}>
            <T small bold maxFontSizeMultiplier={1.2} style={{ color: i === weeks.length - 1 ? c.accent : c.text }}>{fmt.short(w.week)}</T>
            {i === weeks.length - 1 && <T maxFontSizeMultiplier={1.2} style={{ fontSize: 12, color: k.sub }}>esta semana</T>}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Otra semana, en una fila con el color de cada entreno: al tocarla se abre arriba. */
export function WeekRow({ week, days, wk, today, onOpen }: { week: string; days: CalendarDay[]; wk: WeekTotals | undefined; today: string; onOpen: () => void }) {
  const c = useColors();
  const k = useWeekColors();
  const goal = wk && weekGoal(wk);
  const past = addDays(week, 6) < today;
  const f = wk?.fitness;
  const text = wk && goal ? (past ? `${hm(wk.completedDurationS)} de ${hm(goal.durationS)} h · ${Math.round(wk.completedTss)} TSS` : `${hm(goal.durationS)} h · ${Math.round(goal.tss)} TSS`) : "";
  const names = days.flatMap((d) => [...d.events.map((e) => e.name), ...d.workouts.map((w) => w.title), ...d.activities.map((a) => a.title ?? activityLabel(a))]);
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`Semana del ${weekRange(week)}. ${text}. ${names.join(", ")}`}
      style={({ pressed }) => ({ gap: 8, padding: 16, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: k.line, backgroundColor: k.cell, opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <T bold>{weekRange(week)}</T>
          <T small style={{ color: k.sub }}>{text}</T>
        </View>
        {f && (
          <View style={{ alignItems: "flex-end" }}>
            <T bold style={{ fontSize: 17, color: k.tsb }}>{signed(f.tsb)}</T>
            <T style={{ fontSize: 12, color: k.sub }}>Forma · {f.ctl} / {f.atl}</T>
          </View>
        )}
      </View>
      <View style={{ flexDirection: "row", gap: 5 }}>
        {days.map((d) => {
          const chips = [
            ...d.events.map((e) => ({ id: e.id, color: c.accentFill, done: true })),
            ...d.notes.map((n) => ({ id: n.id, color: "#eab308", done: true })),
            ...d.workouts.map((w) => ({ id: w.id, color: w.status === "missed" ? c.missed : sportColor(w.sport), done: !!w.activity })),
            ...d.activities.map((a) => ({ id: a.id, color: sportColor(a.sport), done: true })),
          ];
          return (
            <View key={d.date} style={{ flex: 1, gap: 3 }}>
              <T maxFontSizeMultiplier={1.2} style={{ fontSize: 12, textAlign: "center", color: k.sub }}>{Number(d.date.slice(8))}</T>
              {chips.map((x) => <View key={x.id} style={{ height: 16, borderRadius: 6, borderWidth: 1.2, borderStyle: x.done ? "solid" : "dashed", borderColor: x.color, backgroundColor: `${x.color}${x.done ? "b3" : "33"}` }} />)}
            </View>
          );
        })}
      </View>
    </Pressable>
  );
}
