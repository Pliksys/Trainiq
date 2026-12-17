import { describe, expect, it } from "vitest";
import { isGarminExercise } from "@trainiq/core";
import { SEED_EXERCISES } from "../src/data/exercises.js";
import { GARMIN_BY_EXERCISE } from "../src/data/exercisesGarmin.js";

describe("Ejercicios de Garmin del catálogo", () => {
  it("son pares válidos de Garmin y de ejercicios que existen", () => {
    const ids = new Set(SEED_EXERCISES.map((e) => e.id));
    for (const [id, g] of Object.entries(GARMIN_BY_EXERCISE)) {
      expect(ids.has(id), id).toBe(true);
      expect(isGarminExercise(g.category, g.name), `${id}: ${g.category}/${g.name}`).toBe(true);
    }
  });
});
