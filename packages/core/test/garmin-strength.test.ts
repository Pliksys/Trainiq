import { describe, expect, it } from "vitest";
import { GarminExercise, isGarminExercise, searchGarminExercises, toGarminStrengthWorkout } from "../src/garmin-strength.js";
import type { StrengthWorkout } from "../src/strength.js";

type Step = Record<string, any>;
const stepsOf = (g: Record<string, unknown>) => (g.workoutSegments as { workoutSteps: Step[] }[])[0]!.workoutSteps;

describe("Fuerza para Garmin", () => {
  it("valida el catálogo de Garmin", () => {
    expect(isGarminExercise("SQUAT", "BARBELL_BACK_SQUAT")).toBe(true);
    expect(isGarminExercise("WARM_UP", "")).toBe(true);
    expect(isGarminExercise("SQUAT", "INVENTADO")).toBe(false);
    expect(GarminExercise.safeParse({ category: "WARM_UP", name: "STRETCH_90_90" }).success).toBe(true);
    expect(GarminExercise.safeParse({ category: "SQUAT", name: "NOPE" }).success).toBe(false);
    expect(searchGarminExercises("hip flexor").map((e) => e.name)).toContain("STRETCH_LUNGING_HIP_FLEXOR");
  });

  it("convierte series iguales en repeticiones con peso y descanso", () => {
    const strength: StrengthWorkout = {
      blocks: [
        {
          type: "single",
          exercises: [
            {
              exerciseId: "back-squat",
              name: "Sentadilla",
              sets: [
                { setType: "warmup", reps: 8, load: { type: "kg", value: 40 }, restS: 60 },
                { setType: "working", reps: 5, load: { type: "kg", value: 80 }, restS: 120 },
                { setType: "working", reps: 5, load: { type: "kg", value: 80 }, restS: 120 },
                { setType: "working", reps: 5, load: { type: "kg", value: 80 }, restS: 120 },
              ],
            },
          ],
        },
        { type: "single", exercises: [{ exerciseId: "u-propio", name: "Inversión de tobillo", perSide: true, sets: [{ setType: "working", durationS: 45 }] }] },
      ],
    };
    const g = toGarminStrengthWorkout(
      { title: "Fuerza A", strength },
      { "back-squat": { category: "squat", garmin: { category: "SQUAT", name: "BARBELL_BACK_SQUAT" } }, "u-propio": { category: "mobility" } },
    );
    expect(g.sportType).toMatchObject({ sportTypeId: 5, sportTypeKey: "strength_training" });
    const steps = stepsOf(g);
    expect(steps[0]).toMatchObject({
      stepOrder: 1,
      stepType: { stepTypeKey: "warmup" },
      endCondition: { conditionTypeKey: "reps" },
      endConditionValue: 8,
      category: "SQUAT",
      exerciseName: "BARBELL_BACK_SQUAT",
      weightValue: 40,
      weightUnit: { unitKey: "kilogram" },
    });
    expect(steps[1]).toMatchObject({ stepType: { stepTypeKey: "rest" }, endConditionValue: 60 });
    const rep = steps[2]!;
    expect(rep).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 3 });
    expect(rep.workoutSteps.map((s: Step) => s.stepType.stepTypeKey)).toEqual(["interval", "rest"]);
    expect(rep.workoutSteps[0]).toMatchObject({ endConditionValue: 5, weightValue: 80 });
    // Ejercicio propio sin equivalente: la categoría de movilidad y el nombre en la nota.
    expect(steps[3]).toMatchObject({ category: "WARM_UP", exerciseName: "", endCondition: { conditionTypeKey: "time" }, endConditionValue: 45 });
    expect(steps[3]!.description).toBe("Inversión de tobillo · por lado");
    // Sin descanso tras la última serie (sin restS: hasta pulsar vuelta, salvo al final).
    expect(steps).toHaveLength(4);
  });

  it("superserie con rondas iguales en un grupo y descanso entre rondas", () => {
    const strength: StrengthWorkout = {
      blocks: [
        {
          type: "superset",
          restBetweenRoundsS: 90,
          exercises: [
            { exerciseId: "face-pull", sets: [{ setType: "working", reps: 15, rpe: 5 }, { setType: "working", reps: 15, rpe: 5 }] },
            { exerciseId: "glute-bridge", sets: [{ setType: "working", reps: 12, load: { type: "bodyweight" } }] },
          ],
        },
      ],
    };
    const g = toGarminStrengthWorkout({ title: "Gym B", strength }, { "face-pull": { category: "pull", garmin: { category: "ROW", name: "FACE_PULL" } }, "glute-bridge": { category: "hinge" } });
    const [group] = stepsOf(g);
    expect(group).toMatchObject({ type: "RepeatGroupDTO", numberOfIterations: 2, skipLastRestStep: true });
    expect(group!.workoutSteps.map((s: Step) => [s.category ?? "rest", s.endConditionValue])).toEqual([
      ["ROW", 15],
      ["DEADLIFT", 12],
      ["rest", 90],
    ]);
    expect(group!.workoutSteps[0].description).toContain("RPE 5");
    expect(group!.workoutSteps[1].weightValue).toBeUndefined();
  });
});

describe("Fuerza hecha con el reloj", () => {
  it("empareja las series del reloj con los pasos en orden y deja sin hacer las que faltan", async () => {
    const { strengthResultFromWatch } = await import("../src/strength.js");
    const strength: StrengthWorkout = {
      blocks: [{ type: "superset", exercises: [{ exerciseId: "a", sets: [{ setType: "working", reps: 12 }] }, { exerciseId: "b", sets: [{ setType: "working", durationS: 30 }] }], rounds: 2 }],
    };
    const r = strengthResultFromWatch(strength, [{ reps: 11, weightKg: null, durationS: 40 }, { reps: null, weightKg: null, durationS: 31.4 }, { reps: 12, weightKg: 10, durationS: 38 }], new Date("2026-12-17T12:00:00Z"), 600)!;
    expect(r.durationS).toBe(600);
    expect(r.finishedAt).toBe("2026-12-17T12:10:00.000Z");
    expect(r.sets).toEqual([
      { blockIdx: 0, exIdx: 0, setIdx: 0, done: true, reps: 11, loadKg: null, durationS: null },
      { blockIdx: 0, exIdx: 1, setIdx: 0, done: true, reps: null, loadKg: null, durationS: 31 },
      { blockIdx: 0, exIdx: 0, setIdx: 1, done: true, reps: 12, loadKg: 10, durationS: null },
      { blockIdx: 0, exIdx: 1, setIdx: 1, done: false },
    ]);
    expect(strengthResultFromWatch(strength, [], new Date(), 1)).toBeNull();
  });
});
