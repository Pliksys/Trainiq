import { describe, expect, it } from "vitest";
import { formSummary, readNumField } from "../src/index.js";

describe("readNumField", () => {
  it("lee duraciones: minutos sueltos, m:ss y h:mm:ss", () => {
    expect(readNumField("45", "duration")).toBe(2700);
    expect(readNumField("45:00", "duration")).toBe(2700);
    expect(readNumField("0:45:00", "duration")).toBe(2700);
    expect(readNumField("120:00", "duration")).toBe(7200);
    expect(readNumField("1:", "duration")).toBeUndefined();
    expect(readNumField("-10", "duration")).toBeUndefined();
  });

  it("acepta minutos con decimales, con coma o con punto", () => {
    expect(readNumField("50,5", "duration")).toBe(3030);
    expect(readNumField("50.5", "duration")).toBe(3030);
  });

  it("acepta coma y punto decimal, y redondea los enteros", () => {
    expect(readNumField("42,5", "decimal")).toBe(42.5);
    expect(readNumField("42.5", "decimal")).toBe(42.5);
    expect(readNumField("7,6", "int")).toBe(8);
    expect(readNumField("4:30", "pace")).toBe(270);
  });

  it("distingue vacío de no válido", () => {
    expect(readNumField("  ", "decimal")).toBeNull();
    expect(readNumField("-82,5", "decimal")).toBeUndefined();
    expect(readNumField("4,,5", "decimal")).toBeUndefined();
    expect(readNumField("abc", "int")).toBeUndefined();
  });
});

describe("formSummary", () => {
  it("dice que la fatiga que cuenta es la de ayer", () => {
    // Caso real: hoy 93,5 / 93,1, pero la forma (−10,7) sale de los valores de ayer.
    const s = formSummary({ ctl: 93.5, atl: 93.1, tsb: -10.7, rampRate: 1 });
    expect(s).toContain("ayer acabaste con la fatiga 11 puntos por encima del fitness");
    expect(formSummary({ ctl: 60, atl: 90, tsb: -35, rampRate: 1 })).toContain("ayer acabó 35 puntos por encima del fitness");
  });
});
