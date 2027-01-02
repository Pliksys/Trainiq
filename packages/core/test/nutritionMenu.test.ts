import { describe, expect, it } from "vitest";
import { dishKey, fitMenu, mealTotal, nutrientsFor, pendingMenu, saneEstimate, type MenuItem } from "../src/index.js";

const item = (id: string, p: Partial<MenuItem>): MenuItem => ({ id, date: "2027-03-01", meal: "lunch", home: true, name: id, foodId: null, recipeId: null, amount: 1, unit: "serving", per: { kcal: 600, protein: 40, carbs: 60, fat: 20 }, estimated: true, fixed: false, entryId: null, ...p });
const oats = item("avena", { meal: "breakfast", home: false, foodId: "f", amount: 60, unit: "g", per: { kcal: 370, protein: 13, carbs: 60, fat: 7 }, estimated: false });
const kcal = (items: MenuItem[]) => Math.round(items.reduce((s, i) => s + nutrientsFor(i.per, i.amount, i.unit).kcal, 0));

describe("raciones del menú", () => {
  it("ajusta primero las de casa y deja el resto como está", () => {
    const out = fitMenu([oats, item("arroz", {}), item("cena", { meal: "dinner" })], 1782);
    expect(out.map((i) => i.amount)).toEqual([60, 1.3, 1.3]);
    expect(kcal(out)).toBe(1782);
  });
  it("no pasa de dos raciones ni baja de media, y entonces mueve lo demás", () => {
    expect(fitMenu([oats, item("arroz", {})], 5000).map((i) => i.amount)).toEqual([80, 2]);
    expect(fitMenu([oats, item("arroz", {})], 100).map((i) => i.amount)).toEqual([40, 0.5]);
    expect(fitMenu([oats, item("arroz", {})], -300).map((i) => i.amount)).toEqual([40, 0.5]);
  });
  it("respeta la cantidad que ha puesto el atleta", () => {
    expect(fitMenu([item("pizza", { fixed: true, amount: 1.5 }), item("cena", { meal: "dinner" })], 1200).map((i) => i.amount)).toEqual([1.5, 0.5]);
  });
  it("sin nada previsto no hace nada", () => expect(fitMenu([], 2000)).toEqual([]));
});

describe("lo que queda por apuntar", () => {
  const items = [item("a", { entryId: "e1" }), item("b", {}), item("c", { meal: "dinner" })];
  it("quita lo apuntado y conserva el resto de esa comida", () => {
    expect(pendingMenu(items, [{ id: "e1", meal: "lunch" }]).map((i) => i.id)).toEqual(["b", "c"]);
  });
  it("si en esa comida se ha apuntado otra cosa, ya no cuenta", () => {
    expect(pendingMenu(items, [{ id: "x", meal: "lunch" }]).map((i) => i.id)).toEqual(["c"]);
  });
  it("si se borra el apunte, vuelve a estar previsto", () => {
    expect(pendingMenu(items, []).map((i) => i.id)).toEqual(["a", "b", "c"]);
  });
});

it("las estimaciones cuadran y el plato se reconoce", () => {
  expect(saneEstimate({ kcal: 2000, protein: 40, carbs: 60, fat: 20 }).kcal).toBe(580);
  expect(saneEstimate({ kcal: 600, protein: 40, carbs: 60, fat: 20 }).kcal).toBe(600);
  expect(saneEstimate({ kcal: NaN, protein: -5, carbs: 10, fat: 0 })).toEqual({ kcal: 40, protein: 0, carbs: 10, fat: 0 });
  expect(dishKey("Lentejas  con Verduras.")).toBe(dishKey("lentejas con verduras"));
});

describe("mealTotal", () => {
  const item = (kcal: number) => ({ nutrients: { kcal, protein: 10, carbs: 20, fat: 5 } });

  it("suma lo apuntado y lo previsto, y dice cuánto falta por apuntar", () => {
    expect(mealTotal({ entries: [item(300)], planned: [item(450), item(50)] })).toEqual({ kcal: 800, protein: 30, carbs: 60, fat: 15, pending: 500 });
  });

  it("sin nada previsto no falta nada por apuntar", () => {
    expect(mealTotal({ entries: [item(300)], planned: [] })).toMatchObject({ kcal: 300, pending: 0 });
    expect(mealTotal({ entries: [], planned: [] })).toMatchObject({ kcal: 0, pending: 0 });
  });
});
