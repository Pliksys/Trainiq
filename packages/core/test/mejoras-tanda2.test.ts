import { describe, expect, it } from "vitest";
import {
  buildFuelingPlan,
  computeAlerts,
  DEFAULT_FUEL_PRODUCTS,
  defaultSegments,
  isIndoor,
  isKeyWorkout,
  suggestFueling,
  weatherCode,
  weatherLine,
  weatherTips,
  type WeatherDay,
  type WorkoutStructure,
} from "../src/index.js";

const hour = (h: number, o: Partial<WeatherDay["hours"][number]> = {}) => ({ hour: h, tempC: 12, precipProb: 0, precipMm: 0, windKmh: 10, gustKmh: 15, windDir: 0, code: 1, ...o });

describe("tiempo", () => {
  it("describe los códigos WMO", () => {
    expect(weatherCode(0).icon).toBe("sun");
    expect(weatherCode(63).label).toBe("Lluvia");
    expect(weatherCode(96).icon).toBe("storm");
  });

  it("aconseja salir antes de la lluvia y avisa del viento", () => {
    const hours = Array.from({ length: 17 }, (_, i) => hour(i + 6, i + 6 >= 14 ? { precipProb: 70, windKmh: 32, code: 61 } : {}));
    const day: WeatherDay = { date: "2026-12-21", place: "Sant Cugat", minC: 6, maxC: 14, precipProbMax: 70, windMaxKmh: 32, code: 61, hours };
    const tips = weatherTips(day);
    expect(tips.map((t) => t.kind)).toEqual(["rain", "wind"]);
    expect(tips[0]!.text).toContain("de 14 a 23 h");
    expect(tips[0]!.text).toContain("mejor antes");
    expect(tips[1]!.text).toContain("del norte");
    expect(weatherLine(day)).toBe("6–14 °C · lluvia 70 % · viento 32 km/h");
  });

  it("no da consejos con buen tiempo y sabe qué es de interior", () => {
    const day: WeatherDay = { date: "2026-12-21", place: "X", minC: 8, maxC: 18, precipProbMax: 5, windMaxKmh: 10, code: 0, hours: [hour(8), hour(12)] };
    expect(weatherTips(day)).toEqual([]);
    expect(isIndoor("bike", "Rodillo Z2")).toBe(true);
    expect(isIndoor("bike", "Salida larga")).toBe(false);
    expect(isIndoor("swim", "Series 100")).toBe(true);
    expect(isIndoor("swim", "Aguas abiertas")).toBe(false);
    expect(isIndoor("strength")).toBe(true);
  });
});

describe("avituallamiento", () => {
  it("propone pautas según duración y calor", () => {
    expect(suggestFueling(45 * 60, "run").carbsPerHour).toBe(0);
    expect(suggestFueling(2 * 3600, "run").carbsPerHour).toBe(60);
    expect(suggestFueling(4 * 3600, "bike", 30)).toEqual({ carbsPerHour: 90, fluidMlPerHour: 750, sodiumMgPerHour: 700 });
  });

  it("reparte el triatlón por segmentos", () => {
    const s = defaultSegments(5 * 3600, "brick", "triathlon_half");
    expect(s.map((x) => x.sport)).toEqual(["swim", "bike", "run"]);
    expect(s.reduce((n, x) => n + x.durationS, 0)).toBeCloseTo(5 * 3600);
  });

  it("hace un plan de maratón con geles y cafeína a partir de la mitad", () => {
    const products = DEFAULT_FUEL_PRODUCTS.filter((p) => p.kind === "gel");
    const plan = buildFuelingPlan({ segments: [{ sport: "run", durationS: 3.25 * 3600 }], carbsPerHour: 60, fluidMlPerHour: 500, sodiumMgPerHour: 500, intervalMin: 25 }, products);
    expect(plan.items[0]!.atS).toBeLessThan(0);
    // Unos 60 g/h: entre 170 y 230 g en 3:15 con el gel de antes.
    expect(plan.totals.carbsG).toBeGreaterThanOrEqual(170);
    expect(plan.totals.carbsG).toBeLessThanOrEqual(230);
    expect(plan.totals.caffeineMg).toBe(75);
    const caf = plan.items.find((x) => x.text.startsWith("Gel con cafeína"))!;
    expect(caf.atS).toBeGreaterThanOrEqual(plan.totals.durationS / 2);
    expect(plan.carry.find((c) => c.name === "Gel")!.count).toBeGreaterThan(3);
    // Sin bebida propia, el líquido es agua.
    expect(plan.items.some((x) => x.text.includes("agua"))).toBe(true);
  });

  it("no toma nada nadando", () => {
    const plan = buildFuelingPlan({ segments: [{ sport: "swim", durationS: 2100 }, { sport: "bike", durationS: 9600 }], carbsPerHour: 80, fluidMlPerHour: 750, sodiumMgPerHour: 700 }, DEFAULT_FUEL_PRODUCTS);
    expect(plan.items.filter((x) => x.atS > 0).every((x) => x.segment === "bike" && x.atS > 2100)).toBe(true);
    expect(plan.carry.some((c) => c.name.includes("bidones"))).toBe(true);
  });
});

describe("avisos", () => {
  const pmc = (tsbs: number[], ctl0 = 50, ctlStep = 0) =>
    tsbs.map((tsb, i) => ({ date: `2026-12-${String(10 + i).padStart(2, "0")}`, ctl: ctl0 + i * ctlStep, atl: ctl0 - tsb, tsb }));

  it("avisa de fatiga dos días seguidos y de la rampa", () => {
    const today = "2026-12-21";
    const alerts = computeAlerts({ today, pmc: pmc([0, 0, 0, 0, 0, 0, 0, 0, -10, -32, -34, -35], 40, 1.2) });
    expect(alerts.map((a) => a.kind)).toEqual(["fatigue", "ramp"]);
    expect(alerts[0]!.title).toBe("Fatiga alta 3 días seguidos");
    expect(alerts[1]!.body).toContain("+8 CTL");
  });

  it("afina antes de la A, entrenos clave, tiempo, material y Garmin; y respeta los apagados", () => {
    const input = {
      today: "2026-12-21",
      pmc: pmc([-15, -15, -15, -15, -15, -15, -15, -15, -15, -15, -15, -15]),
      nextA: { name: "Maratón", date: "2027-01-02", daysToGo: 12 },
      missedKey: [
        { title: "Series 6×1000", date: "2026-12-16" },
        { title: "Tirada larga", date: "2026-12-20" },
      ],
      weatherTomorrow: { title: "Rodaje", tips: ["Lluvia de 8 a 11 h."] },
      gear: [{ id: "g1", label: "Pegasus 41", km: 712, notifyKm: 700 }],
      garminHoursSinceSync: 50,
    };
    expect(computeAlerts(input).map((a) => a.kind)).toEqual(["taper", "missed", "weather", "gear", "sync"]);
    expect(computeAlerts(input, { off: ["weather", "sync"] }).map((a) => a.kind)).toEqual(["taper", "missed", "gear"]);
  });

  it("reconoce los entrenos clave", () => {
    const series = { primaryMetric: "power", items: [{ type: "repeat", count: 3, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 600 } }] }] } as WorkoutStructure;
    expect(isKeyWorkout({ sport: "bike", structure: series })).toBe(true);
    expect(isKeyWorkout({ sport: "run", plannedDurationS: 100 * 60 })).toBe(true);
    expect(isKeyWorkout({ sport: "run", plannedDurationS: 45 * 60, plannedTss: 40 })).toBe(false);
    expect(isKeyWorkout({ sport: "strength", plannedTss: 90 })).toBe(false);
  });
});
