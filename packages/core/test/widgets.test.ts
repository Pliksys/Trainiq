import { describe, expect, it } from "vitest";
import {
  buildFormWidget,
  buildTodayWidget,
  buildWeekWidget,
  isoWeek,
  liveFromPlan,
  nextLiveSet,
  strengthLiveProps,
  type WidgetPmcDay,
  type WidgetWorkoutInput,
  addDays,
} from "../src/index.js";

const w = (p: Partial<WidgetWorkoutInput>): WidgetWorkoutInput => ({
  id: "w1",
  sport: "run",
  title: "Rodaje Z2",
  plannedDurationS: 3600,
  plannedDistanceM: null,
  plannedTss: 50,
  plannedIf: null,
  status: "planned",
  compliance: null,
  activity: null,
  hasSteps: false,
  ...p,
});

describe("widget «Forma»", () => {
  const pmc: WidgetPmcDay[] = [];
  for (let i = -60; i <= 14; i++) {
    pmc.push({ date: addDays("2026-12-19", i), ctl: 60 + i / 10, atl: 70 + i / 5, tsb: -10 - i / 10, projected: i > 0 });
  }

  it("da una entrada por día desde hoy con 6 semanas de gráfica y lo previsto aparte", () => {
    const entries = buildFormWidget(pmc, "2026-12-19");
    expect(entries[0]!.date).toBe("2026-12-19");
    const p = entries[0]!.props;
    expect(p).toMatchObject({ dayLabel: "sáb 19 dic", ctl: 60, atl: 70, tsb: -10, tsbText: "−10", label: "Cargado", split: 42 });
    expect(p.ctlSeries).toHaveLength(49);
    expect(p.min).toBeLessThan(Math.min(...p.tsbSeries));
    expect(p.max).toBeGreaterThan(Math.max(...p.atlSeries));
    // El último día con curva no tiene días detrás; lo de después de hoy es previsto.
    expect(entries.at(-1)!.props.split).toBe(28);
    expect(entries.at(-1)!.props.ctlSeries).toHaveLength(42);
  });

  it("pone la forma en la pantalla de bloqueo de «Entreno de hoy»", () => {
    const [today] = buildTodayWidget([{ date: "2026-12-19", workouts: [w({})] }], "2026-12-19", null, { "2026-12-19": 4.4 });
    expect(today!.props.form).toBe("Forma +4 · Neutro");
    expect(today!.props.items[0]!.sportLabel).toBe("Carrera");
    const [noForm] = buildTodayWidget([], "2026-12-19");
    expect("form" in noForm!.props).toBe(false);
  });
});

describe("widget «Semana»", () => {
  it("numera la semana ISO", () => {
    expect(isoWeek("2026-12-19")).toBe(51);
    expect(isoWeek("2027-01-01")).toBe(53);
    expect(isoWeek("2026-01-01")).toBe(1);
  });

  it("suma lo hecho frente a lo planificado y pinta cada día", () => {
    const done = (id: string, tss: number, durationS: number, color: "green" | "yellow" = "green") =>
      w({ id, status: "completed", activity: { durationS, distanceM: null, tss }, compliance: { pct: 95, color } });
    const entries = buildWeekWidget(
      [
        { date: "2026-12-14", workouts: [done("a", 40, 3480)], activities: [] },
        { date: "2026-12-15", workouts: [done("b", 80, 4500, "yellow"), w({ id: "c", sport: "strength", title: "Fuerza", plannedTss: 20 })], activities: [] },
        { date: "2026-12-16", workouts: [w({ id: "d", status: "missed", sport: "swim" })], activities: [{ id: "x", sport: "walk", title: null, durationS: 1800, tss: 10 }] },
        { date: "2026-12-20", workouts: [w({ id: "e", plannedDurationS: 5400 })], activities: [] },
        { date: "2026-12-21", workouts: [], activities: [] },
      ],
      "2026-12-19",
    );
    expect(entries.map((e) => e.date)).toEqual(["2026-12-19", "2026-12-20", "2026-12-21"]);
    const p = entries[0]!.props;
    expect(p.header).toBe("SEMANA 51 · 14–20 DIC");
    expect(p).toMatchObject({ tssDone: 130, tssPlanned: 220, doneText: "2 de 5 hechos", pctText: "59%" });
    expect(p.hours).toBe("2:43 de 5:30 h");
    expect(p.days.map((d) => d.letter).join("")).toBe("LMXJVSD");
    expect(p.days[5]!.today).toBe(true);
    expect(p.days[1]!.dots).toEqual([
      { color: "#f97316", state: "completed" },
      { color: "#a855f7", state: "planned" },
    ]);
    expect(p.days[2]!.dots.map((d) => d.state)).toEqual(["missed", "completed"]);
    expect(p.rows.map((r) => r.day)).toEqual(["Lun", "Mar", "", "Mié", "", "Dom"]);
    expect(p.rows[1]).toMatchObject({ dur: "1:15", state: "completed", stateColor: "#ca8a04" });
    expect(p.rows[4]).toMatchObject({ title: "Caminar", url: "trainiq://activity/x" });
    expect(p.sports[0]).toMatchObject({ label: "Carrera", dur: "2:13" });
    // Más hecho que planificado: el anillo, lleno; el texto, lo que haya.
    const more = buildWeekWidget([{ date: "2026-12-19", workouts: [done("z", 146, 3600)], activities: [] }], "2026-12-19")[0]!.props;
    expect(more).toMatchObject({ pct: 1, pctText: "292%" });
    // El lunes siguiente es otra semana.
    expect(entries[2]!.props.header).toBe("SEMANA 52 · 21–27 DIC");
  });
});

describe("Live Activity del modo entreno", () => {
  const live = liveFromPlan({
    blocks: [
      { type: "single", exercises: [{ exerciseId: "sq", name: "Sentadilla búlgara", sets: [{ reps: 10, load: { type: "kg", value: 12 } }, { reps: 10, load: { type: "kg", value: 12 } }] }] },
      { type: "single", exercises: [{ exerciseId: "pl", name: "Plancha", sets: [{ durationS: 45 }] }] },
    ],
  } as never);

  it("busca la siguiente serie y lo que toca", () => {
    expect(nextLiveSet(live)).toEqual({ exercise: "Sentadilla búlgara", set: { n: 1, of: 2 }, detail: "12 kg × 10", doneSets: 0, totalSets: 3 });
    const first = live.blocks[0]!.exercises[0]!;
    const after = { ...live, blocks: [{ ...live.blocks[0]!, exercises: [{ ...first, sets: first.sets.map((s) => ({ ...s, done: true })) }] }, live.blocks[1]!] };
    expect(nextLiveSet(after)).toMatchObject({ exercise: "Plancha", detail: "45 s", doneSets: 2 });
  });

  it("enseña el descanso solo mientras dura y sin nulls", () => {
    const now = Date.parse("2026-12-19T17:00:00Z");
    const base = { id: "w1", title: "Fuerza tren inferior", startedAt: "2026-12-19T16:30:00Z", pausedMs: 60_000, pausedAt: null, live, skipped: [] };
    const resting = strengthLiveProps({ ...base, rest: { until: now + 30_000, total: 90 } }, now);
    expect(resting).toMatchObject({ exercise: "Sentadilla búlgara", setLine: "Serie 1 de 2 · 12 kg × 10", sets: "0 de 3 series", restUntil: now + 30_000, restTotal: 90 });
    expect(resting.clockFrom).toBe(Date.parse("2026-12-19T16:31:00Z"));
    const over = strengthLiveProps({ ...base, rest: { until: now - 1, total: 90 } }, now);
    expect(over).toMatchObject({ restUntil: 0, restTotal: 0, pausedAt: 0 });
    expect(JSON.stringify(over)).not.toContain("null");
  });
});
