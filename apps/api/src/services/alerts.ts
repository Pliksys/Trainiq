import { and, desc, eq, isNotNull } from "drizzle-orm";
import {
  addDays,
  AlertSettings,
  type AlertSettingsPatch,
  computeAlerts,
  DEFAULT_ALERT_SETTINGS,
  diffDays,
  isKeyWorkout,
  startOfWeek,
  today as todayIn,
  type Alert,
  type Sport,
} from "@trainiq/core";
import { activities, dailyMetrics, garminConnections, users } from "../db/schema.js";
import type { Ctx } from "./context.js";
import { fitness } from "./dashboard.js";
import { listEvents } from "./events.js";
import { listGear } from "./gear.js";
import { getUser } from "./profile.js";
import { dayWeather } from "./weather.js";
import { listWorkouts } from "./workouts.js";

/** Avisos inteligentes (reglas de core) con los datos del atleta. */

export async function getAlertSettings(ctx: Ctx): Promise<AlertSettings> {
  const u = await getUser(ctx);
  return { ...DEFAULT_ALERT_SETTINGS, ...(u.alertSettings ?? {}) };
}

export async function setAlertSettings(ctx: Ctx, patch: AlertSettingsPatch): Promise<AlertSettings> {
  const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const next = AlertSettings.parse({ ...(await getAlertSettings(ctx)), ...defined });
  await ctx.db.update(users).set({ alertSettings: next, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
  return next;
}

/** Horas desde lo último que subió el reloj a Garmin (actividad o noche), si Garmin está conectado. */
async function garminHoursSinceSync(ctx: Ctx, now: Date): Promise<number | null> {
  const [conn] = await ctx.db.select({ status: garminConnections.status }).from(garminConnections).where(eq(garminConnections.userId, ctx.userId));
  if (!conn) return null;
  const [act] = await ctx.db
    .select({ start: activities.startTime, dur: activities.durationS })
    .from(activities)
    .where(and(eq(activities.userId, ctx.userId), eq(activities.source, "garmin")))
    .orderBy(desc(activities.startTime))
    .limit(1);
  const [night] = await ctx.db
    .select({ date: dailyMetrics.date })
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, ctx.userId), isNotNull(dailyMetrics.sleepSeconds)))
    .orderBy(desc(dailyMetrics.date))
    .limit(1);
  const times = [act ? act.start.getTime() + act.dur * 1000 : 0, night ? new Date(`${night.date}T08:00:00Z`).getTime() : 0];
  const last = Math.max(...times);
  if (!last) return null;
  return (now.getTime() - last) / 3600_000;
}

export async function alerts(ctx: Ctx, now = new Date()): Promise<{ alerts: Alert[]; settings: AlertSettings }> {
  const u = await getUser(ctx);
  const settings = await getAlertSettings(ctx);
  const off = new Set(settings.off);
  const today = todayIn(u.timeZone);
  const pmc = (await fitness(ctx, addDays(today, -10), today)).filter((d) => !d.projected);

  const nextA = off.has("taper") ? null : (await listEvents(ctx, addDays(today, 1), addDays(today, 14))).find((e) => e.priority === "A");

  let missedKey: { title: string; date: string }[] = [];
  if (!off.has("missed")) {
    const ws = await listWorkouts(ctx, startOfWeek(today), addDays(today, -1));
    missedKey = ws.filter((w) => !w.activityId && isKeyWorkout({ ...w, sport: w.sport as Sport })).map((w) => ({ title: w.title, date: w.date }));
  }

  let weatherTomorrow: { title: string; tips: string[] } | null = null;
  if (!off.has("weather")) {
    const wd = await dayWeather(ctx, addDays(today, 1)).catch(() => null);
    if (wd?.outdoor && wd.tips.length) weatherTomorrow = { title: wd.outdoorTitle ?? "entreno", tips: wd.tips.map((t) => t.text) };
  }

  const gear = off.has("gear")
    ? []
    : (await listGear(ctx)).filter((g) => !g.retiredAt && g.alert && g.notifyKm != null).map((g) => ({ id: g.id, label: g.label, km: g.totalKm, notifyKm: g.notifyKm! }));

  return {
    alerts: computeAlerts(
      {
        today,
        pmc,
        nextA: nextA ? { name: nextA.name, date: nextA.date, daysToGo: diffDays(nextA.date, today) } : null,
        missedKey,
        weatherTomorrow,
        gear,
        garminHoursSinceSync: off.has("sync") ? null : await garminHoursSinceSync(ctx, now),
      },
      settings,
    ),
    settings,
  };
}
