import type { CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { weatherCode, weatherLine, type WeatherDay, type WeatherTip } from "@trainiq/core";
import type { DayWeather } from "@trainiq/client";
import { api } from "../api";
import { Icon, type IconName } from "./Icon";

/** Tiempo de hoy (u otro día) de la localidad del atleta: una consulta por hora. */
export function useWeather(date?: string) {
  return useQuery({ queryKey: ["weather", date ?? "today"], queryFn: () => api.weather.get(date), staleTime: 30 * 60_000, retry: false });
}

const TIP_ICON: Record<WeatherTip["kind"], IconName> = { rain: "rain", storm: "storm", heat: "thermo", cold: "thermo", wind: "wind" };

export function WeatherIcon({ code, size }: { code: number; size?: number }) {
  const c = weatherCode(code);
  return <Icon name={c.icon} size={size} title={c.label} className={c.icon === "rain" || c.icon === "storm" ? "rainy" : undefined} />;
}

/** Consejos del tiempo (lluvia, calor, viento…), en ámbar. */
export function WeatherTips({ tips }: { tips: WeatherTip[] }) {
  return (
    <>
      {tips.map((t) => (
        <div key={t.kind} className="wx-tip">
          <Icon name={TIP_ICON[t.kind]} />
          <span>{t.text}</span>
        </div>
      ))}
    </>
  );
}

/** Tira por horas (cada dos, de 8 a 20 h), consejos y localidad. Solo si hay entreno de fuera. */
export function WeatherStrip({ wx }: { wx: DayWeather }) {
  if (!wx.outdoor) return null;
  const hours = wx.day.hours.filter((h) => h.hour >= 8 && h.hour <= 20 && h.hour % 2 === 0);
  return (
    <div className="wx">
      {hours.length ? (
        <div className="wx-hours" style={{ "--n": hours.length } as CSSProperties}>
          {hours.map((h) => (
            <div key={h.hour} className="wx-h">
              <span>{h.hour} h</span>
              <WeatherIcon code={h.code} size={20} />
              <b>{Math.round(h.tempC)}°</b>
              <span className={h.precipProb >= 30 ? "rain" : undefined}>{h.precipProb >= 30 ? `${h.precipProb} %` : " "}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="row small" style={{ gap: 8 }}><WeatherIcon code={wx.day.code} /> {weatherLine(wx.day)}</div>
      )}
      <WeatherTips tips={wx.tips} />
      <span className="wx-foot">{wx.day.place} · Open-Meteo</span>
    </div>
  );
}

/** Previsión diaria resumida de una carrera. */
export function RaceWeather({ day, tips }: { day: Omit<WeatherDay, "hours">; tips: WeatherTip[] }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row small" style={{ gap: 8 }}>
        <WeatherIcon code={day.code} />
        <span>Previsión en {day.place}: {weatherLine({ ...day, hours: [] })}</span>
      </div>
      <WeatherTips tips={tips} />
    </div>
  );
}
