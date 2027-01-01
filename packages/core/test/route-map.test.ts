import { describe, expect, it } from "vitest";
import { ORBIT_HOME, RouteMapMotion, encodeHeights, fitRoute, orbitCamera, projectPoint, routeMarks, terrainCamera, terrainOf, type Vec3 } from "../src/index.js";

const flat = terrainOf({ w: 4, h: 3, heights: encodeHeights(new Float32Array(12)) }, 16, 12);
const route: Vec3[] = Array.from({ length: 60 }, (_, i) => [Math.cos((i / 59) * 6) * 0.45, 0.05, Math.sin((i / 59) * 6) * 0.3]);
const motion = (o = {}) => new RouteMapMotion(route, flat, { still: false, free: false, ...o });
const run = (m: RouteMapMotion, seconds: number, scrub: number | null = null) => {
  for (let i = 0; i < seconds * 30; i++) m.step(1 / 30, scrub);
};
const view = { aspect: 0.5, fov: 1, center: [0.5, 0.5] as [number, number] };

describe("mapa de la ruta", () => {
  it("arranca con el encuadre del paisaje", () => {
    const [a, b] = [orbitCamera(ORBIT_HOME, view), terrainCamera({ ...view, time: 0 })];
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 2));
  });

  it("gira solo, y el punto recorre la ruta", () => {
    const m = motion();
    run(m, 9);
    expect(m.pose.yaw).toBeGreaterThan(0.4);
    expect(m.u).toBeCloseTo(0.25, 1);
  });

  it("con «reducir movimiento» está quieto, pero responde al dedo", () => {
    const m = motion({ still: true });
    run(m, 5);
    expect(m.pose).toEqual(ORBIT_HOME);
    expect(m.u).toBe(0.42);
    m.drag(-100);
    run(m, 2);
    expect(m.pose.yaw).toBeCloseTo(0.75, 2);
  });

  it("con el dedo encima no gira solo; al soltarlo, espera un poco y sigue", () => {
    const m = motion();
    m.hold(true);
    m.drag(-100);
    run(m, 6);
    expect(m.pose.yaw).toBeCloseTo(0.75, 2);
    m.hold(false);
    run(m, 3);
    expect(m.pose.yaw).toBeCloseTo(0.75, 2);
    run(m, 3);
    expect(m.pose.yaw).toBeGreaterThan(0.8);
  });

  it("acerca y mueve dentro de unos límites, y centrar vuelve a la ruta entera", () => {
    const m = motion({ free: true });
    m.pinch(100);
    m.pan(5000, 5000, 800);
    run(m, 3);
    expect(m.pose.dist).toBeCloseTo(0.45, 2);
    expect(Math.abs(m.pose.x)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(m.pose.z)).toBeLessThanOrEqual(0.8);
    const { yaw } = m.pose;
    m.recenter();
    run(m, 3);
    expect(m.pose.dist).toBeCloseTo(ORBIT_HOME.dist, 2);
    expect(m.pose.x).toBeCloseTo(0, 2);
    expect(Math.abs(m.pose.yaw - yaw)).toBeLessThan(0.5);
  });

  it("arrastrar lleva el terreno con el dedo, mire hacia donde mire", () => {
    for (const yaw of [0, 1, 2.5, -2]) {
      const m = motion({ free: true, still: true });
      m.drag(-yaw / 0.0075);
      run(m, 4);
      const before = projectPoint(m.camera(view), [0, 0, 0]);
      m.pan(60, 40, 800);
      run(m, 4);
      const after = projectPoint(m.camera(view), [0, 0, 0]);
      expect(after[0]).toBeGreaterThan(before[0] + 0.05);
      expect(after[1]).toBeGreaterThan(before[1] + 0.01);
    }
  });

  it("al seguir, la cámara va detrás del punto", () => {
    const m = motion({ free: true });
    m.follow();
    run(m, 6);
    const [x, , z] = m.at(m.u);
    expect(Math.hypot(m.pose.x - x, m.pose.z - z)).toBeLessThan(0.05);
    // Lo que viene por delante queda más arriba en la pantalla que lo ya recorrido.
    const c = m.camera(view);
    expect(projectPoint(c, m.at(m.u + 0.04))[1]).toBeLessThan(projectPoint(c, m.at(m.u - 0.04))[1]);
  });

  it("el perfil manda sobre el punto", () => {
    const m = motion();
    run(m, 1, 0.8);
    expect(m.u).toBe(0.8);
  });

  it("encuadra la ruta en su hueco se mire desde donde se mire", () => {
    const box = { x: 0, y: 200, w: 400, h: 320 };
    const fit = fitRoute(route, box, 400, 850, 1.15);
    for (let yaw = 0; yaw < 6.3; yaw += 0.3) {
      const c = orbitCamera({ ...ORBIT_HOME, yaw }, { aspect: 400 / 850, ...fit });
      for (const p of route) {
        const [x, y] = projectPoint(c, p);
        expect(x * 400).toBeGreaterThan(-8);
        expect(x * 400).toBeLessThan(408);
        expect(y * 850).toBeGreaterThan(190);
        expect(y * 850).toBeLessThan(530);
      }
    }
  });

  it("rotula los kilómetros sin amontonarlos", () => {
    expect(routeMarks([0, 1, 2, 3, 4]).map((m) => m[0])).toEqual([1, 2, 3]);
    expect(routeMarks(Array.from({ length: 101 }, (_, i) => i)).map((m) => m[0])).toEqual([20, 40, 60, 80]);
  });
});
