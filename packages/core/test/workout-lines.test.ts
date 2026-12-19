import { describe, expect, it } from "vitest";
import { workoutContentLines, type WorkoutStructure } from "../src/index.js";

describe("workoutContentLines", () => {
  it("pasa los pasos y las repeticiones a texto", () => {
    const structure = {
      items: [
        { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.7 } },
        {
          type: "repeat",
          count: 4,
          steps: [
            { type: "step", kind: "active", duration: { type: "time", seconds: 300 }, target: { metric: "power", unit: "pct_ftp", low: 1.0, high: 1.0 } },
            { type: "step", kind: "recovery", duration: { type: "time", seconds: 180 } },
          ],
        },
      ],
    } as WorkoutStructure;
    const lines = workoutContentLines({ sport: "bike", structure });
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^4 × \(.+ \+ .+\)$/);
  });

  it("sin estructura ni fuerza no devuelve nada", () => {
    expect(workoutContentLines({ sport: "run" })).toEqual([]);
  });
});
