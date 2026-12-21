import { describe, expect, it } from "vitest";
import { bridgeHr, hrSummary, hrZoneAt, hrZones, liveFromPlan, liveToResult, parseHeartRate, recordHr, strengthDone, updateLiveSet, withSetHr, type StrengthResult, type StrengthWorkout } from "../src/index.js";

describe("Pulsómetro", () => {
  it("lee el pulso en 8 y 16 bits y descarta lo que no es una lectura", () => {
    expect(parseHeartRate([0x00, 72])).toBe(72);
    expect(parseHeartRate([0x10, 144, 0x20, 0x03])).toBe(144);
    expect(parseHeartRate([0x01, 0x90, 0x00])).toBe(144);
    expect(parseHeartRate([0x06, 80])).toBe(80);
    // Sin contacto con la piel, a cero o cortado.
    expect(parseHeartRate([0x04, 80])).toBeNull();
    expect(parseHeartRate([0x00, 0])).toBeNull();
    expect(parseHeartRate([0x01, 80])).toBeNull();
    expect(parseHeartRate([])).toBeNull();
  });

  it("da la zona de FC del atleta y dónde cae dentro de ella", () => {
    expect(hrZones("strength", {})).toBeNull();
    const zones = [
      { name: "Z1", min: null, max: 120 },
      { name: "Z2", min: 120, max: 140 },
      { name: "Z3", min: 140, max: null },
    ];
    expect(hrZoneAt(zones, 130)).toEqual({ index: 1, name: "Z2", fraction: 0.5 });
    expect(hrZoneAt(zones, 140)).toMatchObject({ index: 2, fraction: 0 });
    expect(hrZoneAt(zones, 60)).toMatchObject({ index: 0, fraction: 0 });
    expect(hrZoneAt(zones, 230)).toMatchObject({ index: 2, fraction: 1 });
    expect(hrZones("strength", { lthr: 160 })!.length).toBeGreaterThan(3);
  });

  it("apunta por segundos y solo une huecos de hasta 3 s", () => {
    const s: (number | null)[] = [];
    recordHr(s, 0.4, 90);
    recordHr(s, 2.1, 92);
    recordHr(s, 9, 100);
    expect(s).toEqual([90, null, 92, null, null, null, null, null, null, 100]);
    expect(bridgeHr(s)).toEqual([90, 90, 92, null, null, null, null, null, null, 100]);
    expect(hrSummary(s)).toEqual({ avg: 94, max: 100, coverage: 0.3 });
    expect(hrSummary([null, 0])).toBeNull();
  });

  it("saca la FC máxima de cada serie sin arrastrar el pico de la anterior", () => {
    const samples = Array.from({ length: 200 }, (_, i) => (i >= 40 && i <= 60 ? 150 : i >= 130 && i <= 150 ? 140 : 100));
    const base = { blockIdx: 0, exIdx: 0 };
    const result: StrengthResult = {
      startedAt: "2026-12-21T10:00:00.000Z",
      finishedAt: "2026-12-21T10:04:00.000Z",
      durationS: 200,
      sets: [
        { ...base, setIdx: 0, done: true, atS: 50 },
        { ...base, setIdx: 1, done: true, atS: 145 },
        { ...base, setIdx: 2, done: false },
      ],
    };
    expect(withSetHr(result, samples).sets.map((s) => s.maxHr)).toEqual([150, 140, undefined]);
    // Sin pulso en ese rato, la serie no lleva FC.
    expect(withSetHr(result, samples.map((v, i) => (i > 70 ? null : v))).sets.map((s) => s.maxHr)).toEqual([150, undefined, undefined]);
  });

  it("lleva el momento de cada serie a lo hecho y su FC al análisis", () => {
    const plan: StrengthWorkout = { blocks: [{ type: "single", exercises: [{ exerciseId: "x", sets: [{ setType: "working", reps: 5 }] }] }] };
    const live = updateLiveSet(liveFromPlan(plan), { b: 0, e: 0, s: 0 }, { done: true, atS: 30 });
    const r = liveToResult(live, { startedAt: "2026-12-21T10:00:00.000Z", finishedAt: "2026-12-21T10:01:00.000Z", durationS: 60 });
    expect(r.sets[0]!.atS).toBe(30);
    expect(strengthDone(plan, withSetHr(r, Array(60).fill(120))).exercises[0]!.sets[0]!.maxHr).toBe(120);
  });
});
