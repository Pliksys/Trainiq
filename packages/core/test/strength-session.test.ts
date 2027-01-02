import { describe, expect, it } from "vitest";
import {
  addLiveExercises,
  addLiveSet,
  carriedLoadKg,
  isLivePr,
  liveCounts,
  liveFromPlan,
  liveOrder,
  liveToResult,
  liveVolume,
  mergeLiveBlocks,
  moveLiveBlock,
  nextPending,
  performedStrength,
  removeLiveExercise,
  removeLiveSet,
  splitLiveBlock,
  strengthDone,
  updateLiveSet,
  StrengthResult,
  type StrengthWorkout,
} from "../src/index.js";

const plan: StrengthWorkout = {
  blocks: [
    {
      type: "single",
      exercises: [
        {
          exerciseId: "goblet",
          name: "Sentadilla goblet",
          sets: [
            { setType: "warmup", reps: 10, load: { type: "kg", value: 12 } },
            { setType: "working", reps: 10, load: { type: "kg", value: 20 }, restS: 90 },
          ],
        },
      ],
    },
    {
      type: "superset",
      rounds: 2,
      restBetweenRoundsS: 120,
      exercises: [
        { exerciseId: "bulgara", name: "Búlgara", perDumbbell: true, perSide: true, sets: [{ setType: "working", reps: 8, load: { type: "kg", value: 10 } }] },
        { exerciseId: "plancha", name: "Plancha", sets: [{ setType: "working", durationS: 45 }] },
      ],
    },
  ],
};
const meta = { startedAt: "2026-12-17T16:00:00.000Z", finishedAt: "2026-12-17T16:40:00.000Z", durationS: 2400 };
const pos = (b: number, e: number, s: number) => ({ b, e, s });

describe("sesión de fuerza en curso", () => {
  it("expande las superseries a una serie por ronda y sigue el orden por rondas", () => {
    const s = liveFromPlan(plan);
    expect(s.blocks[1]!.exercises.map((e) => e.sets.length)).toEqual([2, 2]);
    expect(liveOrder(s).map(({ b, e, s }) => `${b}${e}${s}`)).toEqual(["000", "001", "100", "110", "101", "111"]);
    expect(liveOrder(s).map((p) => p.restAfterS)).toEqual([60, 90, 0, 120, 0, 0]);
    expect(liveCounts(s)).toEqual({ done: 0, total: 6 });
  });

  it("sin cambios de estructura guarda los índices del plan (sin workout)", () => {
    let s = liveFromPlan(plan);
    s = updateLiveSet(s, pos(0, 0, 1), { done: true, loadKg: 22 });
    s = updateLiveSet(s, pos(1, 0, 0), { done: true });
    expect(nextPending(s)).toMatchObject({ b: 0, e: 0, s: 0 });
    const r = liveToResult(s, meta);
    expect(r.workout).toBeUndefined();
    expect(StrengthResult.parse(r)).toBeTruthy();
    const d = strengthDone(plan, r);
    expect(d.exercises.map((e) => [e.exerciseId, e.sets.map((x) => x.loadKg)])).toEqual([["goblet", [22]], ["bulgara", [10]]]);
    expect(liveVolume(s)).toBe(22 * 10 + 10 * 8 * 4);
  });

  it("añadir y quitar series y ejercicios guarda la estructura hecha", () => {
    let s = liveFromPlan(plan);
    s = addLiveSet(s, 0, 0);
    expect(s.blocks[0]!.exercises[0]!.sets).toHaveLength(3);
    expect(s.blocks[0]!.exercises[0]!.sets[2]!.set.setType).toBe("working");
    s = removeLiveSet(s, pos(0, 0, 0));
    s = addLiveExercises(s, [{ exerciseId: "gemelo", name: "Gemelo" }], { kind: "end" });
    s = updateLiveSet(s, pos(2, 0, 0), { done: true, reps: 15, loadKg: 40 });
    s = updateLiveSet(s, pos(0, 0, 1), { done: true });
    const r = liveToResult(s, meta);
    expect(StrengthResult.parse(r).workout?.blocks).toHaveLength(3);
    const d = strengthDone(plan, r);
    expect(d.exercises.map((e) => e.exerciseId)).toEqual(["goblet", "gemelo"]);
    expect(d.exercises[1]!.sets[0]).toMatchObject({ reps: 15, loadKg: 40, volumeKg: 600 });
    expect(performedStrength(plan, r).blocks[2]!.exercises[0]!.exerciseId).toBe("gemelo");
    // Quitar el único ejercicio de un bloque quita el bloque; de una superserie, la deshace.
    s = removeLiveExercise(s, 1, 1);
    expect(s.blocks[1]!.type).toBe("single");
    s = removeLiveExercise(s, 2, 0);
    expect(s.blocks).toHaveLength(2);
  });

  it("superserie con otro bloque, unir, separar y mover", () => {
    let s = liveFromPlan(plan);
    s = addLiveExercises(s, [{ exerciseId: "gemelo", name: "Gemelo" }], { kind: "superset", b: 0 });
    expect(s.blocks[0]!.type).toBe("superset");
    expect(s.blocks[0]!.exercises[1]!.sets).toHaveLength(2);
    s = splitLiveBlock(s, 0);
    expect(s.blocks.map((b) => b.exercises.map((e) => e.exerciseId))).toEqual([["goblet"], ["gemelo"], ["bulgara", "plancha"]]);
    s = moveLiveBlock(s, 2, 0);
    expect(s.blocks[0]!.exercises[0]!.exerciseId).toBe("bulgara");
    s = mergeLiveBlocks(s, 2, 1);
    expect(s.blocks.map((b) => b.exercises.map((e) => e.exerciseId))).toEqual([["bulgara", "plancha"], ["goblet", "gemelo"]]);
    s = addLiveExercises(s, [{ exerciseId: "remo", name: "Remo" }], { kind: "after", b: 0 });
    expect(s.blocks[1]!.exercises[0]!.exerciseId).toBe("remo");
    expect(s.blocks[1]!.exercises[0]!.added).toBe(true);
    // Un ejercicio con menos series se salta en las últimas rondas.
    s = removeLiveSet(s, pos(2, 1, 1));
    expect(liveOrder(s).filter((p) => p.b === 2).map(({ e, s }) => `${e}${s}`)).toEqual(["00", "10", "01"]);
    const r = liveToResult(s, meta);
    expect(StrengthResult.parse(r).workout!.blocks[2]!.type).toBe("superset");
  });

  it("propone el peso de la serie anterior ya hecha, sin contar los calentamientos", () => {
    let s = addLiveSet(addLiveSet(liveFromPlan(plan), 0, 0), 0, 0);
    const ex = () => s.blocks[0]!.exercises[0]!;
    s = updateLiveSet(s, { b: 0, e: 0, s: 0 }, { done: true, loadKg: 12 });
    expect(carriedLoadKg(ex(), 1)).toBeNull();
    s = updateLiveSet(s, { b: 0, e: 0, s: 1 }, { loadKg: 62.5 });
    expect(carriedLoadKg(ex(), 2)).toBeNull();
    s = updateLiveSet(s, { b: 0, e: 0, s: 1 }, { done: true });
    expect(carriedLoadKg(ex(), 2)).toBe(62.5);
    expect(carriedLoadKg(ex(), 3)).toBe(62.5);
    expect(carriedLoadKg(ex(), 0)).toBeNull();
  });

  it("detecta récords de peso y de 1RM estimado", () => {
    const set = { set: { setType: "working" as const }, reps: 10, loadKg: 22 };
    expect(isLivePr(set, { weightKg: 20, e1rmKg: 30 })).toBe(true);
    expect(isLivePr(set, { weightKg: 22, e1rmKg: 25 })).toBe(true);
    expect(isLivePr(set, { weightKg: 22, e1rmKg: 40 })).toBe(false);
    expect(isLivePr({ ...set, set: { setType: "warmup" } }, { weightKg: 1 })).toBe(false);
    expect(isLivePr(set, null)).toBe(false);
  });
});
