import { useQuery, useQueryClient } from "@tanstack/react-query";
import { defaultSession, todaySessions } from "@trainiq/client";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Animated, View } from "react-native";
import { CoachPhrase } from "../../../components/AiCard";
import { AlertCards } from "../../../components/Alerts";
import { ConditionCard } from "../../../components/GarminHome";
import { Hero, useGlass } from "../../../components/home/Hero";
import { DayPanel, EventsPanel, FormPanel, MetricStrip, RecentPanel, RecoveryPanel, WeekPanel } from "../../../components/home/Panels";
import { useRouteControl } from "../../../components/home/RouteMap";
import { RouteScene, TerrainCredit, TerrainLayer, useTerrain } from "../../../components/home/Terrain";
import { EventItem, NoteItem } from "../../../components/items";
import { NutritionCard } from "../../../components/Nutrition";
import { BEFORE_SCROLL, ErrorText, Loading, OnTerrain, Screen, T } from "../../../components/ui";
import { useWeather } from "../../../components/Weather";
import { api } from "../../../lib/api";
import { runGarminAutoSync } from "../../../lib/autoSync";
import { capitalize, fmt } from "../../../lib/format";
import { useScaleWatch } from "../../../lib/scale";

/** Inicio: lo de hoy en grande sobre el terreno donde se entrenó y, debajo, cómo estás y la semana. */
export default function Inicio() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  const wx = useWeather();
  const { home, terrain, relief } = useTerrain();
  const glass = useGlass();
  // Al entrar en Inicio, kcal y pasos al día.
  useFocusEffect(useCallback(() => runGarminAutoSync(qc), [qc]));
  // Con Inicio abierto, subirse a la báscula abre el pesaje.
  useScaleWatch();
  const [scroll] = useState(() => new Animated.Value(BEFORE_SCROLL));
  const [picked, setPicked] = useState<string | null>(null);
  // Dónde cae la escena: el bloque de hoy dentro del contenido y el hueco dentro del bloque.
  const [heroY, setHeroY] = useState<number | null>(null);
  const [spaceY, setSpaceY] = useState<number | null>(null);
  const sessions = q.data ? todaySessions(q.data, home.data) : [];
  const current = sessions.find((s) => s.id === picked) ?? defaultSession(sessions);
  // Solo va sobre el terreno la ruta de la que sale el relieve; otra de hoy puede ser de otro sitio.
  const track = current?.track?.lat && current.trackId === terrain ? current.track : null;
  const control = useRouteControl();

  if (q.isPending) return <Loading />;
  if (q.error) return <Screen onRefresh={q.refetch}><ErrorText error={q.error} /></Screen>;
  const d = q.data;
  const today = d.week.days.find((x) => x.date === d.today);

  return (
    <Screen
      scroll={scroll}
      background={
        terrain && relief && heroY != null && spaceY != null
          ? track
            ? <RouteScene key={terrain} id={terrain} relief={relief} track={track} control={control} scroll={scroll} center={heroY + spaceY} />
            : <TerrainLayer key={terrain} id={terrain} scroll={scroll} center={heroY + spaceY} />
          : null
      }
      onRefresh={() => {
        runGarminAutoSync(qc);
        // Al tirar para actualizar se piden siempre los datos de hoy, aunque sean de hace menos de 5 min.
        void api.metrics
          .refresh(d.today)
          .then(() => {
            for (const k of ["dashboard", "nutrition", "metrics"]) void qc.invalidateQueries({ queryKey: [k] });
          })
          .catch(() => {}); // sin red o sin Garmin
        void Promise.all([q.refetch(), home.refetch(), wx.refetch()]);
      }}
      refreshing={q.isRefetching}
    >
      <T>{capitalize(fmt.dayLong(d.today))}</T>
      <AlertCards />
      {today?.events.map((e) => <EventItem key={e.id} e={e} />)}
      {today?.notes?.map((n) => <NoteItem key={n.id} n={n} />)}
      <View onLayout={(e) => setHeroY(e.nativeEvent.layout.y)}>
        <Hero d={d} sessions={sessions} current={current} onPick={setPicked} relief={track && relief} control={control} onSpace={setSpaceY} wx={wx.data?.day} />
      </View>
      <OnTerrain.Provider value><CoachPhrase /></OnTerrain.Provider>
      <MetricStrip d={d} />
      <RecoveryPanel d={d} home={home.data} />
      <WeekPanel d={d} />
      {d.garmin && <DayPanel g={d.garmin} />}
      {/* Lo guardado en el móvil antes de la 0.55 no la trae. */}
      {d.nutrition && <NutritionCard n={d.nutrition} date={d.today} style={glass} />}
      <FormPanel d={d} />
      <EventsPanel d={d} />
      {d.garmin?.condition && <ConditionCard f={d.garmin.condition} style={glass} />}
      <RecentPanel d={d} />
      {relief && <TerrainCredit />}
    </Screen>
  );
}
