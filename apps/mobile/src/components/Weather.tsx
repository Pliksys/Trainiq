import type { DayWeather, EventWeather } from "@trainiq/client";
import { weatherCode, weatherLine, type WeatherIcon as WIcon, type WeatherTip } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import type { SFSymbol } from "expo-symbols";
import { View } from "react-native";
import { api } from "../lib/api";
import { useColors } from "../lib/theme";
import { Icon } from "./Icon";
import { T } from "./ui";

/** Tiempo de hoy (localidad del atleta) y de las carreras de los próximos 14 días. */
export function useWeather(date?: string) {
  return useQuery({ queryKey: ["weather", date ?? "today"], queryFn: () => api.weather.get(date), staleTime: 30 * 60_000, retry: false });
}

const SYMBOL: Record<WIcon, [SFSymbol, string]> = {
  sun: ["sun.max.fill", "☀"],
  partly: ["cloud.sun.fill", "⛅"],
  cloud: ["cloud.fill", "☁"],
  fog: ["cloud.fog.fill", "≡"],
  rain: ["cloud.rain.fill", "☂"],
  snow: ["cloud.snow.fill", "❄"],
  storm: ["cloud.bolt.rain.fill", "⚡"],
};
const TIP: Record<WeatherTip["kind"], [SFSymbol, string]> = {
  rain: ["cloud.rain.fill", "☂"],
  storm: ["cloud.bolt.rain.fill", "⚡"],
  heat: ["thermometer.sun.fill", "°"],
  cold: ["thermometer.snowflake", "°"],
  wind: ["wind", "~"],
};

export function WeatherSymbol({ code, size = 20 }: { code: number; size?: number }) {
  const c = useColors();
  const w = weatherCode(code);
  const [name, glyph] = SYMBOL[w.icon];
  return <Icon name={name} glyph={glyph} size={size} color={w.icon === "rain" || w.icon === "storm" ? c.accent : c.muted} />;
}

export function WeatherTips({ tips }: { tips: WeatherTip[] }) {
  const c = useColors();
  return (
    <>
      {tips.map((t) => (
        <View key={t.kind} style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", backgroundColor: c.warnBg, borderColor: c.warnBorder, borderWidth: 1, borderRadius: 10, padding: 9 }}>
          <Icon name={TIP[t.kind][0]} glyph={TIP[t.kind][1]} size={16} color={c.warnInk} />
          <T small style={{ flex: 1, color: c.warnInk }}>{t.text}</T>
        </View>
      ))}
    </>
  );
}

/** Tarjeta del tiempo de hoy: cada dos horas de 8 a 20 h, consejos y localidad. Solo con entreno de fuera. */
export function WeatherCard({ wx }: { wx: DayWeather }) {
  const c = useColors();
  if (!wx.outdoor) return null;
  const hours = wx.day.hours.filter((h) => h.hour >= 8 && h.hour <= 20 && h.hour % 2 === 0);
  return (
    <View style={{ backgroundColor: c.panel, borderRadius: 12, padding: 12, gap: 10 }}>
      {hours.length ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          {hours.map((h) => (
            <View key={h.hour} style={{ alignItems: "center", gap: 3, minWidth: 40 }}>
              <T muted small>{h.hour} h</T>
              <WeatherSymbol code={h.code} />
              <T bold style={{ fontVariant: ["tabular-nums"] }}>{Math.round(h.tempC)}°</T>
              <T small style={{ color: c.accent, fontWeight: "600", minHeight: 16 }}>{h.precipProb >= 30 ? `${h.precipProb} %` : " "}</T>
            </View>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <WeatherSymbol code={wx.day.code} />
          <T>{weatherLine(wx.day)}</T>
        </View>
      )}
      <WeatherTips tips={wx.tips} />
      <T muted small>{wx.day.place} · Open-Meteo</T>
    </View>
  );
}

/** Previsión de una carrera (resumen diario). */
export function RaceWeather({ w }: { w: EventWeather }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <WeatherSymbol code={w.day.code} size={18} />
        <T small style={{ flex: 1 }}>Previsión en {w.day.place}: {weatherLine({ ...w.day, hours: [] })}</T>
      </View>
      <WeatherTips tips={w.tips} />
    </View>
  );
}
