import { describe, expect, it } from "vitest";
import { expectedLoad } from "../src/index.js";

describe("expectedLoad", () => {
  it("con plan cuenta el plan, aunque se haya hecho otra cosa", () => {
    expect(expectedLoad({ durationS: 3600, distanceM: 10000, tss: 60 }, { durationS: 1800, distanceM: 5000, tss: 30 })).toEqual({ durationS: 3600, distanceM: 10000, tss: 60 });
  });
  it("sin plan, o si le falta un dato, cuenta lo hecho", () => {
    expect(expectedLoad(null, { durationS: 1800, distanceM: 5000, tss: 30 })).toEqual({ durationS: 1800, distanceM: 5000, tss: 30 });
    expect(expectedLoad({ durationS: 3600, distanceM: null, tss: null }, { durationS: 1800, distanceM: 5000, tss: 30 })).toEqual({ durationS: 3600, distanceM: 5000, tss: 30 });
  });
  it("lo pendiente sin datos no suma nada", () => {
    expect(expectedLoad({ durationS: null }, null)).toEqual({ durationS: 0, distanceM: 0, tss: 0 });
  });
});
