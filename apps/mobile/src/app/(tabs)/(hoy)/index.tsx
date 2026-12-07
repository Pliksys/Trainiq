import type { FormStatus } from "@trainiq/client";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { ActivityItem, EventItem, NoteItem, WorkoutItem } from "../../../components/items";
import { Card, ErrorText, Loading, Row, Screen, Stat, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { capitalize, fmt } from "../../../lib/format";
import { useColors } from "../../../lib/theme";

const FORM: Record<FormStatus, string> = {
  fresh: "Fresco",
  neutral: "Neutro",
  optimal: "Carga óptima",
  high_risk: "Riesgo alto",
  transition: "Transición",
};

export default function Hoy() {
  const c = useColors();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  if (q.isPending) return <Loading />;
  if (q.error) return <Screen onRefresh={q.refetch}><ErrorText error={q.error} /></Screen>;
  const d = q.data;
  const today = d.week.days.find((x) => x.date === d.today);
  const nothing = !today || (!today.workouts.length && !today.activities.length);
  const tsbColor = d.form.tsb > 5 ? c.ok : d.form.tsb < -20 ? c.danger : d.form.tsb < -10 ? c.warn : c.text;
  const w = d.week.totals;

  return (
    <Screen onRefresh={q.refetch} refreshing={q.isRefetching}>
      <T muted>{capitalize(fmt.dayLong(d.today))}</T>

      <View style={{ gap: 8 }}>
        {today?.events.map((e) => <EventItem key={e.id} e={e} />)}
        {today?.notes?.map((n) => <NoteItem key={n.id} n={n} />)}
        {today?.workouts.map((x) => <WorkoutItem key={x.id} w={x} />)}
        {today?.activities.map((a) => <ActivityItem key={a.id} a={a} />)}
        {nothing && (
          <Card>
            <T muted>Nada planificado para hoy. Día de descanso.</T>
          </Card>
        )}
      </View>

      <Card title="Forma">
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label="Fitness (CTL)" value={Math.round(d.form.ctl)} />
          <Stat label="Fatiga (ATL)" value={Math.round(d.form.atl)} />
          <Stat label="Forma (TSB)" value={Math.round(d.form.tsb)} color={tsbColor} />
        </Row>
        <T muted small>
          {FORM[d.form.status]} · rampa {d.form.rampRate > 0 ? "+" : ""}
          {d.form.rampRate.toFixed(1)} CTL/sem
        </T>
      </Card>

      <Card title="Esta semana">
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label="TSS" value={Math.round(w.completedTss)} hint={`de ${Math.round(w.plannedTss)}`} />
          <Stat label="Tiempo" value={fmt.dur(w.completedDurationS).replace(/:\d\d$/, "")} hint={`de ${fmt.dur(w.plannedDurationS).replace(/:\d\d$/, "")}`} />
          <Stat label="Cumplimiento" value={d.week.compliance.pct == null ? "—" : `${Math.round(d.week.compliance.pct)} %`} />
        </Row>
      </Card>

      {d.nextKeyEvent && (
        <View style={{ gap: 8 }}>
          <T bold>Próximo objetivo</T>
          <EventItem e={d.nextKeyEvent} daysToGo={d.nextKeyEvent.daysToGo} />
        </View>
      )}

      {d.recentActivities.length > 0 && (
        <View style={{ gap: 8 }}>
          <Row>
            <T bold>Últimas actividades</T>
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => router.push("/actividades")} hitSlop={8}>
              <T style={{ color: c.accent }}>Ver todas</T>
            </Pressable>
          </Row>
          {d.recentActivities.slice(0, 5).map((a) => <ActivityItem key={a.id} a={a} showDate />)}
        </View>
      )}
    </Screen>
  );
}
