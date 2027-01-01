import { weekGoal } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, addDays, startOfWeek } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { AiCard } from "../../../components/AiCard";
import { SceneScreen } from "../../../components/home/Terrain";
import { WeekRidge, useWeekColors, weekRange } from "../../../components/Week";
import { ZoneWeekCard } from "../../../components/ZoneTime";
import { Card, ErrorText, Loading, Row, Screen, SportDot, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { fmt } from "../../../lib/format";
import { sportColor, useColors } from "../../../lib/theme";
import { Icon } from "../../../components/Icon";

const h = (s: number) => fmt.dur(s).replace(/:\d\d$/, "");
const km = (m: number) => (m / 1000).toFixed(1).replace(".", ",");

/** Esta semana, sobre el relieve: la semana como cordillera, hecho y previsto, y la IA. */
export default function Semana() {
  const c = useColors();
  const k = useWeekColors();
  const { width } = useWindowDimensions();
  // `?d=`: la semana que se abre (p. ej. desde Coach).
  const { d } = useLocalSearchParams<{ d?: string }>();
  const [from, setFrom] = useState<string | undefined>(d);
  const [day, setDay] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["week", from ?? null], queryFn: () => api.week(from) });
  const weekFrom = q.data?.from;
  const zones = useQuery({ queryKey: ["zone-time", weekFrom], queryFn: () => api.zoneTime(weekFrom!, weekFrom!), enabled: !!weekFrom });
  if (q.isPending) return <Loading />;
  if (q.error) return <Screen onRefresh={q.refetch}><ErrorText error={q.error} /></Screen>;
  const w = q.data;
  const t = w.totals;
  const current = startOfWeek(w.today) === w.from;
  const goal = weekGoal(t);
  const go = (days: number) => {
    setDay(null);
    setFrom(addDays(w.from, days));
  };
  const kpi = (value: string, label: string) => (
    <View key={label}>
      <T style={{ fontSize: 20, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{value}</T>
      <T small>{label}</T>
    </View>
  );
  const arrow = (days: number, name: "chevron.left" | "chevron.right", glyph: string, label: string) => (
    <Pressable onPress={() => go(days)} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ width: 44, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: `${c.panel}e6`, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={name} glyph={glyph} size={16} color={c.text} />
    </Pressable>
  );
  const icon = { completed: { s: "✓", c: c.ok }, missed: { s: "✕", c: c.danger }, planned: { s: "–", c: c.muted } } as const;
  return (
    <SceneScreen onRefresh={q.refetch} refreshing={q.isRefetching}>
      <Row>
        <View style={{ flex: 1 }}>
          <T bold style={{ fontSize: 20 }}>{weekRange(w.from)}</T>
          {current ? <T small>esta semana</T> : <Pressable hitSlop={10} onPress={() => { setDay(null); setFrom(undefined); }}><T small style={{ color: c.accent, fontWeight: "600" }}>Ir a esta semana</T></Pressable>}
        </View>
        {arrow(-7, "chevron.left", "‹", "Semana anterior")}
        {arrow(7, "chevron.right", "›", "Semana siguiente")}
      </Row>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 20, rowGap: 6 }}>
        {kpi(h(t.completedDurationS), `de ${h(goal.durationS)} h`)}
        {kpi(String(Math.round(t.completedTss)), `de ${Math.round(goal.tss)} TSS`)}
        {kpi(km(t.completedDistanceM), goal.distanceM > t.completedDistanceM ? `de ${km(goal.distanceM)} km` : "km")}
        {w.compliance.planned > 0 && kpi(`${w.compliance.completed} de ${w.compliance.planned}`, "sesiones")}
        {w.compliance.pct != null && kpi(`${w.compliance.pct} %`, "cumplido")}
      </View>

      <View style={{ marginHorizontal: -16 }}>
        <WeekRidge key={w.from} days={w.days.map((x) => ({ date: x.date, workouts: x.workouts, activities: x.unplanned }))} today={w.today} selected={day ?? undefined} width={width} onPick={(date) => setDay(date === day ? null : date)} />
      </View>

      <AiCard key={w.from} kind="week" refId={w.from} title="Coach IA" />

      <Card>
        <T bold>Hecho y previsto por deporte</T>
        {w.bySport.length === 0 && <T muted small>Nada planificado ni hecho esta semana.</T>}
        {w.bySport.map((s) => {
          const g = weekGoal(s);
          const share = g.durationS > 0 ? Math.min(100, (s.completedDurationS / g.durationS) * 100) : s.completedDurationS > 0 ? 100 : 0;
          return (
            <View key={s.sport} style={{ gap: 5, paddingTop: 2 }}>
              <Row>
                <SportDot sport={s.sport} />
                <T small style={{ flex: 1 }}>{SPORT_LABELS[s.sport]}</T>
                <T bold>{h(s.completedDurationS)} <T muted small>/ {h(g.durationS)}</T></T>
              </Row>
              <View style={{ height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: `${k.sub}40` }}>
                <View style={{ height: 6, borderRadius: 3, width: `${share}%`, backgroundColor: sportColor(s.sport) }} />
              </View>
              <T muted small>
                {s.completedDistanceM || g.distanceM ? `${km(s.completedDistanceM)}${g.distanceM > s.completedDistanceM ? ` / ${km(g.distanceM)}` : ""} km · ` : ""}
                {Math.round(s.completedTss)} / {Math.round(g.tss)} TSS
              </T>
            </View>
          );
        })}
      </Card>

      {zones.data && <ZoneWeekCard key={w.from} entries={zones.data.weeks[0]?.entries ?? []} />}

      <Card>
        <T bold>{day ? fmt.dayLong(day) : "Día a día"}</T>
        {w.days.filter((x) => !day || x.date === day).map((d) => (
          <View key={d.date} style={{ flexDirection: "row", gap: 8, paddingVertical: 4 }}>
            <T muted small style={{ width: 34, marginTop: 1 }}>{fmt.weekdayShort(d.date)}</T>
            <View style={{ flex: 1, gap: 3 }}>
              {d.events.map((e) => <Row key={e.id} style={{ gap: 5 }}><Icon name="flag.checkered" color={c.text} size={14} glyph="🏁" /><T small bold>{e.name}</T></Row>)}
              {d.workouts.map((wk) => (
                <Pressable key={wk.id} onPress={() => router.push(`/workout/${wk.id}`)}>
                  <T small>
                    <T small bold style={{ color: icon[wk.status].c }}>{icon[wk.status].s} </T>
                    {wk.title} · {fmt.tss(wk.activity?.tss ?? wk.plannedTss)} TSS
                  </T>
                </Pressable>
              ))}
              {d.unplanned.map((a) => (
                <Pressable key={a.id} onPress={() => router.push(`/activity/${a.id}`)}>
                  <T small>
                    <T small bold style={{ color: c.ok }}>✓ </T>
                    {a.title ?? activityLabel(a)} · {fmt.tss(a.tss)} TSS <T small style={{ color: c.warn }}>no planificada</T>
                  </T>
                </Pressable>
              ))}
              {d.workouts.length + d.unplanned.length === 0 && <T muted small>Descanso</T>}
            </View>
          </View>
        ))}
      </Card>

    </SceneScreen>
  );
}
