import { registerJob, reportJob } from "./jobs.js";
import { and, eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import {
  SPORT_LABELS,
  activityLabel,
  fuelingSummary,
  weatherLine,
  absoluteTarget,
  addDays,
  describeDuration,
  describeSet,
  describeTarget,
  formatAbsoluteTarget,
  formatDistance,
  formatDuration,
  strengthBlockRounds,
  today as todayIn,
  type AthleteThresholds,
  type EmailDailyInput,
  type Sport,
  type Step,
  type StepTarget,
} from "@trainiq/core";
import type { Db } from "../db/client.js";
import { emailDaily, users } from "../db/schema.js";
import { badRequest, HttpError } from "../errors.js";
import type { Ctx } from "./context.js";
import { calendar } from "./dashboard.js";
import { getUser, thresholdsOf } from "./profile.js";
import { localParts } from "./push.js";
import { workoutFueling } from "./fueling.js";
import { dayWeather } from "./weather.js";

/**
 * Correo diario con el entreno del día (y, si se quiere, lo hecho ayer), a la hora que
 * elija el atleta en su zona horaria. Se envía por SMTP (en Pliksys, Resend con el
 * dominio pliksys.com): TRAINIQ_SMTP_HOST, TRAINIQ_SMTP_PORT, TRAINIQ_SMTP_USER,
 * TRAINIQ_SMTP_PASSWORD y TRAINIQ_MAIL_FROM.
 */

/** Si el servidor estuvo parado, no se manda con más de este retraso. */
const MAX_DELAY_MIN = 180;

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailOptions {
  smtp?: { host: string; port: number; user?: string; password?: string };
  from: string;
  /** URL pública de Trainiq para los enlaces del correo. */
  publicUrl?: string;
  /** Para los tests: en vez de SMTP. */
  send?: (msg: MailMessage) => Promise<void>;
  /** Consejo del día de la IA (null si no hay IA o falla). */
  tip?: (ctx: Ctx, date: string) => Promise<string | null>;
  log?: (msg: string) => void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function target(t: StepTarget | undefined, sport: Sport, athlete: AthleteThresholds): string {
  if (!t) return "";
  const abs = absoluteTarget(t, sport, athlete);
  return abs ? formatAbsoluteTarget(abs) : describeTarget(t, sport);
}

function stepLine(s: Step, sport: Sport, athlete: AthleteThresholds): string {
  const parts = [s.name, describeDuration(s.duration), target(s.target, sport, athlete), s.secondaryTarget ? target(s.secondaryTarget, sport, athlete) : ""];
  return parts.filter(Boolean).join(" · ") + (s.notes ? ` (${s.notes})` : "");
}

type Day = Awaited<ReturnType<typeof calendar>>["days"][number];

/** Líneas del entreno: pasos (con repeticiones) o ejercicios de fuerza. */
export function workoutLines(w: Day["workouts"][number], athlete: AthleteThresholds): string[] {
  if (w.structure?.items.length) {
    return w.structure.items.map((it) =>
      it.type === "step" ? stepLine(it, w.sport, athlete) : `${it.count} × (${it.steps.map((s) => stepLine(s, w.sport, athlete)).join(" + ")})`,
    );
  }
  if (w.strength?.blocks.length) {
    return w.strength.blocks.flatMap((b) => {
      const rounds = b.type !== "single" ? `${strengthBlockRounds(b)} rondas: ` : "";
      return b.exercises.map((e) => `${rounds}${e.name ?? e.exerciseId} — ${e.sets.map(describeSet).join(", ")}`);
    });
  }
  return [];
}

export const totals = (w: { plannedDurationS: number | null; plannedDistanceM: number | null; plannedTss: number | null }) =>
  [w.plannedDurationS ? formatDuration(w.plannedDurationS) : null, w.plannedDistanceM ? formatDistance(w.plannedDistanceM) : null, w.plannedTss ? `${Math.round(w.plannedTss)} TSS` : null]
    .filter(Boolean)
    .join(" · ");

/** Asunto, texto y HTML del correo de un día. */
export function buildDailyEmail(
  day: Day,
  yesterday: Day | null,
  athlete: AthleteThresholds,
  opts: {
    name: string;
    dateLabel: string;
    url?: string;
    tip?: string | null;
    /** Tiempo del día (si hay entrenos de fuera): resumen, consejos y localidad. */
    weather?: { line: string; tips: string[]; place: string } | null;
    /** Avituallamiento propuesto por entreno largo (id → resumen). */
    fueling?: ReadonlyMap<string, string>;
  },
): Omit<MailMessage, "to"> {
  const pending = day.workouts.filter((w) => w.status !== "completed");
  const subject = day.events.length
    ? `Hoy compites: ${day.events[0]!.name}`
    : pending.length === 1
      ? `Hoy: ${pending[0]!.title}${pending[0]!.plannedDurationS ? ` · ${formatDuration(pending[0]!.plannedDurationS)}` : ""}`
      : pending.length > 1
        ? `Hoy: ${pending.length} entrenos`
        : "Hoy: descanso";

  const text: string[] = [`Hola, ${opts.name}. Esto es lo que toca hoy (${opts.dateLabel}):`, ""];
  const html: string[] = [
    `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;max-width:560px">`,
    `<p style="color:#64748b;margin:0 0 12px">Hola, ${esc(opts.name)}. Esto es lo que toca hoy (${esc(opts.dateLabel)}):</p>`,
  ];
  if (opts.tip) {
    text.push(`✦ Consejo de Atleta IA: ${opts.tip}`, "");
    html.push(
      `<div style="background:#f5f3ff;border:1px solid #e0e7ff;border-radius:12px;padding:12px 14px;margin:0 0 12px">`,
      `<div style="font-size:12px;font-weight:600;color:#6d28d9;text-transform:uppercase;margin-bottom:4px">✦ Consejo de Atleta IA</div>`,
      `<div style="color:#1e1b4b;line-height:1.5">${esc(opts.tip)}</div></div>`,
    );
  }
  if (opts.weather) {
    const wx = opts.weather;
    text.push(`Tiempo en ${wx.place}: ${wx.line}`, ...wx.tips.map((t) => `  · ${t}`), "");
    html.push(
      `<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:12px;padding:12px 14px;margin:0 0 12px;color:#0c4a6e">`,
      `<div style="font-weight:600">Tiempo en ${esc(wx.place)}: ${esc(wx.line)}</div>`,
      wx.tips.map((t) => `<div style="margin-top:4px;line-height:1.5">${esc(t)}</div>`).join(""),
      `</div>`,
    );
  }
  for (const e of day.events) {
    text.push(`🏁 ${e.name}`, "");
    html.push(`<h2 style="margin:0 0 8px">🏁 ${esc(e.name)}</h2>`);
  }
  for (const w of day.workouts) {
    const head = `${SPORT_LABELS[w.sport]}: ${w.title}${w.status === "completed" ? " (hecho)" : ""}`;
    const t = totals(w);
    const lines = workoutLines(w, athlete);
    const fuel = w.status !== "completed" ? opts.fueling?.get(w.id) : undefined;
    text.push(head, ...(t ? [t] : []), ...lines.map((l, i) => `  ${i + 1}. ${l}`), ...(w.description ? ["", w.description] : []), ...(w.coachNotes ? ["", `Notas: ${w.coachNotes}`] : []), ...(fuel ? ["", `Avituallamiento: ${fuel}`] : []), "");
    html.push(
      `<div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin:0 0 12px">`,
      `<div style="font-size:12px;color:#64748b;text-transform:uppercase">${esc(SPORT_LABELS[w.sport])}${w.status === "completed" ? " · hecho" : ""}</div>`,
      `<h2 style="margin:4px 0;font-size:18px">${esc(w.title)}</h2>`,
      t ? `<div style="font-weight:600;margin-bottom:6px">${esc(t)}</div>` : "",
      lines.length ? `<ol style="margin:6px 0 0;padding-left:20px;line-height:1.6">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ol>` : "",
      w.description ? `<p style="white-space:pre-wrap;color:#334155">${esc(w.description)}</p>` : "",
      w.coachNotes ? `<p style="white-space:pre-wrap;color:#334155"><b>Notas:</b> ${esc(w.coachNotes)}</p>` : "",
      fuel ? `<p style="color:#334155"><b>Avituallamiento:</b> ${esc(fuel)}</p>` : "",
      `</div>`,
    );
  }
  for (const n of day.notes) {
    text.push(`📝 ${n.title}${n.body ? `: ${n.body}` : ""}`, "");
    html.push(`<p>📝 <b>${esc(n.title)}</b>${n.body ? ` — ${esc(n.body)}` : ""}</p>`);
  }
  if (!day.workouts.length && !day.events.length) {
    text.push("Nada planificado. A recuperar.", "");
    html.push(`<p>Nada planificado. A recuperar.</p>`);
  }
  if (yesterday) {
    const done = [
      ...yesterday.workouts.filter((w) => w.activity).map((w) => `${w.title}: ${formatDuration(w.activity!.durationS)}${w.activity!.tss != null ? ` · ${Math.round(w.activity!.tss)} TSS` : ""}${w.compliance?.pct != null ? ` (${w.compliance.pct} %)` : ""}`),
      ...yesterday.workouts.filter((w) => w.status === "missed").map((w) => `${w.title}: no se hizo`),
      ...yesterday.activities.map((a) => `${a.title ?? activityLabel(a)}: ${formatDuration(a.durationS)}${a.tss != null ? ` · ${Math.round(a.tss)} TSS` : ""}`),
    ];
    if (done.length) {
      text.push("Ayer:", ...done.map((d) => `  · ${d}`), "");
      html.push(`<p style="color:#64748b;margin:14px 0 4px">Ayer</p><ul style="margin:0;padding-left:20px;color:#334155">${done.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>`);
    }
  }
  if (opts.url) {
    text.push(`Abrir en Trainiq: ${opts.url}`);
    html.push(`<p style="margin-top:16px"><a href="${esc(opts.url)}" style="background:#2563eb;color:#fff;padding:9px 14px;border-radius:8px;text-decoration:none">Abrir en Trainiq</a></p>`);
  }
  html.push(`<p style="color:#94a3b8;font-size:12px;margin-top:18px">Lo recibes porque activaste el correo diario en Trainiq (Configuración → Avisos).</p></div>`);
  return { subject, text: text.join("\n"), html: html.join("") };
}

const dateEs = (d: Date) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "Europe/Madrid" }).format(d);

function linkEmail(title: string, paragraphs: string[], quote: string | null, button: string, url: string, foot: string) {
  const html = [
    `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;color:#0f1b2d;line-height:1.55">`,
    ...paragraphs.map((p) => `<p>${p}</p>`),
    quote ? `<p style="background:#f1f5f9;border-radius:8px;padding:10px 12px;color:#334155">«${esc(quote)}»</p>` : "",
    `<p style="margin:20px 0"><a href="${esc(url)}" style="background:#04c8f8;background:linear-gradient(90deg,#04c8f8,#18e88f);color:#0b1424;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">${esc(button)}</a></p>`,
    `<p style="color:#64748b;font-size:12px">${esc(foot)}</p></div>`,
  ].join("");
  const strip = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const text = [...paragraphs.map(strip), ...(quote ? [`«${quote}»`] : []), `${button}: ${url}`, foot].join("\n\n");
  return { subject: title, text, html };
}

/** Correo de invitación a Trainiq. */
export function buildInvitationEmail(o: { to: string; inviter: string; name: string | null; message: string | null; url: string; expiresAt: Date }): MailMessage {
  return {
    to: o.to,
    ...linkEmail(
      `${o.inviter} te invita a Trainiq`,
      [
        o.name ? `Hola, ${esc(o.name)}:` : "Hola:",
        `${esc(o.inviter)} te ha invitado a <b>Trainiq</b>, la plataforma para planificar y analizar tus entrenamientos.`,
      ],
      o.message,
      "Crear mi cuenta",
      o.url,
      `El enlace caduca el ${dateEs(o.expiresAt)}. Si no esperabas este correo, ignóralo.`,
    ),
  };
}

/** Correo con el enlace para cambiar la contraseña. */
export function buildPasswordResetEmail(o: { to: string; name: string; url: string; expiresAt: Date }): MailMessage {
  return {
    to: o.to,
    ...linkEmail(
      "Cambia tu contraseña de Trainiq",
      [`Hola, ${esc(o.name.split(" ")[0] ?? o.name)}:`, "Aquí tienes el enlace para elegir una contraseña nueva en Trainiq."],
      null,
      "Cambiar la contraseña",
      o.url,
      `El enlace caduca el ${dateEs(o.expiresAt)} y sirve una sola vez. Si no lo has pedido, ignóralo.`,
    ),
  };
}

/** Aviso al usuario de que tiene que volver a conectar Garmin o TrainerPlan. */
export function buildReconnectEmail(o: { to: string; name: string; service: string; url: string }): MailMessage {
  return {
    to: o.to,
    ...linkEmail(
      `Vuelve a conectar ${o.service} en Trainiq`,
      [`Hola, ${esc(o.name.split(" ")[0] ?? o.name)}:`, `La conexión de ${esc(o.service)} con Trainiq ha caducado y no se están sincronizando tus datos. Vuelve a conectarla en Configuración.`],
      null,
      "Abrir la configuración",
      o.url,
      "Te lo enviamos desde la administración de Trainiq.",
    ),
  };
}

export class EmailService {
  private readonly transporter;

  constructor(private readonly opts: EmailOptions) {
    this.transporter = opts.smtp
      ? nodemailer.createTransport({
          host: opts.smtp.host,
          port: opts.smtp.port,
          secure: opts.smtp.port === 465,
          ...(opts.smtp.user ? { auth: { user: opts.smtp.user, pass: opts.smtp.password ?? "" } } : {}),
        })
      : null;
  }

  get available(): boolean {
    return !!this.opts.send || !!this.transporter;
  }

  /** Envía un correo cualquiera (invitaciones, cambio de contraseña). */
  send(msg: MailMessage): Promise<void> {
    return this.deliver(msg);
  }

  private async deliver(msg: MailMessage): Promise<void> {
    if (this.opts.send) return this.opts.send(msg);
    if (!this.transporter) throw new HttpError(503, "El envío de correos no está configurado en el servidor");
    await this.transporter.sendMail({ from: this.opts.from, ...msg });
  }

  async status(ctx: Ctx) {
    const u = await getUser(ctx);
    const [s] = await ctx.db.select().from(emailDaily).where(eq(emailDaily.userId, ctx.userId));
    return {
      available: this.available,
      enabled: s?.enabled ?? false,
      time: s?.time ?? "06:30",
      address: s?.address ?? null,
      includeYesterday: s?.includeYesterday ?? true,
      accountEmail: u.email,
    };
  }

  async update(ctx: Ctx, input: EmailDailyInput) {
    const values = { enabled: input.enabled, time: input.time, address: input.address ?? null, includeYesterday: input.includeYesterday };
    await ctx.db
      .insert(emailDaily)
      .values({ userId: ctx.userId, ...values })
      .onConflictDoUpdate({ target: emailDaily.userId, set: values });
    return this.status(ctx);
  }

  /** Mensaje del día `date` para el usuario. */
  async message(ctx: Ctx, date: string, includeYesterday: boolean, to: string): Promise<MailMessage> {
    const u = await getUser(ctx);
    const today = (await calendar(ctx, date, date)).days[0]!;
    const yday = includeYesterday ? (await calendar(ctx, addDays(date, -1), addDays(date, -1))).days[0]! : null;
    const dateLabel = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
    const url = this.opts.publicUrl ? `${this.opts.publicUrl}/calendario?d=${date}` : undefined;
    const tip = this.opts.tip ? await this.opts.tip(ctx, date).catch(() => null) : null;
    const wx = await dayWeather(ctx, date).catch(() => null);
    const weather = wx?.outdoor ? { line: weatherLine(wx.day), tips: wx.tips.map((t) => t.text), place: wx.day.place } : null;
    const fueling = new Map<string, string>();
    for (const w of today.workouts) {
      if (w.status === "completed") continue;
      const f = await workoutFueling(ctx, w.id).catch(() => null);
      if (f) fueling.set(w.id, fuelingSummary(f.settings, f.plan));
    }
    return { to, ...buildDailyEmail(today, yday, thresholdsOf(u), { name: u.name.split(" ")[0] ?? u.name, dateLabel, url, tip, weather, fueling }) };
  }

  /** Envía ya el de hoy («Enviarme uno de prueba»). */
  async sendTest(ctx: Ctx) {
    const st = await this.status(ctx);
    if (!this.available) throw new HttpError(503, "El envío de correos no está configurado en el servidor");
    const u = await getUser(ctx);
    const to = st.address ?? st.accountEmail;
    if (!to) throw badRequest("Falta la dirección de correo");
    await this.deliver(await this.message(ctx, todayIn(u.timeZone), st.includeYesterday, to));
    return { sent: true, to };
  }

  /** Correos diarios pendientes (lo llama el planificador cada minuto). */
  async dailyTick(db: Db, now = new Date()): Promise<number> {
    if (!this.available) return 0;
    const rows = await db
      .select({ userId: emailDaily.userId, time: emailDaily.time, address: emailDaily.address, includeYesterday: emailDaily.includeYesterday, lastSentOn: emailDaily.lastSentOn, tz: users.timeZone, email: users.email })
      .from(emailDaily)
      .innerJoin(users, eq(users.id, emailDaily.userId))
      .where(eq(emailDaily.enabled, true));
    let sent = 0;
    for (const r of rows) {
      const local = localParts(now, r.tz);
      if (r.lastSentOn === local.date) continue;
      const [h, m] = r.time.split(":").map(Number) as [number, number];
      const due = local.minutes - (h * 60 + m);
      if (due < 0 || due > MAX_DELAY_MIN) continue;
      try {
        await db.update(emailDaily).set({ lastSentOn: local.date }).where(and(eq(emailDaily.userId, r.userId)));
        await this.deliver(await this.message({ db, userId: r.userId }, local.date, r.includeYesterday, r.address ?? r.email));
        sent++;
      } catch (e) {
        reportJob("email", { ok: false, error: e instanceof Error ? e.message : String(e) });
        this.opts.log?.(`Correo ${r.userId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return sent;
  }
}

/** Correo diario cada minuto. Devuelve la función para pararlo. */
export function startEmailScheduler(svc: EmailService, db: Db, log: (msg: string) => void): () => void {
  registerJob("email", "cada minuto, a la hora de cada uno");
  let busy = false;
  const t = setInterval(() => {
    if (busy) return;
    busy = true;
    void svc
      .dailyTick(db)
      .then((n) => {
        reportJob("email", { ok: true, result: n ? `${n} enviados` : undefined, count: n });
        if (n) log(`Correo: ${n} enviados`);
      })
      .catch((e) => {
        reportJob("email", { ok: false, error: e instanceof Error ? e.message : String(e) });
        log(`Correo: ${e instanceof Error ? e.message : String(e)}`);
      })
      .finally(() => {
        busy = false;
      });
  }, 60_000);
  t.unref?.();
  return () => clearInterval(t);
}
