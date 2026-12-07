import { describe, expect, it } from "vitest";
import { toGarminWorkout } from "../src/garmin-workout.js";
import type { WorkoutStructure } from "../src/structure.js";

const athlete = { ftp: 240, thresholdPace: 252, lthr: 170, maxHr: 186, css: 100 };

describe("Entreno para Garmin", () => {
  it("convierte carrera con repeticiones y ritmo relativo al umbral", () => {
    const structure: WorkoutStructure = {
      primaryMetric: "pace",
      items: [
        { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "heart_rate", unit: "pct_lthr", low: 0.7, high: 0.8 } },
        {
          type: "repeat",
          count: 4,
          steps: [
            { type: "step", kind: "active", duration: { type: "time", seconds: 300 }, target: { metric: "pace", unit: "pct_threshold_pace", low: 1.0, high: 1.05 } },
            { type: "step", kind: "recovery", duration: { type: "time", seconds: 120 }, target: { metric: "rpe", unit: "rpe", low: 3, high: 3 } },
          ],
        },
        { type: "step", kind: "cooldown", duration: { type: "open" } },
      ],
    };
    const g = toGarminWorkout({ title: "Calidad 4 × 5'", sport: "run", structure, plannedDurationS: 2280 }, athlete);
    expect(g.sportType).toMatchObject({ sportTypeId: 1, sportTypeKey: "running" });
    const steps = (g.workoutSegments as { workoutSteps: Record<string, any>[] }[])[0]!.workoutSteps;
    expect(steps.map((s) => s.stepOrder)).toEqual([1, 2, 5]);
    expect(steps[0]).toMatchObject({ stepType: { stepTypeKey: "warmup" }, endConditionValue: 600, targetType: { workoutTargetTypeKey: "heart.rate.zone" }, targetValueOne: 119, targetValueTwo: 136 });
    const rep = steps[1]!;
    expect(rep).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 4, endConditionValue: 4 });
    const [fast, rec] = rep.workoutSteps;
    // Umbral 4:12/km = 3.968 m/s; 100-105 % de la velocidad → 3.9683-4.1667 m/s.
    expect(fast).toMatchObject({ stepOrder: 3, targetType: { workoutTargetTypeKey: "pace.zone" }, targetValueOne: 3.9683, targetValueTwo: 4.1667 });
    expect(rec).toMatchObject({ stepOrder: 4, targetType: { workoutTargetTypeKey: "no.target" }, description: "RPE 3" });
    expect(steps[2]).toMatchObject({ endCondition: { conditionTypeKey: "lap.button" }, stepType: { stepTypeKey: "cooldown" } });
  });

  it("convierte bici por % de FTP con cadencia y natación con piscina", () => {
    const bike = toGarminWorkout(
      {
        title: "Sweet spot",
        sport: "bike",
        structure: {
          primaryMetric: "power",
          items: [
            {
              type: "step",
              kind: "active",
              duration: { type: "time", seconds: 1200 },
              target: { metric: "power", unit: "pct_ftp", low: 0.88, high: 0.93 },
              secondaryTarget: { metric: "cadence", unit: "rpm", low: 85, high: 95 },
            },
          ],
        },
      },
      athlete,
    );
    const s = (bike.workoutSegments as { workoutSteps: Record<string, any>[] }[])[0]!.workoutSteps[0]!;
    expect(s).toMatchObject({ targetType: { workoutTargetTypeKey: "power.zone" }, targetValueOne: 211, targetValueTwo: 223, secondaryTargetType: { workoutTargetTypeKey: "cadence" }, secondaryTargetValueOne: 85 });

    const swim = toGarminWorkout(
      { title: "Series", sport: "swim", structure: { primaryMetric: "pace", items: [{ type: "step", kind: "active", duration: { type: "distance", meters: 100 }, target: { metric: "pace", unit: "pace", low: 95, high: 100 } }] } },
      athlete,
    );
    expect(swim).toMatchObject({ sportType: { sportTypeKey: "swimming" }, poolLength: 25 });
    const ss = (swim.workoutSegments as { workoutSteps: Record<string, any>[] }[])[0]!.workoutSteps[0]!;
    expect(ss).toMatchObject({ endCondition: { conditionTypeKey: "distance" }, endConditionValue: 100, targetValueOne: 1, targetValueTwo: 1.0526 });
  });

  it("sin umbral, el paso va sin objetivo", () => {
    const g = toGarminWorkout(
      { title: "Rodillo", sport: "bike", structure: { primaryMetric: "power", items: [{ type: "step", kind: "active", duration: { type: "time", seconds: 60 }, target: { metric: "power", unit: "pct_ftp", low: 0.9, high: 0.9 } }] } },
      {},
    );
    expect((g.workoutSegments as { workoutSteps: Record<string, any>[] }[])[0]!.workoutSteps[0]).toMatchObject({ targetType: { workoutTargetTypeKey: "no.target" } });
    expect(() => toGarminWorkout({ title: "x", sport: "strength", structure: { primaryMetric: "rpe", items: [] } }, {})).toThrow();
  });

  it("las zonas abiertas van con extremos, no con un ritmo único", () => {
    const g = toGarminWorkout(
      {
        title: "Zonas",
        sport: "run",
        structure: {
          primaryMetric: "pace",
          items: [
            { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "pace", unit: "zone", low: 1, high: 1 } },
            { type: "step", kind: "active", duration: { type: "time", seconds: 60 }, target: { metric: "pace", unit: "zone", low: 99, high: 99 } },
            { type: "step", kind: "active", duration: { type: "time", seconds: 600 }, target: { metric: "pace", unit: "zone", low: 2, high: 2 } },
          ],
        },
      },
      athlete,
    );
    const [z1, top, z2] = (g.workoutSegments as { workoutSteps: Record<string, any>[] }[])[0]!.workoutSteps;
    // Zona 1: desde ~59:59/km hasta su límite rápido.
    expect(z1!.targetValueOne).toBeLessThan(0.3);
    expect(z1!.targetValueTwo).toBeGreaterThan(2);
    // Última zona: abierta por arriba.
    expect(top!.targetValueTwo).toBe(10);
    expect(top!.targetValueOne).toBeGreaterThan(4);
    // Zona intermedia: dos límites distintos.
    expect(z2!.targetValueTwo).toBeGreaterThan(z2!.targetValueOne);
  });
});
