import { createHash } from "node:crypto";
import { inArray } from "drizzle-orm";
import {
  ZONE_KINDS,
  actualTimeInZones,
  addDays,
  distributionLabel,
  intensityBuckets,
  pickZones,
  isEndurance,
  plannedTimeInZones,
  startOfWeek,
  type AthleteThresholds,
  type ZoneKind,
  type ZoneSeconds,
  type ZoneTimeEntry,
  type ZoneTimeReport,
} from "@trainiq/core";
import { activityStreams, activityZoneTimes, type Streams } from "../db/schema.js";
import { badRequest } from "../errors.js";
import { listActivities, type Activity } from "./activities.js";
import type { Ctx } from "./context.js";
import { getUser, thresholdsOf } from "./profile.js";
import { listWorkouts } from "./workouts.js";

/**
 * Tiempo en zonas por semana: lo hecho (de las series de cada actividad) y lo planificado (de
 * los pasos de cada entreno), por deporte y tipo de zona. Lo de cada actividad se guarda en
 * `activity_zone_times` con una clave de los umbrales y zonas: si cambian, se recalcula.
 */

const STREAM_OF: Record<ZoneKind, "hr" | "power" | "speed"> = { hr: "hr", power: "power", pace: "speed" };
/** Semanas como mucho en una consulta (el gráfico de Forma pide 12). */
const MAX_WEEKS = 26;

const strip = (zones: { name: string; seconds: number }[]): ZoneSeconds[] => zones.map((z) => ({ name: z.name, seconds: Math.round(z.seconds) }));

export function zoneKey(t: AthleteThresholds, sport: string): string {
  return createHash("sha1").update(JSON.stringify([sport, t])).digest("base64url").slice(0, 16);
}

/** Tiempo en zonas de una actividad a partir de sus series (vacío si no hay series o umbrales). */
export function activityZones(a: Pick<Activity, "sport">, s: Streams | null, t: AthleteThresholds): Partial<Record<ZoneKind, ZoneSeconds[]>> {
  const out: Partial<Record<ZoneKind, ZoneSeconds[]>> = {};
  if (!s) return out;
  for (const kind of ZONE_KINDS) {
    const d = actualTimeInZones(kind, s.t, s[STREAM_OF[kind]] as (number | null)[] | undefined, a.sport, t);
    if (d) out[kind] = strip(d.zones);
  }
  return out;
}

/** Lo de cada actividad: de la caché si sigue valiendo; si no, de las series (y se guarda). */
async function zonesByActivity(ctx: Ctx, acts: readonly Activity[], t: AthleteThresholds): Promise<Map<string, Partial<Record<ZoneKind, ZoneSeconds[]>>>> {
  const out = new Map<string, Partial<Record<ZoneKind, ZoneSeconds[]>>>();
  if (!acts.length) return out;
  const ids = acts.map((a) => a.id);
  const cached = await ctx.db.select().from(activityZoneTimes).where(inArray(activityZoneTimes.activityId, ids));
  const byId = new Map(cached.map((c) => [c.activityId, c]));
  const stale = acts.filter((a) => byId.get(a.id)?.key !== zoneKey(t, a.sport));
  for (const a of acts) if (!stale.includes(a)) out.set(a.id, byId.get(a.id)!.data);
  // De pocas en pocas: las series de una actividad larga pesan.
  for (let i = 0; i < stale.length; i += 10) {
    const chunk = stale.slice(i, i + 10);
    const rows = await ctx.db.select().from(activityStreams).where(inArray(activityStreams.activityId, chunk.map((a) => a.id)));
    const streams = new Map(rows.map((r) => [r.activityId, r.data]));
    for (const a of chunk) {
      const data = activityZones(a, streams.get(a.id) ?? null, t);
      out.set(a.id, data);
      const key = zoneKey(t, a.sport);
      await ctx.db
        .insert(activityZoneTimes)
        .values({ activityId: a.id, key, data })
        .onConflictDoUpdate({ target: activityZoneTimes.activityId, set: { key, data } });
    }
  }
  return out;
}

/** Suma una distribución a la entrada de su deporte, tipo y origen. */
function add(entries: ZoneTimeEntry[], e: ZoneTimeEntry) {
  const cur = entries.find((x) => x.sport === e.sport && x.kind === e.kind && x.source === e.source);
  if (!cur) {
    entries.push({ ...e, zones: e.zones.map((z) => ({ ...z })) });
    return;
  }
  e.zones.forEach((z, i) => {
    if (cur.zones[i]) cur.zones[i]!.seconds += z.seconds;
    else cur.zones.push({ ...z });
  });
}

/** Tiempo en zonas de las semanas entre `from` y `to` (se amplían a semanas enteras). */
export async function zoneTimeReport(ctx: Ctx, from: string, to: string): Promise<ZoneTimeReport> {
  const start = startOfWeek(from);
  const end = addDays(startOfWeek(to), 6);
  if (end < start || addDays(start, MAX_WEEKS * 7) <= end) throw badRequest(`Rango inválido (máximo ${MAX_WEEKS} semanas)`);
  const t = thresholdsOf(await getUser(ctx));
  const acts = await listActivities(ctx, { from: start, to: end, limit: 2000 });
  const zones = await zonesByActivity(ctx, acts, t);
  const ws = await listWorkouts(ctx, start, end);

  const weeks: ZoneTimeReport["weeks"] = [];
  for (let w = start; w <= end; w = addDays(w, 7)) weeks.push({ week: w, entries: [] });
  const weekOf = (date: string) => weeks.find((x) => x.week === startOfWeek(date))!;

  for (const a of acts) {
    for (const [kind, z] of Object.entries(zones.get(a.id) ?? {}) as [ZoneKind, ZoneSeconds[]][]) {
      add(weekOf(a.date).entries, { sport: a.sport, kind, source: "actual", zones: z });
    }
  }
  for (const w of ws) {
    if (!w.structure?.items.length || !isEndurance(w.sport)) continue;
    const d = plannedTimeInZones(w.structure, w.sport, t);
    if (d) add(weekOf(w.date).entries, { sport: w.sport, kind: d.kind, source: "planned", zones: strip(d.zones) });
  }
  return { from: start, to: end, weeks };
}

/**
 * Resumen para la IA (MCP) de una semana: por tipo de zona, minutos por zona hecho y
 * planificado (todos los deportes), los tres bloques en % y el tipo de distribución.
 */
export async function weekZoneSummary(ctx: Ctx, weekStart: string) {
  const r = await zoneTimeReport(ctx, weekStart, weekStart);
  const entries = r.weeks[0]?.entries ?? [];
  const out: Partial<Record<ZoneKind, unknown>> = {};
  for (const kind of ZONE_KINDS) {
    const side = (source: "actual" | "planned") => {
      const zones = pickZones(entries, kind, source);
      const total = zones.reduce((s, z) => s + z.seconds, 0);
      if (!total) return null;
      const b = intensityBuckets(zones);
      const pct = (x: number) => Math.round((x / total) * 100);
      return {
        minutesByZone: zones.map((z) => ({ zone: z.name, minutes: Math.round(z.seconds / 60) })),
        percent: { low: pct(b.low), mid: pct(b.mid), high: pct(b.high) },
        distribution: distributionLabel(b),
      };
    };
    const actual = side("actual");
    const planned = side("planned");
    if (actual || planned) out[kind] = { actual, planned };
  }
  return out;
}
