import jpeg from "jpeg-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { EmailService, type MailMessage } from "../src/services/email.js";

const outbox: MailMessage[] = [];
let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let svc: EmailService;
let token = "";
const TODAY = today("Europe/Madrid");

const req = async (method: string, url: string, body?: unknown) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  svc = new EmailService({ from: "Trainiq <entrenos@x.es>", publicUrl: "https://trainiq.x.es", send: async (m) => void outbox.push(m) });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), mail: svc });
  token = (await req("POST", "/api/auth/register", { email: "ana@x.es", password: "supersecreta", name: "Ana López" })).body.token;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("Perfil ampliado", () => {
  it("guarda género, tipo de atleta y fecha de nacimiento y calcula la edad", async () => {
    const r = await req("PATCH", "/api/me", { gender: "female", athleteType: "triathlete", birthDate: "1990-01-01" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ gender: "female", athleteType: "triathlete", birthDate: "1990-01-01", locale: "es", avatar: null });
    expect(r.body.age).toBeGreaterThanOrEqual(36);
    expect((await req("PATCH", "/api/me", { athleteType: "nadie" })).status).toBe(400);
  });

  it("guarda y quita la foto de perfil", async () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    expect((await req("PUT", "/api/me/avatar", { dataUrl: png })).body.avatar).toBe(png);
    expect((await req("GET", "/api/me")).body.avatar).toBe(png);
    expect((await req("PUT", "/api/me/avatar", { dataUrl: "javascript:alert(1)" })).status).toBe(400);
    expect((await req("DELETE", "/api/me/avatar")).status).toBe(204);
    expect((await req("GET", "/api/me")).body.avatar).toBeNull();
  });

  it("da el icono redondo de la foto para la pestaña de la app", async () => {
    const w = 200, h = 160;
    const data = Buffer.alloc(w * h * 4, 200);
    const jpg = `data:image/jpeg;base64,${jpeg.encode({ width: w, height: h, data }, 80).data.toString("base64")}`;
    expect((await req("GET", "/api/me/avatar/icon")).body.icon).toBeNull();
    await req("PUT", "/api/me/avatar", { dataUrl: jpg });
    const icon: string = (await req("GET", "/api/me/avatar/icon")).body.icon;
    expect(icon).toMatch(/^data:image\/png;base64,/);
    const bin = Buffer.from(icon.split(",")[1]!, "base64");
    expect(bin.readUInt32BE(16)).toBe(90); // ancho en el IHDR
    expect(bin.readUInt32BE(20)).toBe(90);
    await req("DELETE", "/api/me/avatar");
  });
});

describe("Correo diario", () => {
  it("se activa con hora y dirección y manda uno de prueba con los pasos", async () => {
    expect((await req("GET", "/api/email-daily")).body).toMatchObject({ available: true, enabled: false, time: "06:30", accountEmail: "ana@x.es" });
    const up = await req("PUT", "/api/email-daily", { enabled: true, time: "06:00", address: null, includeYesterday: true });
    expect(up.body).toMatchObject({ enabled: true, time: "06:00", address: null });
    expect((await req("PUT", "/api/email-daily", { enabled: true, time: "25:00" })).status).toBe(400);

    await req("POST", "/api/workouts", {
      date: TODAY,
      sport: "bike",
      title: "Rodillo 3×10'",
      structure: {
        primaryMetric: "power",
        items: [
          { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "watts", low: 150, high: 170 } },
          { type: "repeat", count: 3, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "watts", low: 240, high: 250 } }] },
        ],
      },
    });
    await req("POST", "/api/activities", { sport: "run", startTime: new Date(`${addDays(TODAY, -1)}T08:00:00+01:00`).toISOString(), durationS: 2700 });
    const t = await req("POST", "/api/email-daily/test");
    expect(t.body).toEqual({ sent: true, to: "ana@x.es" });
    const m = outbox.at(-1)!;
    expect(m.subject).toMatch(/^Hoy: Rodillo 3×10'/);
    expect(m.text).toContain("Hola, Ana.");
    expect(m.text).toContain("3 × (");
    expect(m.text).toContain("150–170 W");
    expect(m.text).toContain("Ayer:");
    expect(m.html).toContain("https://trainiq.x.es/calendario?d=");
  });

  it("el planificador lo manda una vez al día a la hora elegida", async () => {
    await req("PUT", "/api/email-daily", { enabled: true, time: "00:00", address: "otra@x.es", includeYesterday: false });
    const before = outbox.length;
    const at = new Date(`${TODAY}T00:30:00+01:00`); // 00:30 en Madrid
    expect(await svc.dailyTick(handle.db, at)).toBe(1);
    expect(outbox.at(-1)!.to).toBe("otra@x.es");
    expect(outbox.at(-1)!.text).not.toContain("Ayer:");
    expect(await svc.dailyTick(handle.db, at)).toBe(0);
    expect(outbox.length).toBe(before + 1);
  });

  it("sin SMTP configurado sale como no disponible", async () => {
    const off = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40) });
    const r = await off.inject({ method: "GET", url: "/api/email-daily", headers: { authorization: `Bearer ${token}` } });
    expect(r.json().available).toBe(false);
    await off.close();
  });
});
