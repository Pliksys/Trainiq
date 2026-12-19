import { describe, expect, it } from "vitest";
import { buildTodayWidget, SIGNED_OUT_WIDGET, widgetDuration, widgetPlain, type WidgetWorkoutInput } from "../src/index.js";

const w = (p: Partial<WidgetWorkoutInput>): WidgetWorkoutInput => ({
  id: "w1",
  sport: "run",
  title: "Rodaje Z2",
  plannedDurationS: 3600,
  plannedDistanceM: 11000,
  plannedTss: 52,
  plannedIf: null,
  status: "planned",
  compliance: null,
  activity: null,
  hasSteps: true,
  ...p,
});

describe("widget «Entreno de hoy»", () => {
  it("formatea la duración en minutos o en horas", () => {
    expect(widgetDuration(45 * 60)).toEqual({ big: "45", unit: "min" });
    expect(widgetDuration(75 * 60)).toEqual({ big: "1:15", unit: "h" });
    expect(widgetDuration(null)).toEqual({ big: "—", unit: "" });
  });

  it("da una entrada por día, con lo de mañana y los días vacíos como descanso", () => {
    const entries = buildTodayWidget(
      [
        { date: "2026-12-19", workouts: [w({})] },
        { date: "2026-12-21", workouts: [w({ id: "w2", sport: "strength", title: "Fuerza", plannedDurationS: 2700 })] },
      ],
      "2026-12-19",
    );
    expect(entries.map((e) => e.date)).toEqual(["2026-12-19", "2026-12-20", "2026-12-21"]);
    const [today, sunday, monday] = entries.map((e) => e.props);
    expect(today).toMatchObject({ weekday: "Sábado", dayNum: "19", dayLabel: "sáb 19 dic", tomorrow: "Descanso", main: 0 });
    expect(today!.items[0]).toMatchObject({ big: "1:00", bigUnit: "h", sub: "TSS 52 · 11,0 km", status: "planned", color: "#f97316" });
    expect(sunday).toMatchObject({ items: [], main: -1, tomorrow: "Fuerza · 45 min" });
    expect(monday!.tomorrow).toBeNull();
  });

  it("enseña lo hecho frente a lo previsto y el siguiente pendiente", () => {
    const [entry] = buildTodayWidget(
      [
        {
          date: "2026-12-19",
          workouts: [
            w({ status: "completed", compliance: { pct: 96, color: "green" }, activity: { durationS: 58 * 60, distanceM: 10500, tss: 55 } }),
            w({ id: "w2", sport: "bike", title: "Sweet spot", plannedDurationS: 4500, plannedTss: 78, plannedIf: 0.85, plannedDistanceM: null }),
          ],
        },
      ],
      "2026-12-19",
    );
    const p = entry!.props;
    expect(p.main).toBe(1);
    expect(p).toMatchObject({ doneCount: 1, tssDone: 55, tssPlanned: 130 });
    expect(p.items[0]).toMatchObject({ big: "58", bigUnit: "min", sub: "TSS 55 de 52 · 96 %", bar: 0.96, barColor: "green", mapride: false });
    expect(p.items[1]).toMatchObject({ mapride: true, compact: "1:15 h · TSS 78" });
    expect(p.items[1]!.stats).toEqual([
      { value: "1:15", label: "Duración" },
      { value: "78", label: "TSS" },
      { value: "0,85", label: "IF" },
    ]);
  });

  it("marca en curso el entreno de fuerza a medias, solo hoy", () => {
    const strength = w({ id: "f1", sport: "strength", title: "Fuerza tren inferior", plannedDistanceM: null, hasSteps: false });
    const live = { id: "f1", exercise: "Sentadilla búlgara", set: { n: 3, of: 4 }, doneSets: 9, totalSets: 20 };
    const entries = buildTodayWidget(
      [
        { date: "2026-12-19", workouts: [w({}), strength] },
        { date: "2026-12-20", workouts: [strength] },
      ],
      "2026-12-19",
      live,
    );
    const today = entries[0]!.props;
    expect(today.main).toBe(1);
    expect(today.items[1]).toMatchObject({
      status: "live",
      liveNow: "Sentadilla búlgara · serie 3 de 4",
      liveSets: "9 de 20 series",
      liveCount: "9/20",
      bar: 0.45,
      barColor: "live",
      symbol: "dumbbell.fill",
    });
    expect(entries[1]!.props.items[0]!.status).toBe("planned");
  });

  it("pone «min» en la duración del mediano si dura menos de una hora", () => {
    const [e] = buildTodayWidget([{ date: "2026-12-19", workouts: [w({ plannedDurationS: 27 * 60, plannedTss: 8, plannedDistanceM: null })] }], "2026-12-19");
    expect(e!.props.items[0]!.stats).toEqual([
      { value: "27 min", label: "Duración" },
      { value: "8", label: "TSS" },
    ]);
  });

  it("deja las props sin ningún null (UserDefaults no los admite)", () => {
    const entries = buildTodayWidget([{ date: "2026-12-19", workouts: [w({ plannedTss: null, plannedDistanceM: null })] }], "2026-12-19");
    const hasNull = (v: unknown): boolean => v === null || (typeof v === "object" && Object.values(v as object).some(hasNull));
    expect(hasNull(entries[0]!.props)).toBe(true);
    expect(hasNull(widgetPlain(entries[0]!.props))).toBe(false);
    expect(hasNull(widgetPlain(SIGNED_OUT_WIDGET))).toBe(false);
    expect(widgetPlain(entries[0]!.props).items[0]!.title).toBe("Rodaje Z2");
  });
});
