import { describe, expect, it } from "vitest";
import {
  amountChoices,
  amountLabel,
  dayGoal,
  FoodInput,
  kcalOfMacros,
  macrosLeft,
  mealAt,
  normalizeBarcode,
  nutrientsFor,
  NutritionTargets,
  searchRank,
  searchTerms,
  suggestTargets,
  sumNutrients,
  trainingReason,
} from "../src/index.js";

const T: NutritionTargets = { protein: 150, carbs: 250, fat: 70, addTraining: true, trainingMacro: "carbs" };

describe("objetivo del día", () => {
  it("la base sale de los gramos y el entreno se suma en hidratos", () => {
    expect(dayGoal(T, 0)).toEqual({ kcal: 2230, protein: 150, carbs: 250, fat: 70 });
    expect(dayGoal(T, 540)).toEqual({ kcal: 2770, protein: 150, carbs: 385, fat: 70 });
  });
  it("repartido conserva las proporciones, y apagado no suma", () => {
    const g = dayGoal({ ...T, trainingMacro: "all" }, 446);
    expect(g).toEqual({ kcal: 2676, protein: 180, carbs: 300, fat: 84 });
    expect(dayGoal({ ...T, addTraining: false }, 540).kcal).toBe(2230);
  });
  it("lo que queda puede ser negativo", () => {
    expect(macrosLeft(dayGoal(T, 0), { kcal: 2300.4, protein: 100.04, carbs: 260, fat: 70 })).toEqual({ kcal: -70, protein: 50, carbs: -10, fat: 0 });
  });
  it("propone una base con el peso y rechaza objetivos absurdos", () => {
    const s = suggestTargets(70);
    expect(s.protein).toBe(125);
    expect(Math.abs(kcalOfMacros(s) - 2100)).toBeLessThan(30);
    expect(NutritionTargets.safeParse({ ...T, protein: 10, carbs: 10, fat: 10 }).success).toBe(false);
  });
});

describe("nutrientes", () => {
  it("por 100 o por ración, y los opcionales solo si hay alguno", () => {
    const per = { kcal: 200, protein: 10, carbs: 20, fat: 5 };
    expect(nutrientsFor(per, 150, "g")).toEqual({ kcal: 300, protein: 15, carbs: 30, fat: 7.5 });
    expect(nutrientsFor(per, 1.5, "serving").kcal).toBe(300);
    expect(sumNutrients([per, { ...per, fiber: 3 }])).toEqual({ kcal: 400, protein: 20, carbs: 40, fat: 10, fiber: 3 });
  });
  it("etiquetas de cantidad y opciones sin repetir", () => {
    expect([amountLabel(120, "g"), amountLabel(1, "serving"), amountLabel(1.5, "serving")]).toEqual(["120 g", "1 ración", "1,5 raciones"]);
    expect(amountChoices({ lastAmount: 125, unit: "g", portions: [{ label: "1 unidad", amount: 125 }] }).map((c) => c.label)).toEqual(["Última vez", "100 g"]);
  });
  it("un alimento con más de 100 g de macros por 100 no vale", () => {
    expect(FoodInput.safeParse({ name: "X", per100: { kcal: 400, protein: 50, carbs: 50, fat: 20 } }).success).toBe(false);
  });
});

describe("códigos de barras", () => {
  it("comprueba el dígito de control y pasa UPC a EAN-13", () => {
    expect(normalizeBarcode("5449000000996")).toBe("5449000000996");
    expect(normalizeBarcode("544 9000 000996")).toBe("5449000000996");
    expect(normalizeBarcode("5449000000997")).toBeNull();
    expect(normalizeBarcode("96385074")).toBe("96385074");
    expect(normalizeBarcode("036000291452")).toBe("0036000291452");
    expect(normalizeBarcode("hola")).toBeNull();
  });
});

describe("búsqueda", () => {
  it("quita tildes, plurales y palabras vacías", () => {
    expect(searchTerms("Huevos con limones")).toEqual(["huevo", "limon"]);
    expect(searchTerms("Pan de centeno")).toEqual(["pan", "centeno"]);
    expect(searchTerms("arroz cocido")).toEqual(["arroz", "cocido"]);
  });
  it("prima lo que empieza por lo buscado", () => {
    const names = ["Leche de coco para cocinar", "Arroz con leche", "Leche entera", "Café con leche"];
    expect(names.sort((a, b) => searchRank(a, ["leche"]) - searchRank(b, ["leche"]))[0]).toBe("Leche entera");
  });
});

it("comida según la hora", () => {
  expect([8, 11, 14, 18, 21, 1].map(mealAt)).toEqual(["breakfast", "midmorning", "lunch", "snack", "dinner", "dinner"]);
});

it("explica de qué entreno sale lo sumado", () => {
  const run = { title: "Rodaje", sport: "run" as const, kcal: 500, done: false };
  expect(trainingReason({ kcal: 500, items: [run] }, "de hoy")).toBe("por la carrera de hoy");
  expect(trainingReason({ kcal: 500, items: [run, { ...run, sport: "bike" }] }, "de hoy")).toBe("por los entrenos de hoy");
  expect(trainingReason({ kcal: 0, items: [] }, "de hoy")).toBe("");
});
