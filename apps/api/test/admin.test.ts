import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { parseLinkToken, touchLastSeen } from "../src/services/admin.js";
import { EmailService, type MailMessage } from "../src/services/email.js";

const outbox: MailMessage[] = [];
let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let adminToken = "";
let adminId = "";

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

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  const mail = new EmailService({ from: "Trainiq <entrenos@x.es>", send: async (m) => void outbox.push(m) });
  // Registro cerrado, como en producción.
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), mail, publicUrl: "https://trainiq.x.es" });
  const r = await req("POST", "/api/auth/register", { email: "genis@x.es", password: "supersecreta", name: "Genis" }, "");
  adminToken = r.body.token;
  adminId = r.body.user.id;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("admin e invitaciones", () => {
  it("el primer usuario es admin y el registro sin invitación está cerrado", async () => {
    expect((await req("GET", "/api/me")).body.role).toBe("admin");
    const r = await req("POST", "/api/auth/register", { email: "otro@x.es", password: "supersecreta", name: "Otro" }, "");
    expect(r.status).toBe(403);
    expect((await req("GET", "/api/auth/status", undefined, "")).body.signupOpen).toBe(false);
  });

  let laura = { id: "", url: "" };
  it("invita por correo con un enlace firmado", async () => {
    const r = await req("POST", "/api/admin/invitations", { email: " Laura@X.es ", name: "Laura", message: "¡Hola!", send: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ email: "laura@x.es", status: "pending", sent: true, invitedByName: "Genis" });
    expect(r.body.url).toMatch(/^https:\/\/trainiq\.x\.es\/invitacion\/[0-9a-f-]{36}\.[\w-]{43}$/);
    laura = { id: r.body.id, url: r.body.url };
    const m = outbox.at(-1)!;
    expect(m.to).toBe("laura@x.es");
    expect(m.subject).toBe("Genis te invita a Trainiq");
    expect(m.html).toContain(r.body.url);
    expect(m.text).toContain("«¡Hola!»");
    const info = await req("GET", `/api/auth/invitations/${tokenOf(laura.url)}`, undefined, "");
    expect(info.body).toMatchObject({ email: "laura@x.es", name: "Laura", invitedBy: "Genis" });
  });

  it("rechaza enlaces con la firma mal", async () => {
    const bad = tokenOf(laura.url).slice(0, -2) + "AA";
    expect(parseLinkToken("otro", "invite", tokenOf(laura.url))).toBeNull();
    expect((await req("GET", `/api/auth/invitations/${bad}`, undefined, "")).status).toBe(404);
    expect((await req("POST", "/api/auth/register", { invite: bad, name: "L", password: "supersecreta" }, "")).status).toBe(404);
  });

  it("crea la cuenta con la invitación, con su correo, y solo una vez", async () => {
    const r = await req("POST", "/api/auth/register", { invite: tokenOf(laura.url), email: "otra@x.es", name: "Laura Ferrer", password: "supersecreta" }, "");
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ email: "laura@x.es", name: "Laura Ferrer", role: "athlete" });
    const lauraToken = r.body.token;
    expect((await req("GET", "/api/admin/users", undefined, lauraToken)).status).toBe(403);
    expect((await req("POST", "/api/admin/invitations", { email: "z@x.es" }, lauraToken)).status).toBe(403);
    const again = await req("POST", "/api/auth/register", { invite: tokenOf(laura.url), name: "X", password: "supersecreta" }, "");
    expect(again.status).toBe(410);
    expect((await req("GET", `/api/auth/invitations/${tokenOf(laura.url)}`, undefined, "")).status).toBe(410);
    const list = (await req("GET", "/api/admin/invitations")).body;
    expect(list[0]).toMatchObject({ status: "accepted", acceptedUserName: "Laura Ferrer", url: null });
  });

  it("no invita a un correo que ya tiene cuenta", async () => {
    expect((await req("POST", "/api/admin/invitations", { email: "laura@x.es" })).status).toBe(409);
  });

  it("solo enlace, reenviar, sustituir y anular", async () => {
    const n = outbox.length;
    const a = (await req("POST", "/api/admin/invitations", { email: "marc@x.es", send: false })).body;
    expect(a).toMatchObject({ sent: false, sentAt: null, status: "pending" });
    expect(outbox.length).toBe(n);
    const re = await req("POST", `/api/admin/invitations/${a.id}/resend`);
    expect(re.status).toBe(200);
    expect(re.body.sentAt).not.toBeNull();
    expect(re.body.url).toBe(a.url);
    expect(outbox.length).toBe(n + 1);
    // Una nueva para el mismo correo anula la anterior.
    const b = (await req("POST", "/api/admin/invitations", { email: "marc@x.es", send: false })).body;
    expect((await req("GET", `/api/auth/invitations/${tokenOf(a.url)}`, undefined, "")).status).toBe(410);
    const rv = await req("POST", `/api/admin/invitations/${b.id}/revoke`);
    expect(rv.body).toMatchObject({ status: "revoked", url: null });
    expect((await req("POST", "/api/auth/register", { invite: tokenOf(b.url), name: "M", password: "supersecreta" }, "")).status).toBe(410);
    expect((await req("GET", "/api/admin/summary")).body).toMatchObject({ signup: "invite", mail: true, users: 2, pendingInvitations: 0 });
  });

  it("una invitación caducada no sirve", async () => {
    const a = (await req("POST", "/api/admin/invitations", { email: "pere@x.es", send: false })).body;
    await handle.db.execute(`update invitations set expires_at = now() - interval '1 day' where id = '${a.id}'`);
    expect((await req("POST", "/api/auth/register", { invite: tokenOf(a.url), name: "P", password: "supersecreta" }, "")).status).toBe(410);
    const list = (await req("GET", "/api/admin/invitations")).body;
    expect(list.find((i: { id: string }) => i.id === a.id).status).toBe("expired");
  });

  it("lista usuarios, cambia el rol y protege la propia cuenta", async () => {
    const users = (await req("GET", "/api/admin/users")).body;
    expect(users.map((u: { email: string }) => u.email)).toEqual(["genis@x.es", "laura@x.es"]);
    expect(users[0]).toMatchObject({ role: "admin", isYou: true, activities: 0, connections: [] });
    expect(users[0].lastSeenAt).not.toBeNull();
    const lauraId = users[1].id;
    expect((await req("PATCH", `/api/admin/users/${lauraId}`, { role: "admin" })).body.role).toBe("admin");
    expect((await req("PATCH", `/api/admin/users/${lauraId}`, { role: "athlete" })).body.role).toBe("athlete");
    expect((await req("PATCH", `/api/admin/users/${adminId}`, { role: "athlete" })).status).toBe(400);
    expect((await req("POST", `/api/admin/users/${adminId}/delete`, { confirmEmail: "genis@x.es" })).status).toBe(400);
  });

  it("enlace para cambiar la contraseña: sirve una vez", async () => {
    const lauraId = (await req("GET", "/api/admin/users")).body[1].id;
    const r = await req("POST", `/api/admin/users/${lauraId}/password-reset`, { send: true });
    expect(r.body).toMatchObject({ sent: true, email: "laura@x.es" });
    expect(r.body.url).toMatch(/\/contrasena\//);
    expect(outbox.at(-1)!.subject).toBe("Cambia tu contraseña de Trainiq");
    const t = tokenOf(r.body.url);
    expect((await req("GET", `/api/auth/password-resets/${t}`, undefined, "")).body).toMatchObject({ email: "laura@x.es" });
    // Un enlace de invitación no vale como de contraseña (la firma lleva el tipo).
    expect((await req("GET", `/api/auth/password-resets/${tokenOf(laura.url)}`, undefined, "")).status).toBe(404);
    const used = await req("POST", `/api/auth/password-resets/${t}`, { password: "otraclave123" }, "");
    expect(used.status).toBe(200);
    expect(used.body.token).toBeTruthy();
    expect((await req("POST", `/api/auth/password-resets/${t}`, { password: "otraclave456" }, "")).status).toBe(410);
    expect((await req("POST", "/api/auth/login", { email: "laura@x.es", password: "otraclave123" }, "")).status).toBe(200);
  });

  it("borra una cuenta solo con su correo", async () => {
    const lauraId = (await req("GET", "/api/admin/users")).body[1].id;
    expect((await req("POST", `/api/admin/users/${lauraId}/delete`, { confirmEmail: "otra@x.es" })).status).toBe(400);
    expect((await req("POST", `/api/admin/users/${lauraId}/delete`, { confirmEmail: "Laura@x.es" })).status).toBe(204);
    expect((await req("GET", "/api/admin/users")).body).toHaveLength(1);
    // La invitación que usó queda en la lista, sin usuario.
    const acc = (await req("GET", "/api/admin/invitations")).body.find((i: { email: string }) => i.email === "laura@x.es");
    expect(acc).toMatchObject({ status: "accepted", acceptedUserName: null });
  });

  it("apunta el último acceso como mucho cada 5 minutos", async () => {
    const t0 = Date.now() + 3_600_000;
    await touchLastSeen(handle.db, adminId, t0);
    await touchLastSeen(handle.db, adminId, t0 + 60_000);
    const me = (await req("GET", "/api/admin/users")).body[0];
    expect(new Date(me.lastSeenAt).getTime()).toBe(t0);
  });
});
