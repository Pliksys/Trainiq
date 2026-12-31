/**
 * Datos de demostración para desarrollo: usuario demo@trainiq.local / demodemo,
 * 4 meses de actividades, la semana planificada y una maratón.
 * Uso: DATABASE_URL=pglite:./data pnpm --filter @trainiq/api seed:demo
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addDays, basePlanDays, clockPlus, eachDay, ffmOf, fitPlanDays, paceOptions, startOfWeek, today, type NutritionGoal, type PlanBasis } from "@trainiq/core";
import { openDb } from "../db/client.js";
import { eq } from "drizzle-orm";
import { activities, activityStreams, dailyMetrics, nutritionWeeks, weighIns, type Lap } from "../db/schema.js";
import { createManualActivity } from "../services/activities.js";
import { register } from "../services/auth.js";
import { createEvent } from "../services/events.js";
import { seedExercises } from "../services/exercises.js";
import { ciqualId, seedFoods } from "../services/foods.js";
import { addEntries, createRecipe, setTargets, type EntriesItems } from "../services/nutrition.js";
import { writeMenu } from "../services/nutritionMenu.js";
import { acceptPlan, preparePlan, setNutritionGoal } from "../services/nutritionPlan.js";
import { updateProfile } from "../services/profile.js";
import { AiService } from "../services/ai.js";
import { addWeighIn } from "../services/weight.js";
import { createWorkout } from "../services/workouts.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const { db, close } = await openDb(process.env.DATABASE_URL ?? `pglite:${path.resolve(here, "../../data")}`);
await seedExercises(db);
await seedFoods(db);
// El demo es el admin de la instalación local (ve «Admin» en el menú del perfil).
const user = await register(db, { email: "demo@trainiq.local", password: "demodemo", name: "Demo" }, "admin");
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

// Lo de hoy: series con GPS por el valle de Andorra (recorrido inventado), para que Inicio tenga recorrido,
// perfil y relieve.
{
  const done = await createManualActivity(ctx, { sport: "run", startTime: `${t}T07:00:00Z`, title: "Series junto al río", durationS: 3000, distanceM: 10400, avgHr: 148 });
  const laps: Lap[] = [];
  for (const [durationS, speed] of [[720, 3.1], ...Array.from({ length: 4 }, () => [[60, 4.7], [60, 2.8]]).flat(), [180, 3], ...Array.from({ length: 4 }, () => [[120, 4.4], [90, 2.8]]).flat(), [780, 3.1]] as [number, number][]) {
    laps.push({ startOffsetS: laps.reduce((a, l) => a + l.durationS, 0), durationS, distanceM: Math.round(durationS * speed), avgHr: null, maxHr: null, avgPower: null, avgSpeed: speed, avgCadence: null });
  }
  const n = laps.at(-1)!.startOffsetS + laps.at(-1)!.durationS;
  const speedAt = (s: number) => laps.find((l) => s < l.startOffsetS + l.durationS)?.avgSpeed ?? 3;
  let distance = 0;
  let hr = 95;
  const s = { t: [] as number[], distance: [] as number[], speed: [] as number[], hr: [] as number[], power: [] as number[], altitude: [] as number[], lat: [] as number[], lng: [] as number[] };
  for (let i = 0; i < n; i++) {
    const v = speedAt(i);
    distance += v;
    hr += (120 + (v - 2.8) * 26 - hr) / 45;
    const a = (i / n) * 2 * Math.PI;
    s.t.push(i);
    s.distance.push(Math.round(distance));
    s.speed.push(v);
    s.hr.push(Math.round(hr));
    s.power.push(Math.round(v * 80 + rnd() * 8));
    s.altitude.push(Math.round((1010 - Math.cos(a) * 45 + Math.sin(a * 4) * 6) * 10) / 10);
    s.lat.push(42.51 + 0.0095 * Math.sin(a) + 0.002 * Math.sin(3 * a));
    s.lng.push(1.53 + 0.016 * Math.cos(a) + 0.003 * Math.sin(2 * a));
  }
  await db.insert(activityStreams).values({ activityId: done.activity.id, data: s }).onConflictDoUpdate({ target: activityStreams.activityId, set: { data: s } });
  await db.update(activities).set({ laps, durationS: n, distanceM: Math.round(distance), avgSpeed: distance / n, avgPower: 268, elevationGainM: 112 }).where(eq(activities.id, done.activity.id));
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
// Métricas diarias de Garmin de los últimos 28 días (inventadas), con la noche y el día.
for (let i = 27; i >= 0; i--) {
  const date = addDays(t, -i);
  const sleepMin = Math.round(380 + rnd() * 90);
  const stepMin = 5;
  const n = Math.floor(sleepMin / stepMin) + 1;
  // Hipnograma: ciclos de ~90 min (profundo al principio, REM al final) y algún despertar.
  const levels: [number, number, 0 | 1 | 2 | 3][] = [];
  for (let at = 0, c = 0; at < sleepMin; c++) {
    const parts: [number, 0 | 1 | 2 | 3][] = [[10 + rnd() * 15, 1], [Math.max(5, 45 - c * 10 + rnd() * 10), 0], [20 + rnd() * 15, 1], [5 + c * 6 + rnd() * 8, 2]];
    if (rnd() < 0.5) parts.push([3 + rnd() * 10, 3]);
    for (const [len, ph] of parts) {
      const end = Math.min(sleepMin, Math.round(at + len));
      if (end > at) levels.push([at, end, ph]);
      at = end;
    }
  }
  const wave = (base: number, amp: number, k: number) => Array.from({ length: n }, (_, j) => Math.round((base + Math.sin(j / k) * amp + (rnd() - 0.5) * amp) * 10) / 10);
  const awake = levels.filter((l) => l[2] === 3).reduce((a, l) => a + l[1] - l[0], 0);
  const deep = levels.filter((l) => l[2] === 0).reduce((a, l) => a + l[1] - l[0], 0);
  const rem = levels.filter((l) => l[2] === 2).reduce((a, l) => a + l[1] - l[0], 0);
  const hrv = Math.round(44 + rnd() * 14);
  const rhr = Math.round(43 + rnd() * 5);
  const bbLow = Math.round(15 + rnd() * 15);
  const bbChange = Math.round(40 + rnd() * 30);
  const dayBb = Array.from({ length: 96 }, (_, j) => (j < 28 ? Math.min(100, bbLow + (bbChange * j) / 28) : Math.max(5, bbLow + bbChange - (j - 28) * 0.9)));
  const dayStress = Array.from({ length: 96 }, (_, j) => (j < 28 ? 12 + rnd() * 10 : 20 + rnd() * 35));
  const activeKcal = Math.round(400 + rnd() * 700);
  const minuteNow = new Date().getHours() * 60 + new Date().getMinutes();
  await db.insert(dailyMetrics).values({
    userId: user.id,
    date,
    sleepSeconds: (sleepMin - awake) * 60,
    deepSleepSeconds: deep * 60,
    remSleepSeconds: rem * 60,
    lightSleepSeconds: (sleepMin - awake - deep - rem) * 60,
    awakeSleepSeconds: awake * 60,
    sleepScore: Math.round(55 + rnd() * 35),
    sleepStart: "23:20",
    sleepEnd: clockPlus("23:20", sleepMin),
    bodyBatteryHigh: Math.round(bbLow + bbChange),
    bodyBatteryLow: bbLow,
    restingHr: rhr,
    hrvLastNight: hrv,
    hrvWeeklyAvg: 50,
    hrvStatus: hrv >= 46 ? "BALANCED" : "UNBALANCED",
    details: {
      day: { steps: Math.round(6000 + rnd() * 9000), stepGoal: 10000, activeKcal, totalKcal: activeKcal + Math.round(date === t ? (1900 * minuteNow) / 1440 : 1900), moderateMin: Math.round(rnd() * 40), vigorousMin: Math.round(rnd() * 60), intensityGoalMin: 150, floorsUp: Math.round(rnd() * 15), minHr: rhr - 3, maxHr: Math.round(140 + rnd() * 40), restingHr7d: 45, stressAvg: Math.round(20 + rnd() * 15), stressMax: Math.round(80 + rnd() * 18), bodyBatteryCharged: bbChange, bodyBatteryDrained: Math.round(50 + rnd() * 30), activeS: Math.round(5000 + rnd() * 4000), sedentaryS: Math.round(30000 + rnd() * 9000) },
      sleep: { awakeCount: Math.round(1 + rnd() * 4), restlessMoments: Math.round(20 + rnd() * 30), avgHr: rhr + 5, avgStress: Math.round(14 + rnd() * 8), respirationAvg: 14, respirationLow: 9, respirationHigh: 19, spo2Avg: 96, spo2Low: 88, bodyBatteryChange: bbChange, breathingDisruption: "NONE", scores: { duration: { qualifier: "FAIR" }, stress: { qualifier: "GOOD" }, awakeCount: { qualifier: "GOOD" }, deep: { qualifier: "EXCELLENT" }, light: { qualifier: "GOOD" }, rem: { qualifier: "POOR" }, restlessness: { qualifier: "FAIR" } } },
      hrv: { max5Min: hrv + 20, baseline: { lowUpper: 40, balancedLow: 44, balancedUpper: 56 } },
      readiness: { score: Math.round(30 + rnd() * 60), level: "MODERATE", recoveryTimeMin: Math.round(rnd() * 1800), factors: { sleep: 70, hrv: 80, recovery: 60 } },
    },
    series: {
      night: { stepMin, levels, hr: wave(rhr + 6, 4, 8), hrv: wave(hrv, 10, 5), resp: wave(14, 2, 6), spo2: wave(95, 2, 9), stress: wave(18, 8, 7) },
      day: { stepMin: 15, bodyBattery: dayBb.map(Math.round), stress: dayStress.map(Math.round) },
    },
  });
}

// Pesajes de la báscula de los últimos 90 días (inventados): el último, hoy.
await updateProfile(ctx, { heightCm: 175, birthDate: "1990-05-10", gender: "male" });
await db.delete(weighIns);
for (let i = 89; i >= 0; i--) {
  if (i && rnd() < 0.3) continue;
  const measuredAt = new Date(Date.now() - i * 86_400_000 - 60_000).toISOString();
  await addWeighIn(ctx, { weightKg: Math.round((71.5 + i * 0.02 + (rnd() - 0.5)) * 20) / 20, impedance: Math.round(470 + i * 0.4 + rnd() * 20), measuredAt, source: "scale" });
}

// Nutrición: una receta y el diario de las tres últimas semanas (hoy, sin merienda ni cena).
await setTargets(ctx, { protein: 140, carbs: 250, fat: 70, addTraining: true, trainingMacro: "carbs" });
const recipe = await createRecipe(ctx, {
  name: "Lentejas con verduras",
  servings: 4,
  notes: "Sofreír la cebolla y el tomate, añadir las lentejas y cubrir de agua. 40 min a fuego suave.",
  items: [
    { foodId: ciqualId(20504), amount: 320 },
    { foodId: ciqualId(20034), amount: 150 },
    { foodId: ciqualId(20047), amount: 240 },
    { foodId: ciqualId(4008), amount: 300 },
    { foodId: ciqualId(17270), amount: 40 },
  ],
});
const food = (code: number, amount: number) => ({ foodId: ciqualId(code), amount });
const breakfast: EntriesItems = [food(9311, 60), food(19041, 250), food(13005, 120)];
const midmorning: EntriesItems = [food(7110, 80), food(28845, 30), food(17270, 10)];
const snack: EntriesItems = [food(19644, 250), food(15005, 30)];
for (let i = 20; i >= 0; i--) {
  const date = addDays(t, -i);
  await addEntries(ctx, { date, meal: "breakfast", items: breakfast });
  await addEntries(ctx, { date, meal: "midmorning", items: midmorning });
  await addEntries(ctx, { date, meal: "lunch", items: i % 3 === 0 ? [{ recipeId: recipe.id, servings: 1.5 }, food(7000, 80)] : [food(9810, 100 + 20 * (i % 2)), food(36017, 200), food(20169, 100), food(17270, 10)] });
  if (!i) continue;
  await addEntries(ctx, { date, meal: "snack", items: i === 4 ? [{ name: "Trozo de tarta", kcal: 380, protein: 6, carbs: 45, fat: 19 }] : snack });
  await addEntries(ctx, { date, meal: "dinner", items: [food(26036, 150), food(4003, 250), food(20006, 200), food(17270, 10)] });
}

// Plan de nutrición: tres semanas hechas, la de hoy en marcha y la siguiente propuesta con su revisión.
const goal: NutritionGoal = { direction: "lose", targetKg: 69, weeklyKg: paceOptions("lose", 71.5)[0]!.weeklyKg, avoid: "", notes: "" };
await setNutritionGoal(ctx, goal);
const basis: PlanBasis = { weightKg: 71.8, ffmKg: ffmOf(71.8, null, "male"), maintenanceKcal: 2150, correctionKcal: 0 };
const monday = startOfWeek(t);
for (const n of [3, 2, 1]) {
  const weekStart = addDays(monday, -7 * n);
  const input = eachDay(weekStart, addDays(weekStart, 6)).map((date) => ({ date, trainingKcal: 0 }));
  const days = fitPlanDays(goal, basis, input, basePlanDays(goal, input), []);
  await db.insert(nutritionWeeks).values({ userId: user.id, weekStart, active: { direction: "lose", reached: false, basis, days, summary: "Recorte suave y repartido.", reply: "", review: null } });
}
const ai = new AiService({});
await preparePlan(ctx, ai, { week: monday });
await acceptPlan(ctx, monday);
await preparePlan(ctx, ai, { week: addDays(monday, 7) });

// Menú de casa de lo que queda de semana (valores estimados inventados).
const dishes: [string, number, number, number, number][] = [
  ["Crema de calabacín", 210, 6, 20, 12],
  ["Arroz con pollo", 620, 38, 78, 16],
  ["Tortilla de patatas", 480, 20, 34, 29],
  ["Garbanzos con espinacas", 520, 24, 62, 18],
  ["Salmón al horno con patata", 590, 40, 38, 30],
  ["Macarrones con carne", 680, 36, 84, 21],
  ["Ensalada con huevo", 330, 18, 14, 22],
];
const dish = (i: number) => {
  const [name, kcal, protein, carbs, fat] = dishes[i % dishes.length]!;
  return { name, per: { kcal, protein, carbs, fat } };
};
await writeMenu(
  ctx,
  eachDay(t, addDays(monday, 6)).flatMap((date, i) => [
    { date, meal: "lunch" as const, ...dish(2 * i + 1) },
    { date, meal: "dinner" as const, ...dish(2 * i) },
    { date, meal: "dinner" as const, home: false, foodId: ciqualId(7000), amount: 60 },
    { date, meal: "snack" as const, home: false, foodId: ciqualId(19644), amount: 250 },
    ...(i ? [{ date, meal: "breakfast" as const, home: false, foodId: ciqualId(9311), amount: 60 }, { date, meal: "breakfast" as const, home: false, foodId: ciqualId(19041), amount: 250 }, { date, meal: "midmorning" as const, home: false, foodId: ciqualId(13005), amount: 120 }] : []),
  ]),
);

await close();
console.log("Datos demo creados: demo@trainiq.local / demodemo");
