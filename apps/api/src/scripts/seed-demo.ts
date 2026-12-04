/**
 * Datos de demostración para desarrollo: usuario demo@trainiq.local / demodemo,
 * 4 meses de actividades, la semana planificada y una maratón.
 * Uso: DATABASE_URL=pglite:./data pnpm --filter @trainiq/api seed:demo
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addDays, today } from "@trainiq/core";
import { openDb } from "../db/client.js";
import { createManualActivity } from "../services/activities.js";
import { register } from "../services/auth.js";
import { createEvent } from "../services/events.js";
import { seedExercises } from "../services/exercises.js";
import { updateProfile } from "../services/profile.js";
import { createWorkout } from "../services/workouts.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const { db, close } = await openDb(process.env.DATABASE_URL ?? `pglite:${path.resolve(here, "../../data")}`);
await seedExercises(db);
const user = await register(db, { email: "demo@trainiq.local", password: "demodemo", name: "Demo" });
const ctx = { db, userId: user.id };
await updateProfile(ctx, { ftp: 260, lthr: 168, maxHr: 186, thresholdPace: 245, css: 95, weightKg: 70 });

const t = today();
// Pseudoaleatorio estable.
let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

for (let i = 120; i >= 1; i--) {
  const date = addDays(t, -i);
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  const build = 1 + (120 - i) / 200; // carga creciente
  const at = (h: number) => new Date(`${date}T${String(h).padStart(2, "0")}:00:00Z`).toISOString();
  if (dow === 1) continue; // lunes descanso
  if (dow === 2 || dow === 4) {
    await createManualActivity(ctx, { sport: "run", startTime: at(7), title: dow === 2 ? "Series" : "Rodaje", durationS: Math.round(3000 * build), distanceM: Math.round(10500 * build), avgHr: 150 + rnd() * 8 });
  }
  if (dow === 3 || dow === 6) {
    await createManualActivity(ctx, { sport: "bike", startTime: at(9), title: dow === 6 ? "Salida larga" : "Rodillo", durationS: Math.round((dow === 6 ? 10800 : 3600) * build), avgPower: dow === 6 ? 175 : 215, distanceM: (dow === 6 ? 85000 : 32000) * build, avgHr: 138 });
  }
  if (dow === 5) await createManualActivity(ctx, { sport: "swim", startTime: at(19), title: "Técnica", durationS: 2700, distanceM: 2400, rpe: 5 });
  if (dow === 0) await createManualActivity(ctx, { sport: "run", startTime: at(8), title: "Tirada larga", durationS: Math.round(5400 * build), distanceM: Math.round(17000 * build), avgHr: 145 });
  if (dow === 5 && rnd() > 0.3) await createManualActivity(ctx, { sport: "strength", startTime: at(18), title: "Fuerza", durationS: 2700, rpe: 6 });
}

const step = (kind: "warmup" | "active" | "recovery" | "cooldown", seconds: number, low: number, high: number, unit: "pct_ftp" | "pct_threshold_pace" = "pct_ftp") => ({
  type: "step" as const,
  kind,
  duration: { type: "time" as const, seconds },
  target: { metric: unit === "pct_ftp" ? ("power" as const) : ("pace" as const), unit, low, high },
});

for (let i = 0; i < 14; i++) {
  const date = addDays(t, i);
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (dow === 2) {
    await createWorkout(ctx, { date, sport: "run", title: "6x1000 a umbral", structure: { primaryMetric: "pace", items: [step("warmup", 900, 0.75, 0.8, "pct_threshold_pace"), { type: "repeat", count: 6, steps: [step("active", 240, 1.0, 1.03, "pct_threshold_pace"), step("recovery", 90, 0.6, 0.7, "pct_threshold_pace")] }, step("cooldown", 600, 0.7, 0.75, "pct_threshold_pace")] } });
  }
  if (dow === 3) {
    await createWorkout(ctx, { date, sport: "bike", title: "3x12' sweet spot", structure: { primaryMetric: "power", items: [step("warmup", 900, 0.55, 0.7), { type: "repeat", count: 3, steps: [step("active", 720, 0.88, 0.93), step("recovery", 300, 0.5, 0.55)] }, step("cooldown", 600, 0.5, 0.55)] } });
  }
  if (dow === 5) {
    await createWorkout(ctx, {
      date,
      sport: "strength",
      title: "Fuerza para corredores",
      strength: {
        blocks: [
          { type: "single", exercises: [{ exerciseId: "back-squat", name: "Sentadilla trasera con barra", sets: [1, 2, 3, 4].map(() => ({ setType: "working" as const, reps: 5, load: { type: "pct_1rm" as const, value: 0.8 }, restS: 150 })) }] },
          { type: "superset", rounds: 3, restBetweenRoundsS: 90, exercises: [
            { exerciseId: "bulgarian-split-squat", name: "Sentadilla búlgara", sets: [{ setType: "working", reps: 8, load: { type: "kg", value: 16 } }] },
            { exerciseId: "single-leg-calf-raise", name: "Elevación de talón a una pierna", sets: [{ setType: "working", reps: 15 }] },
          ] },
          { type: "circuit", rounds: 2, exercises: [
            { exerciseId: "plank", name: "Plancha frontal", sets: [{ setType: "working", durationS: 45 }] },
            { exerciseId: "copenhagen-plank", name: "Plancha Copenhague", sets: [{ setType: "working", durationS: 20 }] },
            { exerciseId: "dead-bug", name: "Dead bug", sets: [{ setType: "working", reps: 10 }] },
          ] },
        ],
      },
    });
  }
  if (dow === 0) await createWorkout(ctx, { date, sport: "run", title: "Tirada larga Z2", plannedDurationS: 6300, plannedTss: 95 });
  if (dow === 6) await createWorkout(ctx, { date, sport: "bike", title: "Salida larga", plannedDurationS: 12600, plannedTss: 170 });
}
await createEvent(ctx, { date: addDays(t, 45), name: "Maratón de Valencia", type: "race", priority: "A", sport: "run", distanceM: 42195, goal: "Bajar de 3:10" });
await createEvent(ctx, { date: addDays(t, 17), name: "Media maratón", type: "race", priority: "B", sport: "run", distanceM: 21097 });
await close();
console.log("Datos demo creados: demo@trainiq.local / demodemo");
