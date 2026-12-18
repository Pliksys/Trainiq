import { describe, expect, it } from "vitest";
import { clockPlus, meanOf } from "../src/index.js";

describe("métricas diarias", () => {
  it("suma minutos a una hora y da la vuelta a medianoche", () => {
    expect(clockPlus("23:33", 0)).toBe("23:33");
    expect(clockPlus("23:33", 27)).toBe("00:00");
    expect(clockPlus("23:33", 435)).toBe("06:48");
  });

  it("hace la media de los valores que hay", () => {
    expect(meanOf([40, null, 50, undefined])).toBe(45);
    expect(meanOf([null])).toBeNull();
  });
});
