import { describe, expect, it } from "vitest";
import { WEIGHING_START, average7, bodyComposition, looksLikeSomeoneElse, parseMiScale, signed1, weighingStep, weighingTimeout, type ScalePacket } from "../src/index.js";

/** Paquete como el de la báscula: peso en kg y banderas de estado. */
const packet = (flags: number, kg: number, z = 0, unit = 0x02) => {
  const w = Math.round(kg * 200);
  return [unit, flags, 0xea, 0x07, 12, 28, 7, 12, 30, z & 255, z >> 8, w & 255, w >> 8];
};
const p = (x: Partial<ScalePacket>): ScalePacket => ({ weightKg: 70, impedance: null, stable: false, removed: false, ...x });

describe("báscula Xiaomi", () => {
  it("lee peso, impedancia y estado", () => {
    expect(parseMiScale(packet(0x04, 40))).toEqual({ weightKg: 40, impedance: null, stable: false, removed: false });
    expect(parseMiScale(packet(0x24, 70))).toEqual({ weightKg: 70, impedance: null, stable: true, removed: false });
    expect(parseMiScale(packet(0x26, 70, 512))).toEqual({ weightKg: 70, impedance: 512, stable: true, removed: false });
    expect(parseMiScale(packet(0xa6, 70, 512))).toMatchObject({ stable: true, removed: true });
  });

  it("convierte libras y jin, y descarta impedancias imposibles y otros paquetes", () => {
    expect(parseMiScale([0x03, 0x24, 0, 0, 0, 0, 0, 0, 0, 0, 0, 15432 & 255, 15432 >> 8])!.weightKg).toBeCloseTo(70, 1);
    expect(parseMiScale([0x02, 0x64, 0, 0, 0, 0, 0, 0, 0, 0, 0, 14000 & 255, 14000 >> 8])!.weightKg).toBe(70);
    expect(parseMiScale(packet(0x26, 70, 0xfffe))!.impedance).toBeNull();
    expect(parseMiScale([1, 2, 3])).toBeNull();
  });

  it("sigue el pesaje hasta la impedancia", () => {
    let s = weighingStep(WEIGHING_START, p({ weightKg: 41 }));
    expect(s.phase).toBe("weighing");
    s = weighingStep(s, p({ stable: true }));
    expect(s).toMatchObject({ phase: "measuring", weightKg: 70 });
    s = weighingStep(s, p({ stable: true, impedance: 512 }));
    expect(s).toEqual({ phase: "done", weightKg: 70, impedance: 512 });
    // Otra persona se sube después: el pesaje terminado no cambia.
    expect(weighingStep(s, p({ weightKg: 60 }))).toBe(s);
  });

  it("no usa la última lectura de otro pesaje ni una bolsa", () => {
    expect(weighingStep(WEIGHING_START, p({ stable: true, removed: true, impedance: 512 })).phase).toBe("wait");
    expect(weighingStep(WEIGHING_START, p({ stable: true, weightKg: 6 })).phase).toBe("wait");
    expect(weighingStep({ phase: "weighing", weightKg: 50, impedance: null }, p({ removed: true })).phase).toBe("wait");
  });

  it("con calcetines guarda solo el peso", () => {
    const m = weighingStep(WEIGHING_START, p({ stable: true }));
    expect(weighingStep(m, p({ stable: true, removed: true }))).toEqual({ phase: "done", weightKg: 70, impedance: null });
    expect(weighingTimeout(m).phase).toBe("done");
    expect(weighingTimeout(WEIGHING_START).phase).toBe("wait");
  });

  it("sospecha de otra persona con más de un 5 % de cambio", () => {
    expect(looksLikeSomeoneElse(61.4, 70)).toBe(true);
    expect(looksLikeSomeoneElse(69, 70)).toBe(false);
    expect(looksLikeSomeoneElse(61.4, null)).toBe(false);
  });
});

describe("composición corporal", () => {
  const me = { weightKg: 70, impedance: 500, heightCm: 180, age: 30, gender: "male" };
  it("estima grasa, músculo, agua y hueso", () => {
    const b = bodyComposition(me);
    expect(b).toEqual({ bmi: 21.6, fatPct: 16.9, muscleKg: 55.2, waterPct: 57, boneKg: 3 });
    // El músculo, la grasa y el hueso suman el peso.
    expect(b.muscleKg! + b.boneKg! + (70 * b.fatPct!) / 100).toBeCloseTo(70, 0);
  });
  it("más impedancia, más grasa", () => {
    expect(bodyComposition({ ...me, impedance: 600 }).fatPct!).toBeGreaterThan(bodyComposition(me).fatPct!);
  });
  it("sin datos no inventa", () => {
    expect(bodyComposition({ ...me, heightCm: null }).bmi).toBeNull();
    for (const x of [{ impedance: null }, { age: null }, { gender: "undisclosed" }]) expect(bodyComposition({ ...me, ...x })).toMatchObject({ bmi: 21.6, fatPct: null, muscleKg: null });
  });
});

it("media de 7 días y diferencias", () => {
  const rows = [{ date: "2026-12-20", value: 80 }, { date: "2026-12-22", value: 77 }, { date: "2026-12-25", value: null }, { date: "2026-12-28", value: 76 }];
  expect(average7(rows, "2026-12-28")).toBe(76.5);
  expect(average7(rows, "2027-01-20")).toBeNull();
  expect([signed1(-0.3), signed1(0.31), signed1(0.01)]).toEqual(["−0,3", "+0,3", "0,0"]);
});
