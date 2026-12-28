import { describe, expect, it } from "vitest";
import {
  addDays,
  basePlanDays,
  carryPlanDay,
  eachDay,
  expectedKg,
  ffmOf,
  fitPlanDays,
  goalProblem,
  goalReached,
  maxDeficit,
  maxWeeklyKg,
  NutritionGoal,
  paceOptions,
  planDayGoal,
  protectedOn,
  reviewPlan,
  reviewTitle,
  weeksToGoal,
  type PlanBasis,
} from "../src/index.js";

const MON = "2027-03-01";
const goal = (g: object) => NutritionGoal.parse(g);
const LOSE = goal({ direction: "lose", targetKg: 68, weeklyKg: 0.3 });
const basis: PlanBasis = { weightKg: 72, ffmKg: 60, maintenanceKcal: 2250, correctionKcal: 0 };
const kcals = [350, 750, 0, 750, 650, 1500, 1000];
const days = kcals.map((trainingKcal, i) => ({ date: addDays(MON, i), trainingKcal }));

describe("objetivo del plan", () => {
  it("limita el ritmo al 0,5 % del peso por semana al bajar y al 0,25 % al subir", () => {
    expect(maxWeeklyKg("lose", 72)).toBe(0.35);
    expect(maxWeeklyKg("gain", 72)).toBe(0.15);
    expect(paceOptions("lose", 72).map((p) => p.weeklyKg)).toEqual([0.2, 0.35]);
    expect(paceOptions("maintain", 72)).toEqual([]);
    expect(goalProblem({ ...LOSE, weeklyKg: 0.6 }, { weightKg: 72 })).toMatch(/0,35/);
    expect(goalProblem(LOSE, { weightKg: 72, heightCm: 175, age: 30 })).toBeNull();
  });
  it("no deja bajar a un peso insano, a menores ni sin saber el peso", () => {
    expect(goalProblem({ ...LOSE, targetKg: 55 }, { weightKg: 72, heightCm: 175 })).toMatch(/demasiado bajo/);
    expect(goalProblem(LOSE, { weightKg: 72, age: 16 })).toMatch(/18/);
    expect(goalProblem(LOSE, { weightKg: null })).toMatch(/peso/);
    expect(goalProblem({ ...LOSE, targetKg: 75 }, { weightKg: 72 })).toMatch(/menor/);
  });
  it("sabe cuándo ha llegado y cuánto falta", () => {
    expect(goalReached(LOSE, 67.9)).toBe(true);
    expect(goalReached(LOSE, 70)).toBe(false);
    expect(goalReached({ ...LOSE, targetKg: null }, 56, 175)).toBe(true);
    expect(weeksToGoal(LOSE, 71)).toBe(10);
  });
});

describe("reparto de la semana", () => {
  it("recorta más los días tranquilos y suma lo que pide el ritmo", () => {
    const d = fitPlanDays(LOSE, basis, days, basePlanDays(LOSE, days), []);
    expect(d[2]!.adjustKcal).toBeLessThan(d[5]!.adjustKcal);
    expect(expectedKg(d)).toBeCloseTo(-0.3, 1);
    expect(d[0]).toMatchObject({ protein: 145, fat: 70 });
  });
  it("la IA no puede pasarse: ni en un día, ni en la semana, ni en los macros", () => {
    const d = fitPlanDays(LOSE, basis, days, days.map((x) => ({ date: x.date, adjustKcal: -2000, proteinPerKg: 9, fatPerKg: 0.1 })), []);
    expect(Math.min(...d.map((x) => x.adjustKcal))).toBeGreaterThanOrEqual(-maxDeficit(basis));
    expect(expectedKg(d)).toBeGreaterThanOrEqual(-0.3);
    expect(d[0]).toMatchObject({ protein: 175, fat: 60 });
    // Bajando no se suma, y lo que no es un número no cuenta.
    expect(fitPlanDays(LOSE, basis, days, [{ date: MON, adjustKcal: 300 }, { date: addDays(MON, 1), adjustKcal: NaN }], []).every((x) => x.adjustKcal === 0)).toBe(true);
  });
  it("nunca deja menos de 30 kcal por kg de masa magra aparte del entreno", () => {
    const tight = { ...basis, maintenanceKcal: 1850 };
    const d = fitPlanDays(LOSE, tight, days, basePlanDays(LOSE, days), []);
    for (const x of d) expect(tight.maintenanceKcal + x.adjustKcal).toBeGreaterThanOrEqual(1800);
    expect(maxDeficit({ ffmKg: 70, maintenanceKcal: 1900 })).toBe(0);
  });
  it("sin recorte la semana de una carrera A y la víspera de una B", () => {
    const race = [{ date: addDays(MON, 6), priority: "A" }];
    expect(fitPlanDays(LOSE, basis, days, basePlanDays(LOSE, days), race).every((d) => d.protected && d.adjustKcal === 0)).toBe(true);
    const b = [{ date: addDays(MON, 6), priority: "B" }];
    expect(days.map((d) => protectedOn(d.date, b))).toEqual([false, false, false, false, false, true, true]);
    expect(protectedOn(addDays(MON, 7), b)).toBe(false);
  });
  it("manteniendo, lo que se suma se quita otro día; subiendo, no se recorta", () => {
    const m = fitPlanDays(goal({ direction: "maintain" }), basis, days, days.map((d, i) => ({ date: d.date, adjustKcal: i < 2 ? 200 : -50 })), []);
    expect(Math.abs(expectedKg(m))).toBeLessThan(0.01);
    const g = fitPlanDays(goal({ direction: "gain", weeklyKg: 0.15 }), basis, days, basePlanDays(goal({ direction: "gain", weeklyKg: 0.15 }), days), []);
    expect(g.every((d) => d.adjustKcal > 0)).toBe(true);
    expect(expectedKg(g)).toBeCloseTo(0.15, 1);
  });
  it("el objetivo del día suma el entreno y deja en hidratos el resto", () => {
    expect(planDayGoal(2250, { adjustKcal: -250, protein: 145, fat: 70 }, 750)).toEqual({ kcal: 2750, protein: 145, carbs: 385, fat: 70 });
  });
  it("pasa a la semana siguiente con las carreras de entonces", () => {
    const plan = { days: fitPlanDays(LOSE, basis, days, basePlanDays(LOSE, days), []) };
    expect(carryPlanDay(plan, addDays(MON, 9), [])).toMatchObject({ date: addDays(MON, 9), adjustKcal: plan.days[2]!.adjustKcal });
    expect(carryPlanDay(plan, addDays(MON, 9), [{ date: addDays(MON, 10), priority: "A" }])).toMatchObject({ adjustKcal: 0, protected: true });
  });
  it("sin báscula aproxima la masa magra", () => {
    expect(ffmOf(70, 15)).toBeCloseTo(59.5);
    expect(ffmOf(70, null, "female")).toBeLessThan(ffmOf(70, null, "male"));
  });
});

describe("revisión", () => {
  const range = eachDay(MON, addDays(MON, 13));
  const plan = range.map((date) => ({ date, eatenKcal: 2300, goalKcal: 2300, spentKcal: 2600, adjustKcal: -300 }));
  const weights = (perDay: number) => range.map((date, i) => ({ date, kg: 72 + perDay * i }));
  it("si el peso va como se esperaba, no toca nada", () => {
    expect(reviewPlan({ weights: weights(-300 / 7700), days: plan, correctionKcal: 0 })).toMatchObject({ status: "on_track", changeKcal: 0, loggedDays: 14 });
  });
  it("si baja más rápido, sube la mitad de la diferencia, con tope", () => {
    expect(reviewPlan({ weights: weights(-0.07), days: plan, correctionKcal: 0 })).toMatchObject({ status: "adjust", changeKcal: 120 });
    expect(reviewPlan({ weights: weights(-0.3), days: plan, correctionKcal: 0 })!.changeKcal).toBe(200);
    expect(reviewPlan({ weights: weights(-0.3), days: plan, correctionKcal: 350 })!.changeKcal).toBe(50);
    expect(reviewPlan({ weights: weights(0), days: plan, correctionKcal: 0 })!.changeKcal).toBe(-150);
  });
  it("si el peso va como se esperaba no corrige, aunque se haya apuntado de menos", () => {
    const short = plan.map((d) => ({ ...d, eatenKcal: d.eatenKcal - 400 }));
    expect(reviewPlan({ weights: weights(-300 / 7700), days: short, correctionKcal: 0 })).toMatchObject({ status: "on_track", changeKcal: 0 });
    const faster = reviewPlan({ weights: weights(-0.07), days: short, correctionKcal: 0 })!;
    expect(faster).toMatchObject({ status: "on_track", changeKcal: 0 });
    expect(reviewTitle(faster)).toBe("Pesas menos de lo previsto");
  });
  it("sin bastantes datos no corrige", () => {
    expect(reviewPlan({ weights: weights(-0.3).slice(0, 4), days: plan, correctionKcal: 0 })).toMatchObject({ status: "few_weights", changeKcal: 0 });
    expect(reviewPlan({ weights: weights(-0.3), days: plan.map((d, i) => (i % 2 ? d : { ...d, eatenKcal: 200 })), correctionKcal: 0 })).toMatchObject({ status: "few_days", loggedDays: 7, changeKcal: 0 });
    expect(reviewPlan({ weights: [], days: plan.slice(0, 5), correctionKcal: 0 })).toBeNull();
  });
});
