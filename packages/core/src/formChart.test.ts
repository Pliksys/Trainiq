import { describe, expect, it } from "vitest";
import { addDays } from "./dates.js";
import { formStatus, outlookRest } from "./form.js";
import { FORM_SCALE, formChart, formScaleAt } from "./formChart.js";
import { lapBars } from "./home.js";

const from = "2026-11-20";
const points = Array.from({ length: 41 }, (_, i) => ({ date: addDays(from, i), ctl: 50 + i, atl: 60, tsb: i - 20 }));

describe("formChart", () => {
  const c = formChart(points, addDays(from, 30), 400, 100, 60);
  it("parte en hoy lo real y lo previsto", () => {
    expect(c.past.ctl.startsWith("M0.0 ")).toBe(true);
    expect(c.past.ctl.split("L").at(-1)!.startsWith("300.0 ")).toBe(true);
    expect(c.next.ctl.startsWith("M300.0 ")).toBe(true);
    expect(c.next.area.endsWith("L400.0 100L300.0 100Z")).toBe(true);
  });
  it("sitúa los días y los meses", () => {
    expect(c.at(from)).toBe(0);
    expect(c.at(addDays(from, 40))).toBe(1);
    expect(c.at(addDays(from, 41))).toBeNull();
    expect(c.months.map((m) => m.date)).toEqual([from, "2026-12-01"]);
  });
  it("sin previsión no dibuja nada después de hoy", () => {
    expect(formChart(points, points.at(-1)!.date, 400, 100, 60).next).toEqual({ ctl: "", atl: "", area: "" });
  });
});

describe("FORM_SCALE", () => {
  it("coincide con los estados de forma", () => {
    for (const s of FORM_SCALE) expect(formStatus((s.from + s.to) / 2)).toBe(s.status);
    FORM_SCALE.slice(1).forEach((s, i) => expect(s.from).toBe(FORM_SCALE[i]!.to));
  });
  it("no se sale de la escala", () => {
    expect(formScaleAt(-90)).toBe(0);
    expect(formScaleAt(90)).toBe(1);
  });
});

describe("outlookRest", () => {
  it("quita las cifras, que van aparte", () => {
    expect(outlookRest("Llegarías con fitness ~90 y forma ~+37: demasiado descansado.")).toBe("Demasiado descansado.");
    expect(outlookRest("Aún no hay plan hasta ese día.")).toBe("Aún no hay plan hasta ese día.");
  });
});

describe("lapBars", () => {
  const lap = (durationS: number, avgSpeed: number, avgPower: number | null = null) => ({ durationS, avgSpeed, avgPower });
  it("en carrera va por velocidad y las series destacan", () => {
    const r = lapBars([lap(600, 3), lap(60, 4.7), lap(60, 2.5), lap(60, 4.7), lap(600, 3)] as never, "run")!;
    expect(r.byPower).toBe(false);
    expect(r.bars.map((b) => b.easy)).toEqual([true, false, true, false, true]);
    expect(r.bars[1]!.height).toBe(1);
    expect(Math.min(...r.bars.map((b) => b.height))).toBeGreaterThan(0);
  });
  it("sin series no hay vueltas suaves, y con una sola no hay nada que comparar", () => {
    expect(lapBars([lap(300, 3), lap(300, 3.05)] as never, "run")!.bars.every((b) => !b.easy)).toBe(true);
    expect(lapBars([lap(300, 3)] as never, "run")).toBeNull();
  });
});
