import { useQuery, useQueryClient } from "@tanstack/react-query";
import { defaultSession, todaySessions, trackPoint } from "@trainiq/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { runGarminAutoSync } from "../autoSync";
import { CoachPhrase } from "../components/AiCard";
import { AlertCards } from "../components/Alerts";
import { ConditionCard } from "../components/GarminHome";
import { Icon } from "../components/Icon";
import { WeatherIcon, useWeather } from "../components/Weather";
import { Countdown, Hero } from "../components/home/Hero";
import { ConsistencyPanel, DayPanel, EventsPanel, FormPanel, MetricStrip, RecentPanel, RecoveryPanel, WeekPanel } from "../components/home/Panels";
import { TerrainBackground, TerrainCredit, useTerrain } from "../components/home/Terrain";
import { ErrorText, Loading, fmt } from "../components/ui";

/** Inicio: lo de hoy en grande sobre el terreno donde se entrenó y, alrededor, cómo estás y la semana. */
export function DashboardPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard });
  const { home, terrain, relief } = useTerrain();
  // Al entrar en Inicio, kcal y pasos al día.
  useEffect(() => runGarminAutoSync(qc), [qc]);

  const [picked, setPicked] = useState<string | null>(null);
  const anchor = useRef<HTMLElement>(null);
  const hover = useRef<number | null>(null);
  const cursor = useRef<SVGLineElement>(null);
  const sessions = q.data ? todaySessions(q.data, home.data) : [];
  const current = sessions.find((s) => s.id === picked) ?? defaultSession(sessions);
  // Solo va sobre el terreno la ruta de la que sale el relieve; otra de hoy puede ser de otro sitio.
  const track = current?.track?.lat && terrain && current.trackId === terrain ? current.track : null;
  const tip = useCallback((i: number) => (track ? trackPoint(track, i) : ""), [track]);

  if (q.isLoading || home.isLoading) return <Loading />;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const d = q.data;

  return (
    <div className="home">
      {relief && <TerrainBackground relief={relief} track={track} anchor={anchor} hover={hover} cursor={cursor} tip={tip} />}
      <TopBar name={d.athlete.name} today={d.today} />
      <AlertCards />
      <div className="bento">
        <Hero d={d} sessions={sessions} current={current} onPick={setPicked} anchor={anchor} hover={hover} cursor={cursor} relief={track && relief} />
        <div className="b-col">
          <RecoveryPanel d={d} home={home.data} part="rings" />
          <RecoveryPanel d={d} home={home.data} part="sleep" />
        </div>
        <div className="b-col">
          {d.nextKeyEvent && <Countdown e={d.nextKeyEvent} />}
          <div className="card b-coach"><CoachPhrase /></div>
          <RecoveryPanel d={d} home={home.data} part="battery" />
        </div>
        <MetricStrip d={d} />
        <WeekPanel d={d} />
        {home.data && <ConsistencyPanel c={home.data.consistency} today={d.today} />}
        <DayPanel d={d} />
        <FormPanel d={d} />
        <RecentPanel d={d} />
        <div className="b-col">
          {d.garmin?.condition && <ConditionCard c={d.garmin.condition} />}
          <EventsPanel d={d} />
        </div>
      </div>
      {relief && <TerrainCredit />}
    </div>
  );
}

/** Saludo, fecha y tiempo, en la barra del logo. */
function TopBar({ name, today }: { name: string; today: string }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById("topbar-slot")), []);
  const day = useWeather().data?.day?.day;
  if (!slot) return null;
  return createPortal(
    <>
      <h1>Hola, {name.split(" ")[0]}</h1>
      <span className="muted">{fmt.date(today, { weekday: "long", day: "numeric", month: "long" })}</span>
      {day && (
        <div className="top-wx" title={`Hoy en ${day.place} (Open-Meteo)`}>
          <span><WeatherIcon code={day.code} size={18} /><b>{Math.round(day.maxC)}°</b> máx. <b>{Math.round(day.minC)}°</b> mín.</span>
          <span><Icon name="wind" size={18} /><b>{Math.round(day.windMaxKmh)} km/h</b></span>
          <span><Icon name="rain" size={18} /><b>{day.precipProbMax} %</b></span>
        </div>
      )}
    </>,
    slot,
  );
}
