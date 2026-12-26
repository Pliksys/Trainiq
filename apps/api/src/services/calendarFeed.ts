import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { SPORT_LABELS, activityLabel, addDays, eventKindLabel, formatDistance, today as todayIn, type Sport } from "@trainiq/core";
import { users } from "../db/schema.js";
import type { Ctx } from "./context.js";
import { calendar } from "./dashboard.js";
import { totals, workoutLines } from "./email.js";
import { getUser, thresholdsOf } from "./profile.js";

/**
 * Calendario suscribible (.ics): una URL privada que el Calendario de Apple o Google consulta
 * cada cierto tiempo para enseñar los entrenos, competiciones y notas. No guarda el enlace:
 * sale de un HMAC (secreto del servidor) del usuario y un valor aleatorio, así que se puede
 * enseñar siempre y, al cambiar ese valor, el enlace anterior deja de valer.
 */

/** Días hacia atrás y hacia delante que van en el calendario. */
const PAST_DAYS = 42;
const FUTURE_DAYS = 180;

export interface CalendarFeedStatus {
  url: string | null;
}

export class CalendarFeed {
  constructor(private readonly secret: string) {}

  token(userId: string, nonce: string): string {
    return createHmac("sha256", this.secret).update(`calendar:${userId}:${nonce}`).digest("base64url").slice(0, 32);
  }

  private url(base: string, userId: string, nonce: string | null): string | null {
    return nonce ? `${base}/api/calendar/${userId}/${this.token(userId, nonce)}.ics` : null;
  }

  async status(ctx: Ctx, base: string): Promise<CalendarFeedStatus> {
    const u = await getUser(ctx);
    return { url: this.url(base, u.id, u.calendarFeedNonce) };
  }

  /** Crea el enlace o, si ya había uno, lo cambia (el anterior deja de funcionar). */
  async rotate(ctx: Ctx, base: string): Promise<CalendarFeedStatus> {
    const nonce = randomBytes(16).toString("base64url");
    await ctx.db.update(users).set({ calendarFeedNonce: nonce }).where(eq(users.id, ctx.userId));
    return { url: this.url(base, ctx.userId, nonce) };
  }

  async disable(ctx: Ctx): Promise<CalendarFeedStatus> {
    await ctx.db.update(users).set({ calendarFeedNonce: null }).where(eq(users.id, ctx.userId));
    return { url: null };
  }

  /** Usuario del enlace si el token es bueno (comparación en tiempo constante). */
  async verify(db: Ctx["db"], userId: string, token: string): Promise<string | null> {
    const [u] = await db.select({ id: users.id, nonce: users.calendarFeedNonce }).from(users).where(eq(users.id, userId));
    if (!u?.nonce) return null;
    const want = Buffer.from(this.token(u.id, u.nonce));
    const got = Buffer.from(token);
    return want.length === got.length && timingSafeEqual(want, got) ? u.id : null;
  }
}

const SPORT_EMOJI: Partial<Record<Sport, string>> = {
  run: "🏃",
  bike: "🚴",
  mtb: "🚵",
  swim: "🏊",
  strength: "🏋️",
  mobility: "🧘",
  walk: "🚶",
  hike: "🥾",
  row: "🚣",
  ski: "⛷️",
  brick: "🔁",
};

/** Escapa un texto para iCalendar (RFC 5545 §3.3.11). */
export function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Parte las líneas de más de 75 octetos (RFC 5545 §3.1) sin romper caracteres UTF-8. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    const limit = out.length ? 74 : 75; // las de continuación empiezan con un espacio
    if (bytes + b > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Duración corta para el título: 45' o 1h30. */
const hm = (s: number) => {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m}'`;
};

const ymd = (date: string) => date.replaceAll("-", "");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export interface IcsEvent {
  uid: string;
  date: string;
  summary: string;
  description?: string;
  url?: string;
  updatedAt: Date;
}

/** Documento iCalendar con eventos de día entero. */
export function buildIcs(events: readonly IcsEvent[], name = "Trainiq"): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pliksys//Trainiq//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(name)}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${stamp(e.updatedAt)}`,
      `LAST-MODIFIED:${stamp(e.updatedAt)}`,
      `DTSTART;VALUE=DATE:${ymd(e.date)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(e.date, 1))}`,
      `SUMMARY:${icsText(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${icsText(e.description)}`] : []),
      ...(e.url ? [`URL:${e.url}`] : []),
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** Entrenos, competiciones, notas y actividades sueltas de las últimas semanas y los próximos meses. */
export async function feedEvents(ctx: Ctx, base: string): Promise<IcsEvent[]> {
  const user = await getUser(ctx);
  const athlete = thresholdsOf(user);
  const today = todayIn(user.timeZone);
  const cal = await calendar(ctx, addDays(today, -PAST_DAYS), addDays(today, FUTURE_DAYS));
  const out: IcsEvent[] = [];
  for (const d of cal.days) {
    for (const e of d.events) {
      const kind = eventKindLabel(e.sport, e.subtype);
      out.push({
        uid: `event-${e.id}@trainiq`,
        date: d.date,
        summary: `🏁 ${e.name}${e.priority ? ` (${e.priority})` : ""}`,
        description: [kind, e.notes].filter(Boolean).join("\n") || undefined,
        updatedAt: e.updatedAt,
      });
    }
    for (const w of d.workouts) {
      const done = w.status === "completed";
      const dur = done && w.activity ? hm(w.activity.durationS) : w.plannedDurationS ? hm(w.plannedDurationS) : null;
      const plan = totals(w);
      const steps = workoutLines(w, athlete);
      out.push({
        uid: `workout-${w.id}@trainiq`,
        date: d.date,
        summary: `${done ? "✓ " : ""}${SPORT_EMOJI[w.sport] ?? "•"} ${w.title}${dur ? ` · ${dur}` : ""}`,
        description: [
          `${SPORT_LABELS[w.sport]}${plan ? ` · ${plan}` : ""}`,
          ...(steps.length ? ["", ...steps.map((l, i) => `${i + 1}. ${l}`)] : []),
          ...(w.description ? ["", w.description] : []),
          ...(w.coachNotes ? ["", `Notas: ${w.coachNotes}`] : []),
        ].join("\n"),
        url: `${base}/entrenos/${w.id}`,
        updatedAt: w.updatedAt,
      });
    }
    for (const a of d.activities) {
      out.push({
        uid: `activity-${a.id}@trainiq`,
        date: d.date,
        summary: `✓ ${SPORT_EMOJI[a.sport] ?? "•"} ${a.title ?? activityLabel(a)} · ${hm(a.durationS)}`,
        description: [activityLabel(a), a.distanceM ? formatDistance(a.distanceM) : null, a.tss != null ? `${Math.round(a.tss)} TSS` : null].filter(Boolean).join(" · "),
        url: `${base}/actividades/${a.id}`,
        updatedAt: a.startTime,
      });
    }
    for (const n of d.notes) {
      out.push({
        uid: `note-${n.id}@trainiq`,
        date: d.date,
        summary: `📝 ${n.title}`,
        description: n.body ?? undefined,
        updatedAt: n.updatedAt,
      });
    }
  }
  return out;
}
