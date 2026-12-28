import { FORM_STATES, READINESS_LABELS } from "@trainiq/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { Pressable, View } from "react-native";
import { ActivityItem, EventItem, NoteItem, WorkoutItem } from "../../../components/items";
import { PmcChart } from "../../../components/PmcChart";
import { AlertCards } from "../../../components/Alerts";
import { ConditionCard, GarminDayCard, GarminWaitingCard } from "../../../components/GarminHome";
import { RaceWeather, WeatherCard, useWeather } from "../../../components/Weather";
import { ListRow, ListSection } from "../../../components/list";
import { Avatar } from "../../../components/Avatar";
import { NutritionCard } from "../../../components/Nutrition";
import { WeightCard } from "../../../components/Weight";
import { useScaleWatch } from "../../../lib/scale";
import { Card, ErrorText, Loading, Row, Screen, Stat, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { runGarminAutoSync } from "../../../lib/autoSync";
import { capitalize, fmt } from "../../../lib/format";
import { useColors } from "../../../lib/theme";

const hm = (s: number) => fmt.dur(s).replace(/:\d\d$/, "");

export default function Hoy() {
  const c = useColors();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const wx = useWeather();
  const qc = useQueryClient();
  // Al entrar en Hoy, kcal y pasos al día.
  useFocusEffect(useCallback(() => runGarminAutoSync(qc), [qc]));
  // Con Hoy abierta, subirse a la báscula abre el pesaje.
  useScaleWatch();
  // El perfil y la configuración, siempre a mano: también mientras carga o si falla.
  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable onPress={() => router.push("/ajustes")} hitSlop={8} accessibilityRole="button" accessibilityLabel="Perfil y configuración">
            <Avatar user={me.data} size={34} />
          </Pressable>
        ),
      }}
    />
  );
  if (q.isPending) return <>{header}<Loading /></>;
  if (q.error) return <>{header}<Screen onRefresh={q.refetch}><ErrorText error={q.error} /></Screen></>;
  const d = q.data;
  const today = d.week.days.find((x) => x.date === d.today);
  const nothing = !today || (!today.workouts.length && !today.activities.length);
  const st = FORM_STATES[d.form.status];
  const w = d.week.totals;
  const over = w.plannedTss > 0 ? Math.round(((w.completedTss - w.plannedTss) / w.plannedTss) * 100) : null;
  // Recuperación: la última noche con datos de Garmin.
  const rec = [...d.week.days].reverse().find((x) => x.date <= d.today && x.metrics)?.metrics;
  // Entreno largo de resistencia por hacer: plan de avituallamiento propuesto.
  const long = today?.workouts.find((x) => !x.activityId && (x.plannedDurationS ?? 0) >= 90 * 60 && !["strength", "mobility", "swim"].includes(x.sport));
  const gr = rec && d.garmin?.recovery?.date === rec.date ? d.garmin.recovery : null;
  const next = d.nextKeyEvent;
  const nextWx = next ? wx.data?.events.find((x) => x.eventId === next.id) : undefined;

  return (
    <>
    {header}
    <Screen
      onRefresh={() => {
        runGarminAutoSync(qc);
        // Al tirar para actualizar se piden siempre los datos de hoy, aunque sean de hace menos de 5 min.
        void api.metrics
          .refresh(d.today)
          .then(() => {
            for (const k of ["dashboard", "nutrition", "metrics"]) void qc.invalidateQueries({ queryKey: [k] });
          })
          .catch(() => {}); // sin red o sin Garmin
        void Promise.all([q.refetch(), wx.refetch()]);
      }}
      refreshing={q.isRefetching}
    >
      <T muted>{capitalize(fmt.dayLong(d.today))}</T>

      <AlertCards />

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
        {wx.data?.day && <WeatherCard wx={wx.data.day} />}
        {long && (
          <ListSection>
            <ListRow label="Avituallamiento" value={long.title} onPress={() => router.push({ pathname: "/fueling", params: { workoutId: long.id, title: long.title } })} />
          </ListSection>
        )}
      </View>

      {d.garmin?.day && <GarminDayCard day={d.garmin.day} />}
      {d.garmin?.yesterday && <GarminWaitingCard y={d.garmin.yesterday} />}

      {/* Lo guardado en el móvil antes de la 0.55 no la trae. */}
      {d.nutrition && <NutritionCard n={d.nutrition} date={d.today} />}

      {d.weight && <WeightCard w={d.weight} today={d.today} />}

      <Card onPress={() => router.push("/forma")}>
        <Row>
          <T style={{ fontSize: 13, fontWeight: "600", color: c.muted, textTransform: "uppercase", flex: 1 }}>Forma</T>
          <T style={{ color: c.faint, fontSize: 20 }}>›</T>
        </Row>
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label="Fitness (CTL)" value={Math.round(d.form.ctl)} color={c.accent} />
          <Stat label="Fatiga (ATL)" value={Math.round(d.form.atl)} color="#db2777" />
          <Stat label="Forma (TSB)" value={Math.round(d.form.tsb)} color={c.warn} />
        </Row>
        <PmcChart data={d.pmc.slice(Math.max(0, d.pmc.findIndex((p) => p.date === d.today) - 42))} today={d.today} height={54} />
        <Row>
          <View style={{ backgroundColor: `${st.color}1f`, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 }}>
            <T small bold style={{ color: st.color }}>{st.label}</T>
          </View>
          <T muted small style={{ flex: 1 }}>{d.upcomingEvents[0] ? `${d.upcomingEvents[0].name} en ${d.upcomingEvents[0].daysToGo} días` : st.hint}</T>
        </Row>
      </Card>

      <Card onPress={() => router.push("/semana")}>
        <Row>
          <T style={{ fontSize: 13, fontWeight: "600", color: c.muted, textTransform: "uppercase", flex: 1 }}>Esta semana</T>
          <T style={{ color: c.faint, fontSize: 20 }}>›</T>
        </Row>
        <Row style={{ justifyContent: "space-between" }}>
          <T small>Tiempo <T small bold>{hm(w.completedDurationS)}</T> / {hm(w.plannedDurationS)}</T>
          <T small>TSS <T small bold>{Math.round(w.completedTss)}</T> / {Math.round(w.plannedTss)}</T>
        </Row>
        <View style={{ height: 7, borderRadius: 4, backgroundColor: c.border, overflow: "hidden" }}>
          <View style={{ height: 7, borderRadius: 4, backgroundColor: c.progress, width: `${w.plannedTss > 0 ? Math.min(100, (w.completedTss / w.plannedTss) * 100) : w.completedTss > 0 ? 100 : 0}%` }} />
        </View>
        <T muted small>
          {d.week.compliance.planned
            ? `${d.week.compliance.completed} de ${d.week.compliance.planned} sesiones hechas`
            : w.plannedDurationS + w.plannedTss > 0
              ? "Lo planificado es para los próximos días"
              : "Nada planificado aún"}
          {/* La semana sigue en curso: ir por debajo del total aún no dice nada; por encima, sí. */}
          {over != null && over >= 10 ? ` · TSS un ${over} % por encima de lo planificado` : ""}
        </T>
      </Card>

      {rec && (
        <Card title="Recuperación">
          {gr?.score != null && (
            <Row>
              <T style={{ fontSize: 22, fontWeight: "700", color: gr.score < 25 ? c.danger : gr.score < 50 ? c.warn : c.ok }}>{gr.score}</T>
              <T small style={{ flex: 1 }}>
                Disposición{gr.level && READINESS_LABELS[gr.level] ? ` ${READINESS_LABELS[gr.level]!.toLowerCase()}` : ""}
                {gr.recoveryTimeMin != null && gr.recoveryTimeMin >= 60 ? ` · recuperación ${Math.round(gr.recoveryTimeMin / 60)} h` : ""}
              </T>
              {gr.bodyBatteryNow != null && <T muted small>Body Battery {gr.bodyBatteryNow}</T>}
            </Row>
          )}
          <Row style={{ alignItems: "flex-start" }}>
            <Stat label={`Sueño${rec.sleepScore ? ` · ${rec.sleepScore}` : ""}`} value={rec.sleepSeconds ? hm(rec.sleepSeconds) : "—"} />
            <Stat label={`VFC${rec.hrvWeeklyAvg ? ` · media ${rec.hrvWeeklyAvg}` : ""}`} value={rec.hrvLastNight ? `${rec.hrvLastNight} ms` : "—"} />
            <Stat label="FC reposo" value={rec.restingHr ?? "—"} />
          </Row>
        </Card>
      )}

      {d.garmin?.condition && <ConditionCard f={d.garmin.condition} />}

      {next && (
        <View style={{ gap: 8 }}>
          <T bold>Próximo objetivo</T>
          <EventItem e={next} daysToGo={next.daysToGo} />
          {nextWx && <RaceWeather w={nextWx} />}
          {next.type === "race" && (
            <ListSection>
              <ListRow label="Plan de avituallamiento" onPress={() => router.push({ pathname: "/fueling", params: { eventId: next.id, title: next.name } })} />
            </ListSection>
          )}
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
    </>
  );
}
