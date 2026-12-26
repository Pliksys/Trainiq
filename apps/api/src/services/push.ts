import { registerJob, reportJob } from "./jobs.js";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { DEFAULT_ALERT_SETTINGS, SPORT_LABELS, activityLabel, alertsPushMessage, eventKindLabel, today as todayIn, weatherLine, type Sport } from "@trainiq/core";
import type { Db } from "../db/client.js";
import { pushDevices, pushSettings, users } from "../db/schema.js";
import { badRequest } from "../errors.js";
import type { Ctx } from "./context.js";
import { alerts } from "./alerts.js";
import { calendar } from "./dashboard.js";
import { dayWeather } from "./weather.js";

/**
 * Avisos push al móvil con el servicio de Expo (que entrega a APNs). El aviso diario dice lo
 * que toca ese día según el calendario en ese momento (entrenos, competición, notas o
 * descanso), a la hora que elija el atleta en su zona horaria.
 */

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export const DEFAULT_DAILY_TIME = "07:00";
/** Si el servidor estuvo parado, no se manda el aviso con más de este retraso. */
const MAX_DELAY_MIN = 180;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface PushOptions {
  fetch?: typeof fetch;
  log?: (msg: string) => void;
}

const hm = (s: number | null | undefined) => {
  if (!s) return null;
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m}'`;
};

const km = (m: number | null | undefined) => (m && m >= 100 ? `${(m / 1000).toFixed(1).replace(".", ",")} km` : null);

/**
 * Avisos de actividades recién importadas (Garmin en segundo plano). Solo las de las últimas
 * 36 h: una importación del histórico no debe llenar el móvil. Con más de tres, un resumen.
 */
/** Actividades de las últimas 36 h (las que se avisan). */
export function recentImports<T extends { startTime: Date }>(list: readonly T[], now = new Date()): T[] {
  return list.filter((a) => now.getTime() - a.startTime.getTime() < 36 * 3600_000);
}

export function importedMessages(
  list: readonly { id: string; title: string | null; sport: Sport; virtual?: boolean; startTime: Date; durationS: number; movingTimeS?: number | null; distanceM: number | null; tss: number | null }[],
  now = new Date(),
  /** Resumen de Atleta IA por actividad (va en una segunda línea). */
  summaries: ReadonlyMap<string, string> = new Map(),
): PushMessage[] {
  const recent = recentImports(list, now);
  if (recent.length > 3) {
    return [{ title: `${recent.length} actividades cargadas`, body: recent.map((a) => a.title ?? activityLabel(a)).join(" · "), data: { url: "/actividades" } }];
  }
  return recent.map((a) => ({
    title: `Actividad cargada · ${activityLabel(a)}`,
    body: [
      [a.title, hm(a.movingTimeS ?? a.durationS), km(a.distanceM), a.tss != null ? `${Math.round(a.tss)} TSS` : null].filter(Boolean).join(" · "),
      summaries.get(a.id) ? `✦ ${summaries.get(a.id)}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
    data: { url: `/activity/${a.id}` },
  }));
}

/** Texto del aviso de un día a partir del calendario. */
export async function dailyMessage(ctx: Ctx, date: string): Promise<PushMessage> {
  const cal = await calendar(ctx, date, date);
  const day = cal.days[0]!;
  const lines: string[] = [];
  for (const e of day.events) {
    const kind = eventKindLabel(e.sport, e.subtype);
    lines.push(`🏁 ${e.name}${kind ? ` · ${kind}` : ""}${e.priority ? ` (${e.priority})` : ""}`);
  }
  for (const w of day.workouts) {
    if (w.status === "completed") continue;
    const parts = [hm(w.plannedDurationS), w.plannedDistanceM ? `${(w.plannedDistanceM / 1000).toFixed(1).replace(".0", "")} km` : null, w.plannedTss ? `${Math.round(w.plannedTss)} TSS` : null].filter(Boolean);
    lines.push(`${SPORT_LABELS[w.sport]}: ${w.title}${parts.length ? ` · ${parts.join(" · ")}` : ""}`);
  }
  for (const n of day.notes) lines.push(`📝 ${n.title}`);
  // Tiempo si hay algo de fuera: una línea y el primer consejo.
  const wx = await dayWeather(ctx, date).catch(() => null);
  if (wx?.outdoor) lines.push(`${weatherLine(wx.day)}${wx.tips[0] ? `. ${wx.tips[0].text}` : ""}`);
  const pending = day.workouts.filter((w) => w.status !== "completed");
  const title = day.events.length
    ? `Hoy compites: ${day.events[0]!.name}`
    : pending.length === 1
      ? `Hoy: ${pending[0]!.title}`
      : pending.length > 1
        ? `Hoy: ${pending.length} entrenos`
        : "Hoy: descanso";
  return {
    title,
    body: lines.length ? lines.join("\n") : "Nada planificado. A recuperar.",
    data: { url: "/" },
  };
}

export class PushService {
  private readonly fetcher: typeof fetch;

  constructor(private readonly opts: PushOptions = {}) {
    this.fetcher = opts.fetch ?? fetch;
  }

  async status(ctx: Ctx) {
    const [s] = await ctx.db.select().from(pushSettings).where(eq(pushSettings.userId, ctx.userId));
    const devices = await ctx.db.select({ id: pushDevices.id }).from(pushDevices).where(eq(pushDevices.userId, ctx.userId));
    return { dailyTime: s?.dailyTime ?? null, devices: devices.length };
  }

  /** Registra (o renueva) el dispositivo; la primera vez activa el aviso diario a las 7:00. */
  async register(ctx: Ctx, token: string, platform: string) {
    if (!/^(Expo|Exponent)PushToken\[.+\]$/.test(token)) throw badRequest("Token de notificaciones no válido");
    await ctx.db
      .insert(pushDevices)
      .values({ userId: ctx.userId, token, platform })
      .onConflictDoUpdate({ target: pushDevices.token, set: { userId: ctx.userId, platform, lastSeenAt: new Date() } });
    await ctx.db.insert(pushSettings).values({ userId: ctx.userId, dailyTime: DEFAULT_DAILY_TIME }).onConflictDoNothing();
    return this.status(ctx);
  }

  async unregister(ctx: Ctx, token: string) {
    await ctx.db.delete(pushDevices).where(and(eq(pushDevices.userId, ctx.userId), eq(pushDevices.token, token)));
    return this.status(ctx);
  }

  /** Hora del aviso diario (HH:MM) o null para apagarlo. */
  async setDailyTime(ctx: Ctx, time: string | null) {
    if (time !== null && !TIME_RE.test(time)) throw badRequest("Hora no válida (HH:MM)");
    await ctx.db
      .insert(pushSettings)
      .values({ userId: ctx.userId, dailyTime: time })
      .onConflictDoUpdate({ target: pushSettings.userId, set: { dailyTime: time } });
    return this.status(ctx);
  }

  /** Envía ya el aviso de hoy (botón «Probar»). */
  async sendTest(ctx: Ctx) {
    const user = await ctx.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, ctx.userId));
    const msg = await dailyMessage(ctx, todayIn(user[0]!.tz));
    return { sent: await this.sendToUser(ctx.db, ctx.userId, msg), message: msg };
  }

  async sendToUser(db: Db, userId: string, msg: PushMessage): Promise<number> {
    const devices = await db.select().from(pushDevices).where(eq(pushDevices.userId, userId));
    if (!devices.length) return 0;
    const res = await this.fetcher(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(devices.map((d) => ({ to: d.token, title: msg.title, body: msg.body, data: msg.data ?? {}, sound: "default" }))),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Expo Push respondió ${res.status}`);
    const json = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
    // Tokens que ya no valen (app desinstalada o permisos retirados): fuera.
    const dead = (json.data ?? []).map((t, i) => (t.status === "error" && t.details?.error === "DeviceNotRegistered" ? devices[i]!.id : null)).filter((x): x is string => !!x);
    if (dead.length) await db.delete(pushDevices).where(inArray(pushDevices.id, dead));
    return (json.data ?? []).filter((t) => t.status === "ok").length;
  }

  /** Avisos diarios pendientes (lo llama el planificador cada minuto). */
  async dailyTick(db: Db, now = new Date()): Promise<number> {
    const rows = await db
      .select({ userId: pushSettings.userId, dailyTime: pushSettings.dailyTime, lastDailyOn: pushSettings.lastDailyOn, tz: users.timeZone })
      .from(pushSettings)
      .innerJoin(users, eq(users.id, pushSettings.userId))
      .where(isNotNull(pushSettings.dailyTime));
    let sent = 0;
    for (const r of rows) {
      const local = localParts(now, r.tz);
      if (r.lastDailyOn === local.date) continue;
      const [h, m] = r.dailyTime!.split(":").map(Number) as [number, number];
      const due = local.minutes - (h * 60 + m);
      if (due < 0 || due > MAX_DELAY_MIN) continue;
      try {
        await db.update(pushSettings).set({ lastDailyOn: local.date }).where(eq(pushSettings.userId, r.userId));
        sent += await this.sendToUser(db, r.userId, await dailyMessage({ db, userId: r.userId }, local.date));
      } catch (e) {
        reportJob("push", { ok: false, error: e instanceof Error ? e.message : String(e) });
        this.opts.log?.(`Push ${r.userId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return sent + (await this.alertsTick(db, now));
  }

  /**
   * Avisos inteligentes: una vez al día, a la hora elegida (19:00 por defecto), los avisos
   * nuevos (los ya avisados no se repiten mientras sigan igual). El material no, que ya avisa
   * al llegar a sus km.
   */
  async alertsTick(db: Db, now = new Date()): Promise<number> {
    const rows = await db
      .select({ userId: pushSettings.userId, lastAlertsOn: pushSettings.lastAlertsOn, alertsSent: pushSettings.alertsSent, tz: users.timeZone, settings: users.alertSettings })
      .from(pushSettings)
      .innerJoin(users, eq(users.id, pushSettings.userId));
    let sent = 0;
    for (const r of rows) {
      const settings = { ...DEFAULT_ALERT_SETTINGS, ...(r.settings ?? {}) };
      if (!settings.push) continue;
      const local = localParts(now, r.tz);
      if (r.lastAlertsOn === local.date) continue;
      const [h, m] = settings.pushTime.split(":").map(Number) as [number, number];
      const due = local.minutes - (h * 60 + m);
      if (due < 0 || due > MAX_DELAY_MIN) continue;
      try {
        await db.update(pushSettings).set({ lastAlertsOn: local.date }).where(eq(pushSettings.userId, r.userId));
        const list = (await alerts({ db, userId: r.userId }, now)).alerts.filter((a) => a.kind !== "gear");
        const already = new Set(r.alertsSent ?? []);
        const fresh = list.filter((a) => !already.has(a.key));
        // Se guardan las claves activas: si un aviso desaparece y vuelve, se avisa otra vez.
        await db.update(pushSettings).set({ alertsSent: list.map((a) => a.key) }).where(eq(pushSettings.userId, r.userId));
        const msg = alertsPushMessage(fresh);
        if (msg) sent += await this.sendToUser(db, r.userId, { ...msg, data: { url: fresh.length === 1 ? fresh[0]!.url : "/" } });
      } catch (e) {
        reportJob("push", { ok: false, error: e instanceof Error ? e.message : String(e) });
        this.opts.log?.(`Avisos ${r.userId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return sent;
  }
}

/** Fecha y minutos desde medianoche en una zona horaria. */
export function localParts(now: Date, tz: string): { date: string; minutes: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** Aviso diario cada minuto. Devuelve la función para pararlo. */
export function startPushScheduler(svc: PushService, db: Db, log: (msg: string) => void): () => void {
  registerJob("push", "cada minuto, a la hora de cada uno");
  let busy = false;
  const t = setInterval(() => {
    if (busy) return;
    busy = true;
    void svc
      .dailyTick(db)
      .then((n) => {
        reportJob("push", { ok: true, result: n ? `${n} avisos` : undefined, count: n });
        if (n) log(`Push: ${n} avisos diarios enviados`);
      })
      .catch((e) => {
        reportJob("push", { ok: false, error: e instanceof Error ? e.message : String(e) });
        log(`Push: ${e instanceof Error ? e.message : String(e)}`);
      })
      .finally(() => {
        busy = false;
      });
  }, 60_000);
  t.unref?.();
  return () => clearInterval(t);
}
