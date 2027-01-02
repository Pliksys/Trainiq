import { describe, expect, it } from "vitest";
import { consistencyOf, decodeHeights, encodeHeights, heightAt, homeTrack, mainSession, phoneCamera, projectPoint, seriesLabel, seriesLaps, terrainArea, terrainOf, toWorld, weeklyHours, type Relief } from "../src/index.js";

const lap = (startOffsetS: number, durationS: number, avgSpeed: number, avgPower: number | null = null) => ({ startOffsetS, durationS, avgSpeed, avgPower });
const N = 1200;
const col = (f: (i: number) => number | null) => Array.from({ length: N }, (_, i) => f(i));

describe("sesión del día en Inicio", () => {
  it("junta las series por duración", () => {
    expect(seriesLabel([60, 61, 59, 60, 121, 119].map((durationS) => ({ durationS })))).toBe("4 × 1 min y 2 × 2 min");
    expect(seriesLabel([{ durationS: 30 }, { durationS: 31 }])).toBe("2 × 30 s");
    expect(seriesLabel([{ durationS: 90 }])).toBe("1:30 min");
    expect(seriesLabel([])).toBeNull();
  });

  it("las vueltas automáticas de un rodaje no son series", () => {
    expect(seriesLaps([0, 1, 2, 3, 4].map((i) => lap(i * 300, 300, 3.3 + i * 0.05)), "run")).toEqual([]);
    const laps = [lap(0, 600, 3), lap(600, 60, 4.4), lap(660, 60, 2.8), lap(720, 60, 4.5), lap(780, 420, 3)];
    expect(seriesLaps(laps, "run").map((l) => l.startOffsetS)).toEqual([600, 720]);
    // En bici manda la potencia.
    expect(seriesLaps([lap(0, 600, 12, 150), lap(600, 300, 8, 260), lap(900, 300, 12, 140), lap(1200, 300, 8, 262), lap(1500, 600, 12, 140)], "bike")).toHaveLength(2);
  });

  it("reduce la sesión a puntos a la misma distancia, con los huecos del GPS tapados", () => {
    const t = homeTrack(
      { t: col((i) => i) as number[], distance: col((i) => i * 3), altitude: col((i) => 50 + i / 100), hr: col(() => 140), speed: col((i) => (i < 600 ? 0 : 3.333)), lat: col((i) => (i > 300 && i < 330 ? null : 42 + i / 1e5)), lng: col((i) => (i > 300 && i < 330 ? null : 1.5)) },
      [lap(0, 600, 3), lap(600, 60, 4.4), lap(660, 60, 2.8), lap(720, 60, 4.5), lap(780, 420, 3)],
      "run",
      100,
    )!;
    expect(t.axis).toBe("km");
    expect(t.x).toHaveLength(100);
    expect(t.x[99]).toBeCloseTo(3.597, 2);
    expect(t.lat!.every((v) => v >= 42)).toBe(true);
    expect(t.series).toBe("2 × 1 min");
    expect(t.fast.filter(Boolean).length).toBeGreaterThan(6);
    expect(t.power).toBeNull();
    // Parado no hay ritmo.
    expect([t.sport, t.speed![10], t.speed![90]]).toEqual(["run", null, 3.33]);
  });

  it("sin distancia va por minutos y sin GPS no hay recorrido", () => {
    const t = homeTrack({ t: col((i) => i) as number[], power: col(() => 200), lat: col(() => 0), lng: col(() => 0) }, [], "bike")!;
    expect(t).toMatchObject({ axis: "min", lat: null, altitude: null, series: null });
    expect(homeTrack({ t: [0, 1] }, [], "run")).toBeNull();
  });

  it("elige la sesión en grande", () => {
    const s = (done: boolean, sport: "run" | "swim" | "strength", durationS: number, gps = false) => ({ done, sport, durationS, gps });
    expect(mainSession([])).toBe(-1);
    expect(mainSession([s(true, "swim", 3600), s(false, "run", 3000)])).toBe(1);
    expect(mainSession([s(true, "swim", 5000), s(true, "run", 3000, true), s(false, "strength", 1500)])).toBe(1);
    expect(mainSession([s(true, "strength", 3000), s(false, "strength", 900)])).toBe(1);
  });
});

describe("constancia", () => {
  it("13 semanas desde un lunes, con las horas por semana", () => {
    const c = consistencyOf("2026-12-31", [
      { date: "2026-12-31", sport: "run", seconds: 3600 },
      { date: "2026-12-31", sport: "mobility", seconds: 600 },
      { date: "2026-10-05", sport: "mtb", seconds: 7200 },
      { date: "2026-10-04", sport: "run", seconds: 1 },
    ]);
    expect(c).toMatchObject({ from: "2026-10-05", sessions: 3 });
    expect(c.days).toHaveLength(91);
    const w = weeklyHours(c);
    expect(w).toHaveLength(13);
    expect(w[0]).toEqual({ from: "2026-10-05", seconds: { bike: 7200 }, total: 7200 });
    expect(w[12]!.total).toBe(4200);
  });
});

describe("terreno", () => {
  it("las alturas van y vuelven de base64", () => {
    const h = [0, 0.25, 0.5, 1, 0.123];
    decodeHeights(encodeHeights(h)).forEach((v, i) => expect(v).toBeCloseTo(h[i]!, 4));
  });

  it("el recorrido queda en el centro y el norte, al fondo", () => {
    const a = terrainArea([42.5, 42.52], [1.5, 1.53])!;
    const [x, z] = toWorld(a, 42.51, 1.515);
    expect(x).toBeCloseTo(0, 3);
    expect(z).toBeCloseTo(0, 3);
    expect(toWorld(a, 42.52, 1.515)[1]).toBeLessThan(0);
    expect(toWorld(a, 42.51, 1.53)[0]).toBeGreaterThan(0);
    // Una pista de atletismo no se amplía sin límite.
    expect(Math.abs(toWorld(terrainArea([42.5, 42.501], [1.5, 1.501])!, 42.501, 1.5)[1])).toBeLessThan(0.15);
    expect(terrainArea([], [])).toBeNull();
  });

  it("en la imagen de la app el centro cae donde lo pone el diseño", () => {
    const r: Pick<Relief, "w" | "h" | "heights"> = { w: 4, h: 3, heights: encodeHeights(Array(12).fill(0.3)) };
    const t = terrainOf(r, 16, 12);
    expect(heightAt(t, 0, 0)).toBeCloseTo(0.126, 3);
    const [x, y] = projectPoint(phoneCamera(), [0, 0.12, 0]);
    expect(x).toBeCloseTo(0.5, 5);
    expect(y).toBeCloseTo(0.95 / 2.4, 5);
  });
});
