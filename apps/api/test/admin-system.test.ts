import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { backupRuns, garminConnections, stravaConnections, trainerplanConnections } from "../src/db/schema.js";
import { EmailService, type MailMessage } from "../src/services/email.js";
import type { GarminService } from "../src/services/garmin.js";
import { registerJob, reportJob, resetJobs } from "../src/services/jobs.js";
import type { PushService } from "../src/services/push.js";
import { SYNC_RUNS_KEPT, recordSync } from "../src/services/syncLog.js";
import type { TrainerPlanService } from "../src/services/trainerplan.js";

const outbox: MailMessage[] = [];
const pushed: { userId: string; title: string }[] = [];
let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let adminToken = "";
let adminId = "";
let annaId = "";
let garminFails = false;

const req = async (method: string, url: string, body?: unknown, auth = adminToken) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const tokenOf = (url: string) => url.split("/").pop()!;

// Servicios falsos: solo lo que usa el panel de admin.
const garmin = {
  sync: async (ctx: { db: unknown; userId: string }) => {
    if (garminFails) throw new Error("Garmin no responde");
    await recordSync(handle.db, ctx.userId, "garmin", { ok: true, summary: "2 importadas", startedAt: Date.now() });
    return { imported: 2, skipped: 0, failed: 0, errors: [], from: "", to: "" };
  },
} as unknown as GarminService;
const trainerplan = { sync: async () => ({ created: 1, updated: 0, deleted: 0, from: "", to: "" }) } as unknown as TrainerPlanService;
const push = {
  sendToUser: async (_db: unknown, userId: string, msg: { title: string }) => {
    pushed.push({ userId, title: msg.title });
    return 1;
  },
} as unknown as PushService;

beforeAll(async () => {
  resetJobs();
  handle = await openDb("pglite:memory");
  const mail = new EmailService({ from: "Trainiq <entrenos@x.es>", send: async (m) => void outbox.push(m) });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), mail, garmin, trainerplan, push, publicUrl: "https://trainiq.x.es" });
  const r = await req("POST", "/api/auth/register", { email: "genis@x.es", password: "supersecreta", name: "Genis" }, "");
  adminToken = r.body.token;
  adminId = r.body.user.id;
  const inv = await req("POST", "/api/admin/invitations", { email: "anna@x.es", send: false });
  annaId = (await req("POST", "/api/auth/register", { invite: tokenOf(inv.body.url), name: "Anna", password: "supersecreta" }, "")).body.user.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("admin: conexiones", () => {
  it("lista las conexiones con los problemas primero", async () => {
    const old = new Date(Date.now() - 3 * 86_400_000);
    await handle.db.insert(garminConnections).values([
      { userId: adminId, tokensEnc: "x", displayName: "genis", lastSyncAt: new Date(), importedCount: 412 },
      { userId: annaId, tokensEnc: "x", status: "reauth", lastSyncAt: old, lastError: "caducada" },
    ]);
    await handle.db.insert(trainerplanConnections).values({ userId: annaId, athleteId: "1", keyEnc: "x", rules: {} as never, lastSyncAt: old, lastError: "401: clave no válida" });
    await handle.db.insert(stravaConnections).values({ userId: adminId, athleteId: "9", athleteName: "Genis" });
    const list = (await req("GET", "/api/admin/connections")).body;
    expect(list.map((c: { userName: string; service: string; state: string }) => `${c.userName}:${c.service}:${c.state}`)).toEqual([
      "Anna:garmin:reauth",
      "Anna:trainerplan:reauth",
      "Genis:garmin:ok",
      "Genis:strava:ok",
    ]);
    expect(list[2]).toMatchObject({ problem: false, retry: true, account: "genis" });
    expect(list[2].detail).toContain("412 importadas");
    expect((await req("GET", "/api/admin/summary")).body.connectionProblems).toBe(2);
  });

  it("un usuario normal no ve nada de esto", async () => {
    const t = (await req("POST", "/api/auth/login", { email: "anna@x.es", password: "supersecreta" }, "")).body.token;
    for (const url of ["/api/admin/connections", "/api/admin/system", "/api/admin/events"]) expect((await req("GET", url, undefined, t)).status).toBe(403);
    expect((await req("POST", "/api/admin/test-push", {}, t)).status).toBe(403);
  });

  it("reintenta, guarda el historial y lo deja en el registro", async () => {
    const r = await req("POST", `/api/admin/users/${annaId}/sync`, { service: "garmin" });
    expect(r.body).toEqual({ ok: true, summary: "2 importadas" });
    garminFails = true;
    const f = await req("POST", `/api/admin/users/${annaId}/sync`, { service: "garmin" });
    expect(f.body).toEqual({ ok: false, summary: "Garmin no responde" });
    garminFails = false;
    expect((await req("POST", `/api/admin/users/${annaId}/sync`, { service: "trainerplan" })).body.ok).toBe(true);
    const runs = (await req("GET", `/api/admin/users/${annaId}/sync-runs?service=garmin`)).body;
    expect(runs[0]).toMatchObject({ ok: true, summary: "2 importadas" });
    const ev = (await req("GET", "/api/admin/events")).body;
    expect(ev[0]).toMatchObject({ action: "sync.retry", actorName: "Genis", target: "Anna" });
    expect(ev[0].detail).toContain("TrainerPlan");
  });

  it("el historial guarda solo las últimas sincronizaciones", async () => {
    for (let i = 0; i < SYNC_RUNS_KEPT + 5; i++) await recordSync(handle.db, adminId, "trainerplan", { ok: true, summary: `#${i}`, startedAt: Date.now() });
    const runs = (await req("GET", `/api/admin/users/${adminId}/sync-runs?service=trainerplan`)).body;
    expect(runs).toHaveLength(SYNC_RUNS_KEPT);
  });

  it("avisa al usuario por correo para volver a conectar", async () => {
    const r = await req("POST", `/api/admin/users/${annaId}/notify-reconnect`, { service: "garmin" });
    expect(r.body).toEqual({ sent: true, to: "anna@x.es" });
    expect(outbox.at(-1)!.subject).toBe("Vuelve a conectar Garmin en Trainiq");
    expect(outbox.at(-1)!.html).toContain("https://trainiq.x.es/ajustes");
  });
});

describe("admin: sistema", () => {
  it("enseña las tareas programadas registradas", async () => {
    registerJob("email", "cada minuto");
    reportJob("email", { ok: true, result: "3 enviados", count: 3 });
    reportJob("email", { ok: false, error: "SMTP caído" });
    const s = (await req("GET", "/api/admin/system")).body;
    expect(s.jobs).toHaveLength(1);
    expect(s.jobs[0]).toMatchObject({ id: "email", label: "Correo diario", lastResult: "3 enviados", lastError: "SMTP caído", todayCount: 3, runs: 2 });
  });

  it("avisa si la última copia buena es vieja", async () => {
    expect((await req("GET", "/api/admin/system")).body.backups).toMatchObject({ last: null, late: true });
    await handle.db.insert(backupRuns).values({ ok: true, sizeBytes: 14_000_000, durationS: 12, file: "trainiq-1.dump", at: new Date(Date.now() - 30 * 3_600_000) });
    expect((await req("GET", "/api/admin/system")).body.backups.late).toBe(true);
    await handle.db.insert(backupRuns).values({ ok: false, error: "pg_dump falló" });
    let b = (await req("GET", "/api/admin/system")).body.backups;
    expect(b).toMatchObject({ late: true, last: { ok: false, error: "pg_dump falló" } });
    await handle.db.insert(backupRuns).values({ ok: true, sizeBytes: 15_000_000, durationS: 11, file: "trainiq-2.dump" });
    b = (await req("GET", "/api/admin/system")).body.backups;
    expect(b.late).toBe(false);
    expect(b.lastOk.sizeBytes).toBe(15_000_000);
    expect(b.recent).toHaveLength(3);
  });

  it("cuenta los usuarios activos", async () => {
    const a = (await req("GET", "/api/admin/system")).body.activity;
    expect(a).toMatchObject({ active7: 2, active30: 2 });
    expect(Array.isArray(a.weeks)).toBe(true);
  });

  it("manda un correo y un push de prueba y lo apunta", async () => {
    const e = await req("POST", "/api/admin/test-email", {});
    expect(e.body).toEqual({ sent: true, to: "genis@x.es" });
    expect(outbox.at(-1)!.subject).toBe("Correo de prueba de Trainiq");
    expect((await req("POST", "/api/admin/test-email", { to: "otro@x.es" })).body.to).toBe("otro@x.es");
    expect((await req("POST", "/api/admin/test-push", {})).body).toEqual({ sent: 1 });
    expect(pushed).toEqual([{ userId: adminId, title: "Prueba de Trainiq" }]);
    const actions = (await req("GET", "/api/admin/events")).body.map((e: { action: string }) => e.action);
    expect(actions.slice(0, 3)).toEqual(["test.push", "test.email", "test.email"]);
    expect(actions).toContain("invitation.create");
  });

  it("apunta las acciones sobre usuarios e invitaciones", async () => {
    await req("PATCH", `/api/admin/users/${annaId}`, { role: "admin" });
    await req("POST", `/api/admin/users/${annaId}/password-reset`, {});
    const ev = (await req("GET", "/api/admin/events")).body;
    expect(ev.slice(0, 2).map((e: { action: string; detail: string }) => `${e.action}:${e.detail}`)).toEqual(["user.password_reset:solo enlace", "user.role:ahora es admin"]);
  });
});
