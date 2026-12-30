import { describe, expect, it } from "vitest";
import { blockArchiveName, insertLogEntry, parseSets, planRemovalsFromAi, planWorkoutsFromAi, requestedSports, strengthFromAi } from "../src/plan.js";

describe("Planificar: fuerza, cambios y cerebro", () => {
  const ex = new Map([["goblet-squat", "Sentadilla goblet"], ["plank", "Plancha"]]);

  it("la fuerza va con el constructor y solo con ejercicios que existen", () => {
    const s = strengthFromAi(
      [
        { exerciseId: "goblet-squat", sets: "3x8 @20kg desc90", notes: "", group: "A" },
        { exerciseId: "plank", sets: "2x40s rir2", notes: "Abdomen", group: "A" },
        { exerciseId: "inventado", sets: "3x5", notes: "", group: "" },
        { exerciseId: "plank", sets: "nada", notes: "", group: "" },
        { exerciseId: "goblet-squat", sets: "10@16kg, 10@16kg, 8@18kg", notes: "", group: "" },
      ],
      ex,
    )!;
    expect(s.blocks.map((b) => b.type)).toEqual(["superset", "single"]);
    expect(s.blocks[0]!.exercises[0]!.sets).toHaveLength(3);
    expect(s.blocks[0]!.exercises[0]!.sets[0]).toEqual({ setType: "working", reps: 8, load: { type: "kg", value: 20 }, restS: 90 });
    expect(s.blocks[0]!.exercises[1]).toMatchObject({ name: "Plancha", notes: "Abdomen", sets: [{ durationS: 40, load: { type: "rir", value: 2 } }, { durationS: 40 }] });
    expect(s.blocks[1]!.exercises[0]!.sets.map((x) => [x.reps, x.load])).toEqual([
      [10, { type: "kg", value: 16 }],
      [10, { type: "kg", value: 16 }],
      [8, { type: "kg", value: 18 }],
    ]);
    expect(strengthFromAi([], ex)).toBeNull();
    expect(parseSets("2x30\"")).toEqual([{ setType: "working", durationS: 30 }, { setType: "working", durationS: 30 }]);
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
        { date: "2026-12-15", sport: "run", title: "Rodaje", description: "", durationMin: 40, distanceKm: 0, tss: 30, primaryMetric: null, items: [], exercises: [], replacesId: "a" },
        { date: "2026-12-16", sport: "mobility", title: "Movilidad", description: "", durationMin: 12, distanceKm: 0, tss: 5, primaryMetric: null, items: [], exercises: [{ exerciseId: "plank", sets: "1x30s", notes: "", group: "" }], replacesId: "" },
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

  describe("entrada en log.md con la plantilla en un bloque de código", () => {
    const head = "# Log\n\nRegistro. Formato de entrada:\n\n";
    const template = (mark = "```", date = "YYYY-MM-DD") => `${mark}markdown\n## [${date}] tipo | Título\n- Acción:\n${mark}\n`;
    const old = "## [2026-12-26] análisis | Viejo\n- a\n\n## [2026-12-20] revisión | Más viejo\n- b\n";
    const entry = "## [2026-12-28] planificación | Semana 2026-S53\n\n- nuevo";

    it.each(["```", "~~~", "````"])("va antes de la primera entrada y no toca la plantilla (%s)", (mark) => {
      expect(insertLogEntry(`${head}${template(mark)}\n${old}`, entry)).toBe(`${head}${template(mark)}\n${entry}\n\n${old}`);
    });

    it("ignora un ejemplo con fecha real y las marcas de otro tipo dentro del bloque", () => {
      const t = "~~~markdown\n```\n## [2026-01-01] tipo | Título\n```\n## [2026-01-02] otro\n~~~\n";
      expect(insertLogEntry(`${head}${t}\n${old}`, entry)).toBe(`${head}${t}\n${entry}\n\n${old}`);
      expect(insertLogEntry(`${head}${template("```", "2026-01-01")}\n${old}`, entry)).toBe(
        `${head}${template("```", "2026-01-01")}\n${entry}\n\n${old}`,
      );
    });

    it("sin plantilla, antes de la primera entrada, con una línea en blanco a cada lado", () => {
      expect(insertLogEntry(`# Log\n${old}`, entry)).toBe(`# Log\n\n${entry}\n\n${old}`);
      expect(insertLogEntry(old, entry)).toBe(`${entry}\n\n${old}`);
    });

    it("sin entradas: detrás de la plantilla, de la cabecera o al final", () => {
      expect(insertLogEntry(`${head}${template()}`, entry)).toBe(`${head}${template()}\n${entry}\n`);
      expect(insertLogEntry(`${head}${template()}\n## Notas\n\nx\n`, entry)).toBe(`${head}${template()}\n${entry}\n\n## Notas\n\nx\n`);
      expect(insertLogEntry("# Log\n\nIntro.\n\n## Notas\n", entry)).toBe(`# Log\n\nIntro.\n\n${entry}\n\n## Notas\n`);
      expect(insertLogEntry("Texto suelto", entry)).toBe(`Texto suelto\n\n${entry}\n`);
    });

    it("archivo vacío o inexistente: lo crea", () => {
      for (const log of [null, "", "\n"]) expect(insertLogEntry(log, entry)).toBe(`# Log\n\n${entry}\n`);
    });

    it("CRLF: mismo resultado, con los mismos finales de línea", () => {
      const crlf = (s: string) => s.replace(/\n/g, "\r\n");
      for (const log of [`${head}${template()}\n${old}`, `${head}${template()}`]) {
        expect(insertLogEntry(crlf(log), entry)).toBe(crlf(insertLogEntry(log, entry)));
      }
    });
  });
});
