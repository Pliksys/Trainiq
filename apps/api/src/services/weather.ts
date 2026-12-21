import { addDays, diffDays, isIndoor, today as todayIn, weatherTips, type Sport, type WeatherDay, type WeatherPlace, type WeatherTip } from "@trainiq/core";
import { badRequest } from "../errors.js";
import type { Ctx } from "./context.js";
import { listEvents } from "./events.js";
import { getUser } from "./profile.js";
import { listWorkouts } from "./workouts.js";

/**
 * Previsión del tiempo con Open-Meteo (gratis y sin clave): por horas para el entreno de hoy
 * (y mañana, para los avisos) en la localidad del atleta, y diaria para las carreras de los
 * próximos 14 días en su lugar. Se guarda en memoria una hora por localidad.
 */

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const TTL_MS = 3600_000;
/** Días de previsión que da Open-Meteo. */
export const FORECAST_DAYS = 14;

let fetcher: typeof fetch = (...a) => fetch(...a);
const cache = new Map<string, { at: number; days: WeatherDay[] }>();
const geoCache = new Map<string, { at: number; place: WeatherPlace | null }>();

/** Para los tests: otra función fetch (y vacía la caché). */
export function setWeatherFetch(f: typeof fetch | null): void {
  fetcher = f ?? ((...a) => fetch(...a));
  cache.clear();
  geoCache.clear();
}

interface GeoResult {
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  admin1?: string;
}

/** Busca localidades por nombre (para elegir la del atleta). */
export async function searchPlaces(q: string): Promise<(WeatherPlace & { detail: string })[]> {
  const name = q.trim();
  if (name.length < 2) return [];
  const url = `${GEOCODING_URL}?${new URLSearchParams({ name, count: "6", language: "es", format: "json" })}`;
  const res = await fetcher(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw badRequest(`No se pudo buscar la localidad (Open-Meteo ${res.status})`);
  const json = (await res.json()) as { results?: GeoResult[] };
  return (json.results ?? []).map((r) => ({
    name: r.name,
    lat: Math.round(r.latitude * 1000) / 1000,
    lon: Math.round(r.longitude * 1000) / 1000,
    detail: [r.admin1, r.country].filter(Boolean).join(", "),
  }));
}

/** Primera coincidencia de un texto libre (el lugar de una carrera). */
async function geocode(text: string): Promise<WeatherPlace | null> {
  const key = text.trim().toLowerCase();
  const hit = geoCache.get(key);
  if (hit && Date.now() - hit.at < 24 * TTL_MS) return hit.place;
  // «Calella (Barcelona)» o «Calella, Barcelona»: se busca la primera parte.
  const first = text.split(/[,(]/)[0]!.trim();
  const place = (await searchPlaces(first).catch(() => []))[0] ?? null;
  geoCache.set(key, { at: Date.now(), place: place ? { name: place.name, lat: place.lat, lon: place.lon } : null });
  return place;
}

interface ForecastJson {
  hourly?: {
    time: string[];
    temperature_2m: number[];
    precipitation_probability: (number | null)[];
    precipitation: number[];
    wind_speed_10m: number[];
    wind_gusts_10m: (number | null)[];
    wind_direction_10m: number[];
    weather_code: number[];
  };
  daily?: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: (number | null)[];
    wind_speed_10m_max: number[];
  };
}

/** Previsión de los próximos 14 días en una localidad (horas de 6 a 22). */
export async function forecast(place: WeatherPlace, timeZone: string): Promise<WeatherDay[]> {
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)},${timeZone}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.days.map((d) => ({ ...d, place: place.name }));
  const params = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    hourly: "temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max",
    timezone: timeZone,
    forecast_days: String(FORECAST_DAYS),
  });
  const res = await fetcher(`${FORECAST_URL}?${params}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Open-Meteo respondió ${res.status}`);
  const j = (await res.json()) as ForecastJson;
  const days: WeatherDay[] = (j.daily?.time ?? []).map((date, i) => {
    const d = j.daily!;
    const hours = [];
    const h = j.hourly;
    if (h) {
      for (let k = 0; k < h.time.length; k++) {
        if (!h.time[k]!.startsWith(date)) continue;
        const hour = Number(h.time[k]!.slice(11, 13));
        if (hour < 6 || hour > 22) continue;
        hours.push({
          hour,
          tempC: h.temperature_2m[k]!,
          precipProb: h.precipitation_probability[k] ?? 0,
          precipMm: h.precipitation[k] ?? 0,
          windKmh: h.wind_speed_10m[k]!,
          gustKmh: h.wind_gusts_10m[k] ?? null,
          windDir: h.wind_direction_10m[k]!,
          code: h.weather_code[k]!,
        });
      }
    }
    return {
      date,
      place: place.name,
      minC: d.temperature_2m_min[i]!,
      maxC: d.temperature_2m_max[i]!,
      precipProbMax: d.precipitation_probability_max[i] ?? 0,
      windMaxKmh: d.wind_speed_10m_max[i]!,
      code: d.weather_code[i]!,
      hours,
    };
  });
  cache.set(key, { at: Date.now(), days });
  return days;
}

export interface DayWeather {
  day: WeatherDay;
  tips: WeatherTip[];
  /** Hay algún entreno de fuera ese día (si no, los consejos no aplican). */
  outdoor: boolean;
  /** Título del primer entreno de fuera. */
  outdoorTitle: string | null;
}

/**
 * Tiempo de un día en la localidad del atleta, con consejos si tiene entrenos de fuera.
 * Null si no ha puesto localidad, el día queda fuera de la previsión o Open-Meteo falla.
 */
export async function dayWeather(ctx: Ctx, date?: string): Promise<DayWeather | null> {
  const u = await getUser(ctx);
  if (!u.weatherPlace) return null;
  const today = todayIn(u.timeZone);
  const d = date ?? today;
  if (d < today || diffDays(d, today) >= FORECAST_DAYS) return null;
  let days: WeatherDay[];
  try {
    days = await forecast(u.weatherPlace, u.timeZone);
  } catch {
    return null;
  }
  const day = days.find((x) => x.date === d);
  if (!day) return null;
  const outdoorWorkouts = (await listWorkouts(ctx, d, d)).filter((w) => !w.activityId && !isIndoor(w.sport as Sport, w.title));
  return { day, tips: outdoorWorkouts.length ? weatherTips(day) : [], outdoor: outdoorWorkouts.length > 0, outdoorTitle: outdoorWorkouts[0]?.title ?? null };
}

/** Previsión diaria para las carreras de los próximos 14 días, en su lugar (o en la localidad del atleta). */
export async function eventsWeather(ctx: Ctx): Promise<{ eventId: string; date: string; name: string; day: Omit<WeatherDay, "hours">; tips: WeatherTip[] }[]> {
  const u = await getUser(ctx);
  const today = todayIn(u.timeZone);
  const evs = (await listEvents(ctx, today, addDays(today, FORECAST_DAYS - 1))).filter((e) => e.type === "race" || e.type === "test");
  const out = [];
  for (const e of evs) {
    const place = (e.location ? await geocode(e.location) : null) ?? u.weatherPlace;
    if (!place) continue;
    try {
      const day = (await forecast(place, u.timeZone)).find((x) => x.date === e.date);
      if (!day) continue;
      const { hours: _h, ...rest } = day;
      out.push({ eventId: e.id, date: e.date, name: e.name, day: rest, tips: weatherTips(day) });
    } catch {
      // Sin previsión: no sale.
    }
  }
  return out;
}
