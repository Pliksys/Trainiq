import { describe, expect, it } from "vitest";
import { stepCompliance, type WorkoutStructure } from "../src/index.js";

const athlete = { ftp: 250 };
const structure = {
  primaryMetric: "power",
  items: [
    { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.6 } },
    {
      type: "repeat",
      count: 2,
      steps: [
        { type: "step", kind: "active", duration: { type: "time", seconds: 300 }, target: { metric: "power", unit: "pct_ftp", low: 1.0, high: 1.05 } },
        { type: "step", kind: "recovery", duration: { type: "time", seconds: 120 } },
      ],
    },
  ],
} as WorkoutStructure;

/** Serie a 1 Hz con la potencia de cada tramo. */
function streams(parts: [number, number][]) {
  const t: number[] = [];
  const power: number[] = [];
  let s = 0;
  for (const [dur, w] of parts) for (let i = 0; i < dur; i++) (t.push(s++), power.push(w));
  return { t, power };
}

const lap = (startOffsetS: number, durationS: number, avgPower: number) => ({ startOffsetS, durationS, distanceM: null, avgHr: null, avgPower, avgSpeed: null });

describe("cumplimiento por pasos", () => {
  it("empareja con las vueltas y mide el tiempo en objetivo", () => {
    const s = streams([[600, 140], [300, 255], [120, 120], [200, 230], [120, 120]]);
    const laps = [lap(0, 600, 140), lap(600, 300, 255), lap(900, 120, 120), lap(1020, 200, 230), lap(1220, 120, 120), lap(1340, 5, 100)];
    const r = stepCompliance(structure, "bike", athlete, { durationS: 1345, laps }, s)!;
    expect(r.method).toBe("laps");
    expect(r.steps).toHaveLength(5);
    expect(r.steps[1]).toMatchObject({ rep: "1/2", amountPct: 100, inTargetPct: 100, color: "green" });
    expect(r.steps[1]!.planned.targetLabel).toBe("250–263 W");
    // 2.º bloque: 200 de 300 s y por debajo (230 W < 242,5): naranja.
    expect(r.steps[3]).toMatchObject({ amountPct: 67, inTargetPct: 0, color: "orange" });
    expect(r.score).toBe(75);
  });

  it("sin vueltas que cuadren, va por tiempo y cuenta lo que faltó", () => {
    const s = streams([[600, 150], [300, 252], [120, 110]]);
    const r = stepCompliance(structure, "bike", athlete, { durationS: 1020, laps: [] }, s)!;
    expect(r.method).toBe("time");
    expect(r.steps).toHaveLength(3);
    expect(r.missing).toBe(2);
    expect(r.steps[0]!.color).toBe("green");
  });

  it("sin pasos no hay nada que comparar", () => {
    expect(stepCompliance(null, "bike", athlete, { durationS: 100 }, null)).toBeNull();
  });
});
