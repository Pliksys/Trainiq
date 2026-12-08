import { describe, expect, it } from "vitest";
import { analyzeActivity, decoupling, elevationChange, workKj } from "../src/index.js";

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("análisis de actividad", () => {
  it("integra el trabajo en kJ", () => {
    expect(workKj(range(1000), range(1000).map(() => 250))).toBe(250);
    expect(workKj(range(10), undefined)).toBeNull();
  });

  it("desacople: el pulso sube en la segunda mitad con la misma potencia", () => {
    const t = range(600);
    const power = t.map(() => 250);
    const hr = t.map((i) => (i < 300 ? 140 : 147));
    expect(decoupling(t, power, hr)).toBeCloseTo(4.76, 1);
    expect(decoupling(t, power, t.map(() => 140))).toBe(0);
  });

  it("desnivel con histéresis (sin sumar el ruido)", () => {
    expect(elevationChange([10, 10.5, 10, 10.5, 14, 20, 18, 12])).toEqual({ gain: 10, loss: 8 });
  });

  it("resumen como TrainingPeaks", () => {
    const t = range(3600);
    const a = analyzeActivity(
      { sport: "run", durationS: 3600, movingTimeS: 3600, distanceM: 12000, avgPower: 258, normalizedPower: 269, avgHr: 148, maxHr: 165, elevationGainM: 37 },
      { t, power: t.map(() => 258), hr: t.map(() => 148), speed: t.map(() => 3.33), temperature: t.map((i) => (i < 1800 ? 17 : 21)) },
      77,
    );
    expect(a.variabilityIndex).toBe(1.04);
    expect(a.efficiencyFactor).toBe(1.82);
    expect(a.wattsPerKg).toBe(3.35);
    expect(a.vam).toBe(37);
    expect(a.workKj).toBe(929);
    expect(a.decouplingBasis).toBe("power");
    expect(a.speed?.avg).toBeCloseTo(3.333, 3);
    expect(a.temperature).toEqual({ min: 17, avg: 19, max: 21 });
    expect(a.hr?.max).toBe(165);
    // Cadencia de carrera por pierna → pasos/min.
    expect(a.cadence).toBeNull();
    const c = analyzeActivity({ sport: "run", durationS: 60, avgCadence: 88 }, { t: range(3), cadence: [84, 88, 92] });
    expect(c.cadence).toEqual({ min: 168, avg: 176, max: 184 });
    expect(analyzeActivity({ sport: "run", durationS: 60, avgCadence: 176 }, { t: range(2), cadence: [170, 182] }).cadence?.max).toBe(182);
    expect(analyzeActivity({ sport: "bike", durationS: 60, avgCadence: 88 }, { t: range(2), cadence: [80, 96] }).cadence?.avg).toBe(88);
  });

  it("sin series: lo que haya en el resumen", () => {
    const a = analyzeActivity({ sport: "bike", durationS: 3600, avgPower: 200 }, null, null);
    expect(a.workKj).toBe(720);
    expect(a.wattsPerKg).toBeNull();
    expect(a.power).toBeNull();
  });
});
