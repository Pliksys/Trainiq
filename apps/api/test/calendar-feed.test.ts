import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { buildIcs, foldLine, icsText } from "../src/services/calendarFeed.js";

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let other = "";
const TODAY = today("Europe/Madrid");

const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    payload: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, headers: res.headers, text: res.body, body: res.body && res.headers["content-type"]?.toString().includes("json") ? res.json() : null };
};
const path = (url: string) => new URL(url).pathname;

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true, publicUrl: "https://trainiq.x.es" });
  token = (await req("POST", "/api/auth/register", { email: "c@x.es", password: "supersecreta", name: "C" })).body.token;
  other = (await req("POST", "/api/auth/register", { email: "d@x.es", password: "supersecreta", name: "D" })).body.token;
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("calendario .ics", () => {
  it("escapa y parte las líneas según RFC 5545", () => {
    expect(icsText("a, b; c\\d\ne")).toBe("a\\, b\\; c\\\\d\\ne");
    const long = "DESCRIPTION:" + "ñ".repeat(80);
    const folded = foldLine(long);
    for (const l of folded.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").map((l, i) => (i ? l.slice(1) : l)).join("")).toBe(long);
    const ics = buildIcs([{ uid: "u@t", date: "2026-12-31", summary: "Fin", updatedAt: new Date("2026-12-01T10:00:00Z") }]);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101");
    expect(ics).toContain("DTSTAMP:20261201T100000Z");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("crea, sirve, cambia y quita el enlace", async () => {
    expect((await req("GET", "/api/calendar-feed")).body).toEqual({ url: null });
    expect(JSON.stringify((await req("GET", "/api/me")).body)).not.toContain("calendarFeedNonce");

    await req("POST", "/api/workouts", {
      date: addDays(TODAY, 1),
      sport: "bike",
      title: "Rodillo 3×10', umbral",
      structure: {
        primaryMetric: "power",
        items: [{ type: "repeat", count: 3, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "watts", low: 240, high: 250 } }] }],
      },
    });
    await req("POST", "/api/events", { date: addDays(TODAY, 30), name: "Media maratón", priority: "A", sport: "run" });

    const { url } = (await req("POST", "/api/calendar-feed")).body as { url: string };
    expect(url).toMatch(/^https:\/\/trainiq\.x\.es\/api\/calendar\/[0-9a-f-]{36}\/[\w-]{32}\.ics$/);
    expect((await req("GET", "/api/calendar-feed")).body).toEqual({ url });

    const feed = await req("GET", path(url), undefined, "");
    expect(feed.status).toBe(200);
    expect(feed.headers["content-type"]).toContain("text/calendar");
    const unfolded = feed.text.replace(/\r\n /g, "");
    expect(unfolded).toContain("SUMMARY:🚴 Rodillo 3×10'\\, umbral · 30'");
    expect(unfolded).toContain("3 × (");
    expect(unfolded).toContain("240–250 W");
    expect(unfolded).toContain("URL:https://trainiq.x.es/entrenos/");
    expect(unfolded).toContain("SUMMARY:🏁 Media maratón (A)");
    expect(unfolded).toContain(`DTSTART;VALUE=DATE:${addDays(TODAY, 1).replaceAll("-", "")}`);

    // Token cambiado a mano, o el de otro usuario: no vale.
    const bad = path(url).replace(/[\w-]{32}\.ics$/, "A".repeat(32) + ".ics");
    expect((await req("GET", bad, undefined, "")).status).toBe(404);
    const otherUrl = ((await req("POST", "/api/calendar-feed", undefined, other)).body as { url: string }).url;
    const mixed = `/api/calendar/${path(otherUrl).split("/")[3]}/${path(url).split("/")[4]}`;
    expect((await req("GET", mixed, undefined, "")).status).toBe(404);

    // Cambiar el enlace invalida el anterior.
    const { url: url2 } = (await req("POST", "/api/calendar-feed")).body as { url: string };
    expect(url2).not.toBe(url);
    expect((await req("GET", path(url), undefined, "")).status).toBe(404);
    expect((await req("GET", path(url2), undefined, "")).status).toBe(200);

    expect((await req("DELETE", "/api/calendar-feed")).body).toEqual({ url: null });
    expect((await req("GET", path(url2), undefined, "")).status).toBe(404);
  });
});
