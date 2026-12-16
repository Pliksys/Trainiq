import { describe, expect, it } from "vitest";
import {
  bodyPaths,
  describeDoneSet,
  entryDefaults,
  exerciseBests,
  exerciseHistory,
  muscleDistribution,
  repRangeDistribution,
  strengthDone,
  strengthRecords,
  summarizeStrength,
  type StrengthWorkout,
} from "../src/index.js";

const w: StrengthWorkout = {
  blocks: [
    {
      type: "single",
      exercises: [
        {
          exerciseId: "bulgara",
          name: "Sentadilla búlgara",
          perDumbbell: true,
          perSide: true,
          sets: [
            { setType: "working", reps: 8, load: { type: "kg", value: 20 } },
            { setType: "working", reps: 8, load: { type: "kg", value: 20 } },
          ],
        },
      ],
    },
    {
      type: "single",
      exercises: [
        {
          exerciseId: "banca",
          name: "Press de banca",
          sets: [
            { setType: "warmup", reps: 10, load: { type: "kg", value: 40 } },
            { setType: "working", reps: 5, load: { type: "kg", value: 80 } },
          ],
        },
      ],
    },
  ],
};

describe("Fuerza: mancuernas, por lado y análisis", () => {
  it("el volumen cuenta las dos mancuernas y los dos lados", () => {
    const s = summarizeStrength(w);
    // 2 × (20 × 8 × 2 × 2) + 40 × 10 + 80 × 5
    expect(s.volumeKg).toBe(1280 + 400 + 400);
    expect(s.totalReps).toBe(8 * 2 * 2 + 15);
  });

  it("sin datos del modo entrenamiento, da por hecho lo planificado", () => {
    const d = strengthDone(w);
    expect(d.source).toBe("planned");
    expect(d.totals).toEqual({ exercises: 2, sets: 4, reps: 47, volumeKg: 2080 });
    expect(describeDoneSet(d.exercises[0]!.sets[0]!, d.exercises[0]!)).toBe("2 × 20 kg × 8/lado");
  });

  it("con datos, solo cuenta las series hechas y sus cargas reales", () => {
    const d = strengthDone(w, {
      startedAt: "2026-12-16T07:00:00.000Z",
      finishedAt: "2026-12-16T07:40:00.000Z",
      durationS: 2400,
      sets: [
        { blockIdx: 0, exIdx: 0, setIdx: 0, done: true, reps: 8, loadKg: 22 },
        { blockIdx: 0, exIdx: 0, setIdx: 1, done: false },
        { blockIdx: 1, exIdx: 0, setIdx: 1, done: true, reps: 6, loadKg: 80 },
      ],
    });
    expect(d.source).toBe("result");
    expect(d.exercises.map((e) => e.sets.length)).toEqual([1, 1]);
    expect(d.totals.volumeKg).toBe(22 * 8 * 4 + 480);
  });

  it("reparte por músculo (secundarios a la mitad) y por rangos de repeticiones", () => {
    const d = strengthDone(w);
    const m = muscleDistribution(
      d.exercises,
      new Map([
        ["bulgara", { primaryMuscles: ["quadriceps", "glutes"] as const, secondaryMuscles: ["hamstrings"] as const }],
        ["banca", { primaryMuscles: ["chest"] as const, secondaryMuscles: ["triceps", "shoulders"] as const }],
      ]),
    );
    expect(m.find((x) => x.muscle === "quadriceps")).toMatchObject({ sets: 2, volumeKg: 1280, level: 3 });
    expect(m.find((x) => x.muscle === "chest")).toMatchObject({ sets: 1, level: 3 });
    expect(m.find((x) => x.muscle === "triceps")).toMatchObject({ sets: 0.5, level: 1 });
    expect(repRangeDistribution(d.exercises).map((r) => r.sets)).toEqual([0, 1, 2, 0]);
  });

  it("récords solo frente a sesiones anteriores", () => {
    const ex = strengthDone(w).exercises[1]!;
    const b = exerciseBests(ex);
    expect(b.weightKg).toBe(80);
    expect(strengthRecords(b, undefined)).toEqual([]);
    expect(strengthRecords(b, { weightKg: 75, e1rmKg: 95, setVolumeKg: 400 }).map((r) => r.kind)).toEqual(["weight"]);
  });

  it("valores por defecto según el catálogo y mapa corporal", () => {
    expect(entryDefaults({ equipment: ["dumbbell", "bench"] })).toEqual({ perDumbbell: true });
    expect(entryDefaults({ equipment: ["dumbbell"], unilateral: true })).toEqual({ perSide: true });
    expect(entryDefaults({ equipment: ["barbell"] })).toEqual({});
    const front = bodyPaths({ chest: 3, triceps: 1 }, "front");
    expect(front.paths.some((p) => p.level === 3)).toBe(true);
    expect(front.paths.some((p) => p.level === "skin")).toBe(true);
    expect(bodyPaths({}, "back", "female").paths.every((p) => p.level !== 3)).toBe(true);
  });
});

describe("Historial de un ejercicio", () => {
  const mk = (id: string, date: string, kg: number, reps: number) => ({
    id,
    date,
    title: "Pierna",
    strength: { blocks: [{ type: "single" as const, exercises: [{ exerciseId: "sq", sets: [{ setType: "working" as const, reps, load: { type: "kg" as const, value: kg } }] }] }] },
  });
  it("ordena las sesiones y guarda el primer récord de cada marca", () => {
    const h = exerciseHistory("sq", [mk("a", "2026-11-01", 90, 8), mk("b", "2026-11-08", 100, 5), mk("c", "2026-11-15", 100, 3), mk("d", "2026-11-20", 0, 0)].slice(0, 3));
    expect(h.sessions.map((s) => s.workoutId)).toEqual(["c", "b", "a"]);
    expect(h.records.weight).toMatchObject({ valueKg: 100, reps: 5, workoutId: "b" });
    expect(h.records.e1rm?.workoutId).toBe("b");
    expect(h.records.maxReps).toMatchObject({ reps: 8, workoutId: "a" });
    expect(exerciseHistory("otro", [mk("a", "2026-11-01", 90, 8)]).sessions).toEqual([]);
  });
});
