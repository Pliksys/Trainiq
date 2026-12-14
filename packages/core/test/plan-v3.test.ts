import { describe, expect, it } from "vitest";
import { blockArchiveName, insertLogEntry, planRemovalsFromAi, planWorkoutsFromAi, requestedSports, strengthFromAi } from "../src/plan.js";

describe("Planificar: fuerza, cambios y cerebro", () => {
  const ex = new Map([["goblet-squat", "Sentadilla goblet"], ["plank", "Plancha"]]);

  it("la fuerza va con el constructor y solo con ejercicios que existen (0 y -1 = no aplica)", () => {
    const s = strengthFromAi(
      {
        blocks: [
          {
            type: "superset",
            name: "A",
            exercises: [
              { exerciseId: "goblet-squat", notes: "", sets: [{ reps: 8, durationS: 0, loadKg: 20, rir: -1, restS: 0 }] },
              { exerciseId: "plank", notes: "", sets: [{ reps: 0, durationS: 40, loadKg: 0, rir: 2, restS: 60 }] },
              { exerciseId: "inventado", notes: "", sets: [{ reps: 5, durationS: 0, loadKg: 0, rir: -1, restS: 0 }] },
            ],
          },
          { type: "single", name: "", exercises: [{ exerciseId: "plank", notes: "", sets: [{ reps: 0, durationS: 0, loadKg: 0, rir: -1, restS: 0 }] }] },
        ],
      },
      ex,
    )!;
    expect(s.blocks).toHaveLength(1);
    expect(s.blocks[0]).toMatchObject({ type: "superset", name: "A" });
    expect(s.blocks[0]!.exercises[0]!.sets[0]).toEqual({ setType: "working", reps: 8, load: { type: "kg", value: 20 } });
    expect(s.blocks[0]!.exercises[1]!.sets[0]).toEqual({ setType: "working", durationS: 40, load: { type: "rir", value: 2 }, restS: 60 });
    expect(strengthFromAi({ blocks: [] }, ex)).toBeNull();
  });

  it("sustituir y quitar solo lo que existe; movilidad como fuerza", () => {
    const existing = new Map([
      ["a", { date: "2026-12-15", sport: "run" as const, title: "Calidad" }],
      ["b", { date: "2026-12-19", sport: "bike" as const, title: "Grupeta" }],
    ]);
    const raw = {
      title: "t",
      summary: "s",
      removals: [{ workoutId: "a", reason: "x" }, { workoutId: "b", reason: "descanso" }, { workoutId: "zz", reason: "" }],
      workouts: [
        { date: "2026-12-15", sport: "run", title: "Rodaje", description: "", durationMin: 40, distanceKm: 0, tss: 30, primaryMetric: null, items: [], strength: { blocks: [] }, replacesId: "a" },
        { date: "2026-12-16", sport: "mobility", title: "Movilidad", description: "", durationMin: 12, distanceKm: 0, tss: 5, primaryMetric: null, items: [], strength: { blocks: [{ type: "single", name: "", exercises: [{ exerciseId: "plank", notes: "", sets: [{ reps: 0, durationS: 30, loadKg: 0, rir: -1, restS: 0 }] }] }] }, replacesId: "" },
      ],
    };
    const ws = planWorkoutsFromAi(raw, "2026-12-14", "2026-12-20", { exercises: ex, existing });
    expect(ws[0]!.replaces).toEqual({ id: "a", title: "Calidad" });
    expect(ws[1]).toMatchObject({ sport: "strength", replaces: null, structure: null });
    expect(ws[1]!.strength!.blocks).toHaveLength(1);
    expect(planRemovalsFromAi(raw, existing, new Set(["a"])).map((r) => r.workoutId)).toEqual(["b"]);
  });

  it("deportes: fuerza y movilidad por defecto y lo antiguo traducido", () => {
    expect(requestedSports({}, "runner")).toEqual(["run", "strength", "mobility"]);
    expect(requestedSports({ sports: ["run", "bike"], includeStrength: false }, null)).toEqual(["run", "bike"]);
    expect(requestedSports({ sports: ["run"], includeStrength: true }, null)).toEqual(["run", "strength", "mobility"]);
  });

  it("log arriba del todo y nombre del bloque archivado", () => {
    const log = "# Log\n\nIntro.\n\n## [2026-12-07] planificación | Semana 2026-S50\n\n- algo\n";
    expect(insertLogEntry(log, "## [2026-12-14] planificación | Semana 2026-S51\n\n- nuevo")).toBe(
      "# Log\n\nIntro.\n\n## [2026-12-14] planificación | Semana 2026-S51\n\n- nuevo\n\n## [2026-12-07] planificación | Semana 2026-S50\n\n- algo\n",
    );
    expect(insertLogEntry("# Log\n", "## [x] y")).toBe("# Log\n\n## [x] y\n");
    expect(blockArchiveName("2026-S50", "Ruta 091 Elche, sin Gym A")).toBe("2026-S50_ruta_091_elche_sin_gym_a.md");
    expect(blockArchiveName("2026-S50", "")).toBe("2026-S50_bloque.md");
  });
});
