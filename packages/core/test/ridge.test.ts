import { describe, expect, it } from "vitest";
import { dayLoad, ridge, ridgeArea, ridgeLine } from "../src/index.js";

describe("cordillera de la semana", () => {
  it("separa lo hecho de lo pendiente y no cuenta lo que no se hizo", () => {
    const load = dayLoad({
      workouts: [
        { sport: "run", status: "completed", plannedTss: 80, activity: { tss: 60 } },
        { sport: "strength", status: "planned", plannedTss: 15, activity: null },
        { sport: "swim", status: "missed", plannedTss: 200, activity: null },
      ],
      activities: [{ sport: "bike", tss: 90 }],
    });
    expect(load).toEqual({ done: 150, pending: 15, sport: "bike" });
    expect(dayLoad(undefined)).toEqual({ done: 0, pending: 0, sport: null });
  });

  it("cada cumbre queda en el centro de su día, a la altura de su carga", () => {
    const p = ridge([0, 100, 0, 50], 400, 200, 2.1, 400);
    expect(p[150]![1]).toBeCloseTo(100, 5);
    expect(p[350]![1]).toBeCloseTo(150, 5);
    expect(p.every(([, y]) => y <= 200)).toBe(true);
  });

  it("sin carga no se dibuja la línea del suelo", () => {
    const p = ridge([0, 0], 100, 50);
    expect(ridgeLine(p, 50)).toBe("");
    expect(ridgeArea(p, 50)).toMatch(/^M0\.0 50\.0.*Z$/);
    expect(ridgeLine(ridge([0, 0, 40, 0, 0], 100, 50), 50).match(/M/g)).toHaveLength(1);
  });
});
