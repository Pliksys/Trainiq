import { weekGoal } from "@trainiq/client";
import { SPORT_LABELS, activityLabel, addDays, startOfWeek } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { AiCard } from "../../../components/AiCard";
import { ZoneWeekCard } from "../../../components/ZoneTime";
import { Card, ErrorText, Loading, Row, Screen, SportDot, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { fmt } from "../../../lib/format";
import { useColors } from "../../../lib/theme";
import { Icon } from "../../../components/Icon";

const h = (s: number) => fmt.dur(s).replace(/:\d\d$/, "");
const km = (m: number) => (m / 1000).toFixed(1).replace(".", ",");

/** Esta semana: planificado frente a hecho por deporte y día, y el análisis de la IA. */
export default function Semana() {
  const c = useColors();
  const [from, setFrom] = useState<string | undefined>(undefined);
  const q = useQuery({ queryKey: ["week", from ?? null], queryFn: () => api.week(from) });
  const weekFrom = q.data?.from;
  const zones = useQuery({ queryKey: ["zone-time", weekFrom], queryFn: () => api.zoneTime(weekFrom!, weekFrom!), enabled: !!weekFrom });
  if (q.isPending) return <Loading />;
  if (q.error) return <Screen onRefresh={q.refetch}><ErrorText error={q.error} /></Screen>;
  const w = q.data;
  const t = w.totals;
  const current = startOfWeek(w.today) === w.from;
  const icon = { completed: { s: "✓", c: c.ok }, missed: { s: "✕", c: c.danger }, planned: { s: "–", c: c.muted } } as const;
  return (
    <Screen onRefresh={q.refetch} refreshing={q.isRefetching}>
      <Row>
        <Pressable onPress={() => setFrom(addDays(w.from, -7))} hitSlop={10}><T style={{ color: c.accent, fontSize: 17 }}>‹</T></Pressable>
        <T bold style={{ flex: 1, textAlign: "center" }}>{fmt.short(w.from)} – {fmt.short(w.to)}{current ? " · esta semana" : ""}</T>
        <Pressable onPress={() => setFrom(addDays(w.from, 7))} hitSlop={10}><T style={{ color: c.accent, fontSize: 17 }}>›</T></Pressable>
      </Row>

      <Card>
        <Row>
          <T bold style={{ flex: 1 }}>Planificado y hecho</T>
          {w.compliance.pct != null && <T small bold style={{ color: w.compliance.pct >= 80 ? c.ok : w.compliance.pct >= 50 ? c.warn : c.missed }}>{w.compliance.pct} % cumplido</T>}
        </Row>
        <Row>
          <View style={{ flex: 1.15 }} />
          <T muted small style={{ flex: 1 }}>Tiempo</T>
          <T muted small style={{ flex: 1 }}>Km</T>
          <T muted small style={{ flex: 0.95 }}>TSS</T>
        </Row>
        {w.bySport.map((s) => (
          <Row key={s.sport}>
            <View style={{ flex: 1.15, flexDirection: "row", alignItems: "center", gap: 6 }}><SportDot sport={s.sport} /><T small>{SPORT_LABELS[s.sport]}</T></View>
            <T small style={{ flex: 1 }}>{h(s.completedDurationS)}<T muted small> / {h(weekGoal(s).durationS)}</T></T>
            <T small style={{ flex: 1 }}>{s.completedDistanceM || s.plannedDistanceM ? <>{km(s.completedDistanceM)}<T muted small> / {km(weekGoal(s).distanceM)}</T></> : "—"}</T>
            <T small numberOfLines={1} style={{ flex: 0.95 }}>{Math.round(s.completedTss)}<T muted small> / {Math.round(weekGoal(s).tss)}</T></T>
          </Row>
        ))}
        <Row>
          <T small bold style={{ flex: 1.15 }}>Total</T>
          <T small bold style={{ flex: 1 }}>{h(t.completedDurationS)}<T muted small> / {h(weekGoal(t).durationS)}</T></T>
          <T small bold style={{ flex: 1 }}>{km(t.completedDistanceM)}<T muted small> / {km(weekGoal(t).distanceM)}</T></T>
          <T small bold numberOfLines={1} style={{ flex: 0.95 }}>{Math.round(t.completedTss)}<T muted small> / {Math.round(weekGoal(t).tss)}</T></T>
        </Row>
      </Card>

      {zones.data && <ZoneWeekCard key={w.from} entries={zones.data.weeks[0]?.entries ?? []} />}

      <Card title="Día a día">
        {w.days.map((d) => (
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

      <AiCard kind="week" refId={w.from} title={current ? "Cómo va la semana" : "Cómo fue la semana"} />
    </Screen>
  );
}
