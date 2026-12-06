import { describe, expect, it } from "vitest";
import { selectTpWorkouts, tpStructure, tpToWorkout, type TpWorkout } from "../src/trainerplan.js";

const z = (zone: number) => ({ type: "pace_zone", zone });
const calidad = (type: string, id: number): TpWorkout => ({
  id,
  type,
  date: "2026-12-03",
  activity: "running",
  title: "CARRERA (8' + 10')",
  description: "10' z1\n10' z2\n4 a 8x1' progresivo",
  status: type === "workout" ? "completed" : "planned",
  planned: { duration_seconds: 4035 },
  steps: [
    { duration_seconds: 600, target: z(1) },
    { duration_seconds: 600, target: z(2) },
    { duration_seconds: 60, target: z(6), repeat: { id: 1, times: 8 } },
    { duration_seconds: 60, target: z(1), repeat: { id: 1, times: 8 } },
    { duration_seconds: 300, target: z(1) },
    { duration_seconds: 120, target: z(5), repeat: { id: 2, times: 5 } },
    { duration_seconds: 75, target: z(1), repeat: { id: 2, times: 5 } },
    { duration_seconds: 600, target: z(1) },
  ],
});
const week: TpWorkout[] = [
  { id: 1, type: "plan_workout", date: "2026-11-30", activity: "swimming", title: "NATACIÓN", planned: { distance_km: 2.3 }, steps: [{ distance_km: 2.3 }] },
  { id: 2, type: "plan_workout", date: "2026-11-30", activity: "gym", title: "FUERZA", steps: [] },
  calidad("workout", 21347300),
  calidad("plan_workout", 259157),
  { id: 4, type: "plan_workout", date: "2026-12-04", activity: "swimming", title: "NATACIÓN", planned: { distance_km: 2.4 }, steps: [{ distance_km: 2.4 }] },
  { id: 5, type: "workout", date: "2026-12-05", activity: "cycling", title: "CICLISMO", description: "2H - 2h50' RODAJE EN GRUPO", planned: { duration_seconds: 9000 }, steps: [{ duration_seconds: 9000 }] },
  { id: 6, type: "workout", date: "2026-12-06", activity: "running", title: "CARRERA - solo si corres Santa Pola-", status: "skipped", steps: [] },
  { id: 7, type: "plan_workout", date: "2026-12-06", activity: "cycling", title: "CICLISMO o LIBRE o COMODÍN", steps: [{}] },
];

describe("TrainerPlan", () => {
  it("elige carrera, natación del viernes y bici del sábado, sin duplicados ni saltados", () => {
    const sel = selectTpWorkouts(week, { run: [1, 2, 3, 4, 5, 6, 7], swim: [5], bike: [6] });
    expect(sel.map((w) => [w.date, w.activity, w.type])).toEqual([
      ["2026-12-03", "running", "workout"],
      ["2026-12-04", "swimming", "plan_workout"],
      ["2026-12-05", "cycling", "workout"],
    ]);
  });

  it("convierte los pasos con repeticiones y zonas", () => {
    const w = tpToWorkout(calidad("workout", 1));
    expect(w).toMatchObject({ sport: "run", title: "Carrera (8' + 10')", plannedDurationS: 4035 });
    const items = w.structure!.items;
    expect(w.structure!.primaryMetric).toBe("pace");
    expect(items.map((i) => (i.type === "repeat" ? `${i.count}x` : i.kind))).toEqual(["warmup", "active", "8x", "active", "5x", "cooldown"]);
    const rep = items[2]!;
    expect(rep.type === "repeat" && rep.steps.map((s) => [s.kind, s.target?.low])).toEqual([["active", 6], ["recovery", 1]]);
  });

  it("natación y bici en un paso; sin duración no hay estructura", () => {
    expect(tpToWorkout(week[4]!)).toMatchObject({ sport: "swim", title: "Natación", plannedDistanceM: 2400, structure: { items: [{ duration: { type: "distance", meters: 2400 } }] } });
    expect(tpToWorkout(week[5]!).structure!.items[0]).toMatchObject({ duration: { type: "time", seconds: 9000 } });
    expect(tpStructure([{}])).toBeNull();
  });
});
