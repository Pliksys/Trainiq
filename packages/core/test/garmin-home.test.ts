import { describe, expect, it } from "vitest";
import { dataMinute, forecastKcal, intensityMinutes, medianOf, netActivityKcal, sportKcalPerHour, vo2Trend, watchIsBehind } from "../src/index.js";

describe("previsión de kcal", () => {
  const base = { restDayKcal: 2000, usualMovingKcal: 320, pending: [] };

  it("a mediodía suma el reposo que falta, los entrenos y el movimiento habitual", () => {
    // 1000 de reposo = 12:00; quedan 11 de las 16 h despierto.
    const f = forecastKcal({ ...base, totalKcal: 1200, activeKcal: 200, pending: [{ kcal: 600, durationS: 3600 }] });
    expect(f).toEqual({ restLeft: 1000, workoutsLeft: 600, movingLeft: 220, forecast: 3020 });
  });

  it("andar más de lo habitual sube la previsión lo mismo", () => {
    const a = forecastKcal({ ...base, totalKcal: 1200, activeKcal: 200 });
    const b = forecastKcal({ ...base, totalKcal: 1350, activeKcal: 350 });
    expect(b.forecast - a.forecast).toBe(150);
  });

  it("con el día acabado es lo quemado, sin contar entrenos que ya no caben", () => {
    const f = forecastKcal({ ...base, totalKcal: 2500, activeKcal: 500, pending: [{ kcal: 600, durationS: 3600 }] });
    expect(f.forecast).toBe(2500);
  });

  it("a última hora un entreno largo solo cuenta en parte", () => {
    // 23:00: queda 1 h y el entreno es de 2 h.
    const f = forecastKcal({ ...base, totalKcal: (2000 * 23) / 24, activeKcal: 0, pending: [{ kcal: 1000, durationS: 7200 }] });
    expect(f.workoutsLeft).toBe(500);
    expect(f.movingLeft).toBe(0);
  });

  it("sabe hasta qué hora llegan los datos por el reposo acumulado", () => {
    expect(dataMinute(1836, 2044)).toBe(21 * 60 + 33);
    expect(dataMinute(100, 0)).toBe(0);
    expect(watchIsBehind(613, 762)).toBe(true);
    expect(watchIsBehind(613, 660)).toBe(false);
  });
});

it("kcal activas de una actividad y por hora de cada deporte", () => {
  expect(netActivityKcal({ calories: 700, durationS: 3600 }, 2400)).toBe(600);
  expect(netActivityKcal({ calories: 50, durationS: 3600 }, 2400)).toBe(0);
  expect(sportKcalPerHour("run", [{ kcal: 300, durationS: 1800 }, { kcal: 10, durationS: 60 }], 70)).toBe(600);
  expect(sportKcalPerHour("run", [], 70)).toBe(630);
});

it("mediana y minutos de intensidad", () => {
  expect(medianOf([])).toBeNull();
  expect(medianOf([5, 1, 3])).toBe(3);
  expect(medianOf([1, 3])).toBe(2);
  expect(intensityMinutes({ moderateMin: 2, vigorousMin: 86 })).toBe(174);
  expect(intensityMinutes(null)).toBe(0);
});

it("tendencia del VO₂máx", () => {
  expect(vo2Trend(57.6, 57.7)).toBe("−0,1 en un mes");
  expect(vo2Trend(54.3, 53.8)).toBe("+0,5 en un mes");
  expect(vo2Trend(54.3, 54.3)).toBe("igual que hace un mes");
});
