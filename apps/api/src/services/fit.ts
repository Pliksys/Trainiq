import { Decoder, Stream } from "@garmin/fitsdk";
import type { Sport } from "@trainiq/core";
import type { Lap, Streams } from "../db/schema.js";
import { badRequest } from "../errors.js";

/** Actividad leída de un fichero .fit (Garmin, Wahoo, Coros, Zwift...). */
/** Sube cuando el lector saca datos nuevos del .fit: las de Garmin anteriores se vuelven a leer. 2: temperatura y bajada. */
/** Sube al cambiar lo que se lee: las actividades de Garmin con una versión anterior se releen. */
export const FIT_VERSION = 3;

export interface ParsedActivity {
  sport: Sport;
  /** Bici virtual o en sala (rodillo, MapRide, Zwift…). */
  virtual: boolean;
  startTime: Date;
  durationS: number;
  movingTimeS: number | null;
  distanceM: number | null;
  elevationGainM: number | null;
  elevationLossM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  avgSpeed: number | null;
  avgCadence: number | null;
  calories: number | null;
  laps: Lap[];
  streams: Streams;
  /** Identificador estable del fichero (serial + hora de creación) para no duplicar. */
  fileId: string | null;
  /**
   * Series de fuerza registradas en el reloj (solo las activas, en orden), si se hizo siguiendo
   * un entreno del reloj: sin entreno no se sabe a qué paso planificado corresponde cada una.
   */
  strengthSets: WatchSet[];
}

/** Una serie de fuerza del reloj (mensaje `set` del .fit). */
export interface WatchSet {
  reps: number | null;
  weightKg: number | null;
  durationS: number | null;
}

type Mesg = Record<string, unknown>;

const round = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Convierte deporte/subdeporte FIT a los deportes de Trainiq. */
export function mapFitSport(sport: unknown, subSport: unknown): Sport {
  const s = String(sport ?? "");
  const sub = String(subSport ?? "");
  switch (s) {
    case "running":
      return "run";
    case "cycling":
      return sub === "mountain" || sub === "downhill" ? "mtb" : "bike";
    case "swimming":
      return "swim";
    case "walking":
      return "walk";
    case "hiking":
      return "hike";
    case "rowing":
      return "row";
    case "crossCountrySkiing":
    case "alpineSkiing":
    case "backcountrySkiing":
      return "ski";
    case "training":
      return sub === "strengthTraining" ? "strength" : sub === "yoga" || sub === "flexibilityTraining" ? "mobility" : "other";
    case "fitnessEquipment":
      if (sub === "indoorRowing") return "row";
      if (sub === "indoorCycling") return "bike";
      if (sub === "treadmill") return "run";
      return "other";
    case "multisport":
    case "transition":
      return "brick";
    default:
      return "other";
  }
}

/** Subdeportes de bici sin salir a la calle: virtual (MapRide, Zwift…), en sala y spinning. */
const VIRTUAL_SUBSPORTS = new Set(["virtualActivity", "indoorCycling", "spin"]);

export function isVirtualFit(sport: unknown, subSport: unknown): boolean {
  return mapFitSport(sport, subSport) === "bike" && VIRTUAL_SUBSPORTS.has(String(subSport ?? ""));
}

/**
 * Clave del campo de desarrollador con la potencia por segundo: el que declara ser el campo
 * estándar «power» de los registros (nativeFieldNum 7) o, si no, el que se llama «Power» en
 * vatios (el de Connect IQ de Stryd).
 */
export function developerPowerKey(descs: Mesg[] | undefined): number | null {
  const record = (d: Mesg) => d.nativeMesgNum == null || d.nativeMesgNum === 20 || d.nativeMesgNum === "record";
  const list = (descs ?? []).filter((d) => d.key != null && record(d));
  const native = list.find((d) => d.nativeFieldNum === 7 && (d.nativeMesgNum === 20 || d.nativeMesgNum === "record"));
  const named = list.find((d) => typeof d.fieldName === "string" && /^power$/i.test(d.fieldName.trim()) && (d.units == null || /^w(atts?)?$/i.test(String(d.units).trim())));
  const f = native ?? named;
  return f ? Number(f.key) : null;
}

/** ¿Varias sesiones de deportes distintos (sin contar las transiciones)? */
function multisport(sessions: { sport?: unknown; subSport?: unknown }[] | undefined): boolean {
  const sports = new Set((sessions ?? []).map((x) => mapFitSport(x.sport, x.subSport)).filter((sp) => sp !== "brick"));
  return sports.size > 1;
}

const SEMICIRCLE = 180 / 2 ** 31;

export function parseFit(bytes: Uint8Array): ParsedActivity {
  const stream = Stream.fromByteArray(Array.from(bytes));
  if (!Decoder.isFIT(stream)) throw badRequest("El fichero no es un .fit válido");
  const decoder = new Decoder(stream);
  const { messages, errors } = decoder.read();
  const m = messages as Record<string, Mesg[] | undefined>;
  const session = m.sessionMesgs?.[0];
  const records = m.recordMesgs ?? [];
  if (!session && records.length === 0) {
    throw badRequest(`El .fit no contiene ninguna actividad${errors.length ? `: ${String(errors[0])}` : ""}`);
  }

  const startTime =
    (session?.startTime as Date | undefined) ?? (records[0]?.timestamp as Date | undefined) ?? new Date();
  const t0 = startTime.getTime();

  // Series: índice = segundo desde el inicio (se rellenan huecos con null).
  const streams: Streams = { t: [] };
  const keys = ["hr", "power", "speed", "cadence", "altitude", "distance", "lat", "lng", "temperature"] as const;
  const cols: Record<(typeof keys)[number], (number | null)[]> = {
    hr: [], power: [], speed: [], cadence: [], altitude: [], distance: [], lat: [], lng: [], temperature: [],
  };
  // Potencia de un campo de Connect IQ (p. ej. Stryd) si el reloj no la graba en el estándar.
  const devPower = developerPowerKey(m.fieldDescriptionMesgs);
  const powerOf = (r: Mesg) => num(r.power) ?? (devPower != null ? num((r.developerFields as Record<number, unknown> | undefined)?.[devPower]) : null);
  let lastT = -1;
  for (const r of records) {
    const ts = r.timestamp as Date | undefined;
    if (!ts) continue;
    const t = Math.round((ts.getTime() - t0) / 1000);
    if (t <= lastT || t < 0) continue;
    // Rellenar huecos cortos (<= 10 s, p. ej. grabación inteligente) para tener ~1 Hz.
    if (lastT >= 0 && t - lastT > 1 && t - lastT <= 10) {
      for (let g = lastT + 1; g < t; g++) {
        streams.t.push(g);
        for (const k of keys) cols[k].push(null);
      }
    }
    lastT = t;
    streams.t.push(t);
    cols.hr.push(num(r.heartRate));
    cols.power.push(powerOf(r));
    cols.speed.push(num(r.enhancedSpeed) ?? num(r.speed));
    cols.cadence.push(num(r.cadence));
    cols.altitude.push(num(r.enhancedAltitude) ?? num(r.altitude));
    cols.distance.push(num(r.distance));
    cols.temperature.push(num(r.temperature));
    const lat = num(r.positionLat);
    const lng = num(r.positionLong);
    cols.lat.push(lat != null ? lat * SEMICIRCLE : null);
    cols.lng.push(lng != null ? lng * SEMICIRCLE : null);
  }
  for (const k of keys) if (cols[k].some((v) => v != null)) streams[k] = cols[k];

  const laps: Lap[] = (m.lapMesgs ?? []).map((l) => ({
    startOffsetS: Math.max(0, Math.round((((l.startTime as Date | undefined)?.getTime() ?? t0) - t0) / 1000)),
    durationS: num(l.totalTimerTime) ?? num(l.totalElapsedTime) ?? 0,
    distanceM: num(l.totalDistance),
    avgHr: num(l.avgHeartRate),
    maxHr: num(l.maxHeartRate),
    avgPower: num(l.avgPower),
    avgSpeed: num(l.enhancedAvgSpeed) ?? num(l.avgSpeed),
    avgCadence: num(l.avgCadence),
  }));

  // Completar con las series lo que el fichero no traiga en las vueltas.
  const mean = (col: (number | null)[] | undefined, a: number, b: number) => {
    if (!col) return null;
    let sum = 0;
    let n = 0;
    for (let i = a; i < b && i < col.length; i++) {
      const v = col[i];
      if (v != null) {
        sum += v;
        n++;
      }
    }
    return n ? sum / n : null;
  };
  const indexAt = (sec: number) => {
    let lo = 0;
    let hi = streams.t.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (streams.t[mid]! < sec) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  for (const lap of laps) {
    const a = indexAt(lap.startOffsetS);
    const b = indexAt(lap.startOffsetS + lap.durationS);
    if (b <= a) continue;
    lap.avgHr ??= round(mean(streams.hr, a, b));
    lap.avgPower ??= round(mean(streams.power, a, b));
    lap.avgCadence ??= round(mean(streams.cadence, a, b));
    if (lap.distanceM == null && streams.distance) {
      const d0 = streams.distance.slice(0, a + 1).findLast((v) => v != null) ?? 0;
      const d1 = streams.distance.slice(0, b).findLast((v) => v != null);
      if (d1 != null) lap.distanceM = Math.round(d1 - d0);
    }
    if (lap.avgSpeed == null && lap.distanceM && lap.durationS) lap.avgSpeed = lap.distanceM / lap.durationS;
  }

  const fileIdMesg = m.fileIdMesgs?.[0];
  const created = fileIdMesg?.timeCreated as Date | undefined;
  const fileId =
    fileIdMesg && (fileIdMesg.serialNumber != null || created)
      ? `${fileIdMesg.serialNumber ?? "x"}-${created?.getTime() ?? t0}`
      : null;

  const hrValues = cols.hr.filter((v): v is number => v != null);
  const powerValues = cols.power.filter((v): v is number => v != null);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const lastDistance = [...cols.distance].reverse().find((v) => v != null) ?? null;

  const durationS = num(session?.totalElapsedTime) ?? (streams.t.at(-1) ?? 0);
  const movingTimeS = num(session?.totalTimerTime);
  const distanceM = num(session?.totalDistance) ?? lastDistance;
  const movingForSpeed = movingTimeS ?? durationS;

  return {
    // Multideporte (duatlón, triatlón): varias sesiones de deportes distintos. Antes se
    // tomaba el de la primera y un duatlón quedaba como carrera con el tramo de bici.
    sport: multisport(m.sessionMesgs) ? "brick" : mapFitSport(session?.sport, session?.subSport),
    virtual: !multisport(m.sessionMesgs) && isVirtualFit(session?.sport, session?.subSport),
    startTime,
    durationS,
    movingTimeS,
    distanceM,
    elevationGainM: num(session?.totalAscent),
    elevationLossM: num(session?.totalDescent),
    avgHr: num(session?.avgHeartRate) ?? avg(hrValues),
    maxHr: num(session?.maxHeartRate) ?? (hrValues.length ? Math.max(...hrValues) : null),
    avgPower: num(session?.avgPower) ?? avg(powerValues),
    maxPower: num(session?.maxPower) ?? (powerValues.length ? Math.max(...powerValues) : null),
    normalizedPower: num(session?.normalizedPower),
    avgSpeed:
      num(session?.enhancedAvgSpeed) ?? num(session?.avgSpeed) ?? (distanceM && movingForSpeed ? distanceM / movingForSpeed : null),
    avgCadence: num(session?.avgCadence),
    calories: num(session?.totalCalories),
    laps,
    streams,
    fileId,
    strengthSets: (m.workoutMesgs?.length ? (m.setMesgs ?? []) : [])
      .filter((x) => x.setType === "active")
      .map((x) => ({ reps: num(x.repetitions), weightKg: num(x.weight) || null, durationS: num(x.duration) })),
  };
}
