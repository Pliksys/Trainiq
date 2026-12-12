import { describe, expect, it } from "vitest";
import {
  strengthSequence,
  videoEmbed,
  bestVdot,
  estimateAt,
  estimateHistory,
  fitCriticalPower,
  powerEnvelope,
  predictRaces,
  runPaceFromSource,
  thresholdPaceFromVdot,
  usableBests,
  vdotFromRace,
  activityTss,
  swimmingTimeS,
  addDays,
  computePmc,
  compliance,
  zoneDraft,
  zoneDraftPatch,
  zoneSetView,
  absoluteTarget,
  actualTimeInZones,
  formatAbsoluteTarget,
  plannedTimeInZones,
  targetZoneNames,
  bestAverages,
  bestTimes,
  describeSet,
  describeTarget,
  estimateStructure,
  formatDuration,
  normalizedPower,
  parsePace,
  startOfWeek,
  summarizeStrength,
  WorkoutStructure,
  ZoneSettings,
  THRESHOLD_FORMULAS,
  computeZones,
  criticalPower,
  resolveThresholds,
  zoneBandsFor,
  type StrengthWorkout,
} from "../src/index.js";

describe("fechas", () => {
  it("lunes de la semana", () => {
    expect(startOfWeek("2026-12-04")).toBe("2026-11-30"); // viernes
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30"); // domingo
    expect(startOfWeek("2026-11-30")).toBe("2026-11-30");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("TSS", () => {
  it("1 h a FTP = 100 TSS", () => {
    const r = activityTss({ sport: "bike", durationS: 3600, normalizedPower: 250 }, { ftp: 250 });
    expect(r).toEqual({ tss: 100, intensityFactor: 1, method: "power" });
  });

  it("rTSS por ritmo", () => {
    // 10 km en 50 min con umbral 4:10/km -> IF = 250/300
    const r = activityTss({ sport: "run", durationS: 3000, distanceM: 10_000 }, { thresholdPace: 250 });
    expect(r.method).toBe("pace");
    expect(r.intensityFactor).toBeCloseTo(0.833, 3);
    expect(r.tss).toBeCloseTo(57.9, 1);
  });

  it("sTSS usa IF³", () => {
    const r = activityTss({ sport: "swim", durationS: 3600, distanceM: 3000 }, { css: 100 });
    expect(r.intensityFactor).toBeCloseTo(0.833, 3);
    expect(r.tss).toBeCloseTo(57.9, 1);
  });

  it("cae a pulso y luego a estimado", () => {
    // Piscina: el sTSS cuenta solo el tiempo nadando (vueltas con distancia), sin descansos.
    const laps = [{ distanceM: 200, durationS: 220 }, { distanceM: 0, durationS: 40 }, { distanceM: 100, durationS: 110 }];
    expect(swimmingTimeS(laps)).toBe(330);
    expect(swimmingTimeS([{ distanceM: 0, durationS: 30 }])).toBeNull();
    // Caso real (11/12): 1625 m en 1839 s nadando con CSS 2:00/100m → IF 1,06 y ~63 sTSS (TP: 64).
    const swim = activityTss({ sport: "swim", durationS: 1839, distanceM: 1625 }, { css: 120 });
    expect(swim.intensityFactor).toBeCloseTo(1.06, 2);
    expect(swim.tss).toBeGreaterThan(60);
    expect(activityTss({ sport: "bike", durationS: 3600, avgHr: 150 }, { lthr: 165 }).method).toBe("heart_rate");
    expect(activityTss({ sport: "strength", durationS: 3600 }, {}).method).toBe("estimated");
  });

  it("potencia normalizada de potencia constante = media", () => {
    expect(normalizedPower(Array(120).fill(200))).toBeCloseTo(200);
  });
});

describe("estructura", () => {
  const structure = WorkoutStructure.parse({
    primaryMetric: "power",
    items: [
      { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.7 } },
      {
        type: "repeat",
        count: 4,
        steps: [
          { type: "step", kind: "active", duration: { type: "time", seconds: 300 }, target: { metric: "power", unit: "pct_ftp", low: 1.0, high: 1.0 } },
          { type: "step", kind: "recovery", duration: { type: "time", seconds: 180 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.5 } },
        ],
      },
      { type: "step", kind: "cooldown", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.5 } },
    ],
  });

  it("estima duración y TSS", () => {
    const e = estimateStructure(structure, "bike", { ftp: 250 });
    expect(e.durationS).toBe(600 + 4 * 480 + 600);
    // 10' a 0.6 + 20' a 1.0 + 12' a 0.5 + 10' a 0.5
    const expected = ((600 * 0.36 + 1200 * 1 + 720 * 0.25 + 600 * 0.25) / 3600) * 100;
    expect(e.tss).toBeCloseTo(expected, 1);
  });

  it("pasos por distancia con ritmo", () => {
    const run = WorkoutStructure.parse({
      primaryMetric: "pace",
      items: [{ type: "step", kind: "active", duration: { type: "distance", meters: 1000 }, target: { metric: "pace", unit: "pace", low: 240, high: 240 } }],
    });
    const e = estimateStructure(run, "run", { thresholdPace: 240 });
    expect(e.durationS).toBe(240);
    expect(e.intensityFactor).toBe(1);
  });
});

describe("fuerza", () => {
  it("resume series, reps y tonelaje", () => {
    const w: StrengthWorkout = {
      blocks: [
        { type: "single", exercises: [{ exerciseId: "squat", sets: [{ setType: "working", reps: 5, load: { type: "kg", value: 100 }, restS: 120 }, { setType: "working", reps: 5, load: { type: "kg", value: 100 }, restS: 120 }] }] },
        {
          type: "superset",
          rounds: 3,
          restBetweenRoundsS: 90,
          exercises: [
            { exerciseId: "pullup", sets: [{ setType: "working", reps: 8, load: { type: "bodyweight" } }] },
            { exerciseId: "pushup", sets: [{ setType: "working", reps: 15 }] },
          ],
        },
      ],
    };
    const s = summarizeStrength(w);
    expect(s.totalSets).toBe(2 + 6);
    expect(s.totalReps).toBe(10 + 3 * 23);
    expect(s.volumeKg).toBe(1000);
    expect(s.exerciseIds).toEqual(["squat", "pullup", "pushup"]);
    expect(s.durationS).toBe(Math.round(10 * 3.5 + 240 + 3 * 23 * 3.5 + 2 * 90));
  });
});

describe("descripciones", () => {
  it("objetivos y series legibles", () => {
    expect(describeTarget({ metric: "power", unit: "pct_ftp", low: 0.88, high: 0.94 })).toBe("88–94 % FTP");
    expect(describeTarget({ metric: "heart_rate", unit: "zone", low: 2, high: 2 })).toBe("Z2 pulso");
    expect(describeTarget({ metric: "pace", unit: "pace", low: 285, high: 270 }, "run")).toBe("4:30–4:45 /km");
    expect(describeTarget({ metric: "pace", unit: "pace", low: 95, high: 95 }, "swim")).toBe("1:35 /100m");
    expect(describeSet({ setType: "working", reps: 8, load: { type: "kg", value: 60 }, restS: 90 })).toBe("8 reps · 60 kg · desc. 1:30");
  });
});

describe("cumplimiento", () => {
  it("colores de TrainingPeaks por duración, distancia o TSS", () => {
    expect(compliance({ durationS: 4158 }, { durationS: 1747, distanceM: 1750 })).toEqual({ basis: "duration", pct: 42, color: "orange" });
    expect(compliance({ durationS: 3600 }, { durationS: 3300 }).color).toBe("green");
    expect(compliance({ durationS: 3600 }, { durationS: 2400 }).color).toBe("yellow");
    expect(compliance({ durationS: 3600 }, { durationS: 5500 }).color).toBe("orange");
    expect(compliance({ distanceM: 10000 }, { durationS: 3000, distanceM: 10500 })).toMatchObject({ basis: "distance", pct: 105, color: "green" });
    expect(compliance({ tss: 80 }, { tss: 60 })).toMatchObject({ basis: "tss", pct: 75, color: "yellow" });
    expect(compliance({}, { durationS: 100 })).toEqual({ basis: null, pct: null, color: "green" });
  });

  it("mejores medias y tiempos", () => {
    const t = Array.from({ length: 601 }, (_, i) => i);
    const power = t.map((i) => (i >= 100 && i < 160 ? 400 : 200));
    const best = bestAverages(t, power, [60, 300, 1200]);
    expect(best.map((b) => b.durationS)).toEqual([60, 300]);
    expect(best[0]!.value).toBeCloseTo(400, 0);
    expect(best[1]!.value).toBeCloseTo(200 + (60 * 200) / 300, 0);
    const dist = t.map((i) => i * 4); // 4 m/s
    expect(bestTimes(t, dist, [1000, 5000])).toEqual([{ distanceM: 1000, timeS: 250 }]);
  });
});

describe("PMC", () => {
  it("CTL y ATL convergen al TSS constante", () => {
    const tss: Record<string, number> = {};
    for (let i = 0; i < 400; i++) tss[addDays("2025-01-01", i)] = 100;
    const pmc = computePmc(tss, "2025-01-01", addDays("2025-01-01", 399));
    const last = pmc.at(-1)!;
    expect(last.ctl).toBeGreaterThan(99);
    expect(last.atl).toBeCloseTo(100, 0);
    expect(Math.abs(last.tsb)).toBeLessThan(1);
    expect(pmc[0]).toEqual({ date: "2025-01-01", tss: 100, ctl: 2.4, atl: 14.3, tsb: 0 });
  });
});

describe("formato", () => {
  it("duración y ritmo", () => {
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(65)).toBe("1:05");
    expect(parsePace("4:30")).toBe(270);
    expect(parsePace("4:75")).toBeNull();
  });
});

describe("zonas", () => {
  const zones = ZoneSettings.parse({
    power: [
      { sport: "default", method: "coggan" },
      { sport: "run", method: "stryd", threshold: 300 },
    ],
    hr: [
      { sport: "default", method: "friel_run" },
      { sport: "bike", method: "friel_bike", lthr: 160 },
    ],
    pace: [{ sport: "swim", method: "css", threshold: 100 }],
  });

  it("valida modelos y disciplinas repetidas", () => {
    expect(ZoneSettings.safeParse({ power: [{ sport: "bike", method: "friel_run" }] }).success).toBe(false);
    expect(ZoneSettings.safeParse({ hr: [{ sport: "run", method: "coggan_hr" }, { sport: "run", method: "max_hr" }] }).success).toBe(false);
    expect(ZoneSettings.safeParse({ hr: [{ sport: "run", method: "custom" }] }).success).toBe(false);
  });

  it("resuelve los umbrales por disciplina", () => {
    const base = { ftp: 250, lthr: 170, thresholdPace: 240, css: 110 };
    expect(resolveThresholds(base, zones, "bike")).toMatchObject({ ftp: 250, lthr: 160 });
    expect(resolveThresholds(base, zones, "mtb")).toMatchObject({ ftp: 250, lthr: 160 });
    expect(resolveThresholds(base, zones, "run")).toMatchObject({ ftp: 300, lthr: 170, thresholdPace: 240 });
    expect(resolveThresholds(base, zones, "row").ftp).toBeNull(); // el FTP de bici no vale para remo
    expect(resolveThresholds(base, zones, "swim").css).toBe(100);
  });

  it("calcula zonas absolutas", () => {
    const power = zoneBandsFor("power", zones, "run");
    expect(power.method).toBe("stryd");
    expect(computeZones(power.basis, power.bands, { threshold: 300 })![0]).toEqual({ name: "Z1 Easy", min: 195, max: 240 });
    const hr = zoneBandsFor("hr", zones, "default");
    expect(computeZones(hr.basis, hr.bands, { lthr: 170 })!.at(-1)).toMatchObject({ min: 182, max: null });
    const k = zoneBandsFor("hr", { hr: [{ sport: "default", method: "karvonen" }], power: [], pace: [] }, "run");
    expect(computeZones(k.basis, k.bands, { maxHr: 190, restHr: 50 })![0]).toMatchObject({ min: 120, max: 134 });
    expect(computeZones(k.basis, k.bands, { maxHr: 190 })).toBeNull();
    // Natación: la CSS por defecto usa el modelo de CSS.
    expect(zoneBandsFor("pace", null, "swim").method).toBe("css");
  });

  it("usa la CP de carrera para el TSS con potencia", () => {
    const r = activityTss({ sport: "run", durationS: 3600, distanceM: 12_000, normalizedPower: 300 }, { thresholdPace: 240, zones });
    expect(r.method).toBe("power");
    expect(r.tss).toBeCloseTo(100, 0);
    // Sin disciplina de potencia, la carrera sigue por ritmo.
    expect(activityTss({ sport: "run", durationS: 3600, distanceM: 12_000, normalizedPower: 300 }, { ftp: 250, thresholdPace: 300 }).method).toBe("pace");
  });

  it("fórmulas de umbral", () => {
    const f = (id: string) => THRESHOLD_FORMULAS.find((x) => x.id === id)!;
    expect(f("ftp_20").compute({ p: 300 })).toBe(285);
    expect(f("ftp_ramp").compute({ p: 400 })).toBe(300);
    expect(criticalPower(400, 180, 340, 540)!.cp).toBe(310);
    expect(f("stryd_3_9").compute({ p1: 400, p2: 340 })).toBe(310);
    expect(f("css_400_200").compute({ t400: 360, t200: 170 })).toBe(95);
    expect(f("max_tanaka").compute({ age: 40 })).toBe(180);
    // Un 10K en 40:00 → umbral algo más lento que 4:00/km.
    const p = f("pace_riegel").compute({ d: 10_000, t: 2400 })!;
    expect(p).toBeGreaterThan(245);
    expect(p).toBeLessThan(260);
  });

  it("estima pasos por zona con las zonas del atleta", () => {
    const s = WorkoutStructure.parse({
      primaryMetric: "power",
      items: [{ type: "step", kind: "active", duration: { type: "time", seconds: 3600 }, target: { metric: "power", unit: "zone", low: 3, high: 3 } }],
    });
    // Stryd Z3 = 90-100 % → IF 0,95.
    expect(estimateStructure(s, "run", { zones }).intensityFactor).toBeCloseTo(0.95, 2);
  });
});

describe("objetivos absolutos y zonas", () => {
  const ath = { ftp: 250, lthr: 170, maxHr: 190, restHr: 50, thresholdPace: 240, css: 110, zones: null };
  const abs = (t: Parameters<typeof absoluteTarget>[0], sport: "bike" | "run") => {
    const a = absoluteTarget(t, sport, ath)!;
    return [formatAbsoluteTarget(a), targetZoneNames(a, sport, ath)];
  };
  it("pasa % FTP, % ritmo umbral y zona a valores del atleta", () => {
    expect(abs({ metric: "power", unit: "pct_ftp", low: 0.55, high: 0.65 }, "bike")).toEqual(["138–163 W", "Z1 Recuperación activa – Z2 Resistencia"]);
    expect(abs({ metric: "power", unit: "zone", low: 2, high: 2 }, "bike")).toEqual(["140–190 W", "Z2 Resistencia"]);
    expect(abs({ metric: "pace", unit: "pct_threshold_pace", low: 0.8, high: 0.85 }, "run")).toEqual(["5:00–4:42 /km", "Z2 Aeróbico"]);
    expect(absoluteTarget({ metric: "rpe", unit: "rpe", low: 5, high: 6 }, "bike", ath)).toBeNull();
  });
  it("reparte el tiempo planificado y el realizado por zonas", () => {
    const st = WorkoutStructure.parse({
      primaryMetric: "power",
      items: [
        { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "pct_ftp", low: 0.5, high: 0.6 } },
        { type: "repeat", count: 3, steps: [{ type: "step", kind: "active", duration: { type: "time", seconds: 720 }, target: { metric: "power", unit: "pct_ftp", low: 0.88, high: 0.93 } }] },
      ],
    });
    expect(plannedTimeInZones(st, "bike", ath)!.zones.map((z) => z.seconds)).toEqual([600, 0, 2160, 0, 0, 0, 0]);
    expect(actualTimeInZones("power", [0, 1, 2, 3, 4], [100, 200, 240, 300, null], "bike", ath)!.zones.map((z) => z.seconds)).toEqual([1, 0, 1, 1, 1, 0, 0]);
  });
});

describe("editor de zonas", () => {
  it("borrador con «por defecto», CSS como natación y patch de vuelta", () => {
    const d = zoneDraft({ ftp: 240, lthr: 171, css: 95 }, { hr: [], power: [{ sport: "run", method: "stryd", threshold: 300 }], pace: [] });
    expect(d.zones.power.map((s) => s.sport)).toEqual(["default", "run"]);
    expect(d.zones.pace.find((s) => s.sport === "swim")).toMatchObject({ threshold: 95 });
    const run = zoneSetView("power", d.zones.power[1]!, d);
    expect(run.threshold).toBe(300);
    expect(zoneSetView("power", d.zones.power[0]!, d).threshold).toBe(240);
    const patch = zoneDraftPatch(d);
    expect(patch.css).toBe(95);
    expect(patch.zones.power[0]).toEqual({ sport: "default", method: "coggan", custom: null });
  });
});

describe("Rendimiento", () => {
  it("ajusta CP y W′ con el modelo de 2 parámetros", () => {
    // Curva sintética de CP 300 W y W′ 20 kJ.
    const curve = [60, 180, 300, 600, 1200, 3600].map((t) => ({ durationS: t, power: 300 + 20000 / t }));
    const fit = fitCriticalPower(curve)!;
    expect(fit.cp).toBe(300);
    expect(fit.wPrime).toBe(20000);
    expect(fit.points.map((p) => p.durationS)).toEqual([180, 300, 600, 1200]);
    // Sin un esfuerzo de 10 min o más no hay CP.
    expect(fitCriticalPower(curve.filter((p) => p.durationS < 600))).toBeNull();
  });

  it("toma lo mejor de cada duración entre actividades", () => {
    expect(powerEnvelope([[{ durationS: 300, power: 280 }], [{ durationS: 300, power: 300 }, { durationS: 600, power: 260 }]])).toEqual([
      { durationS: 300, power: 300 },
      { durationS: 600, power: 260 },
    ]);
  });

  it("VDOT y predicciones como las tablas de Daniels", () => {
    // 5K en 19:57 ≈ VDOT 50.
    const v = vdotFromRace(5000, 19 * 60 + 57);
    expect(v).toBeCloseTo(50, 0);
    const p = Object.fromEntries(predictRaces(50).map((r) => [r.key, r.timeS]));
    expect(Math.abs(p["10k"]! - (41 * 60 + 21))).toBeLessThan(15);
    expect(Math.abs(p.half! - (91 * 60 + 35))).toBeLessThan(40);
    expect(Math.abs(p.marathon! - (3 * 3600 + 10 * 60 + 49))).toBeLessThan(90);
    // Ritmo T de VDOT 50 ≈ 4:15/km.
    expect(Math.abs(thresholdPaceFromVdot(50) - 255)).toBeLessThan(4);
    expect(runPaceFromSource("pred_10k", 50)).toBeLessThan(runPaceFromSource("vdot_t", 50));
  });

  it("descarta distancias cortas y velocidades imposibles", () => {
    expect(bestVdot([{ distanceM: 1000, timeS: 150 }])).toBeNull();
    expect(bestVdot([{ distanceM: 5000, timeS: 500 }])).toBeNull();
    // 5K en 20:00 (VDOT ~49,8) vale más que 10K en 42:00 (~49,2).
    expect(bestVdot([{ distanceM: 5000, timeS: 1200 }, { distanceM: 10000, timeS: 2520 }])!.effort.distanceM).toBe(5000);
  });

  it("no cuenta las carreras con tramos imposibles (multideporte con la bici dentro)", () => {
    const duathlon = {
      activityId: "elche",
      date: "2026-11-15",
      family: "run" as const,
      power: [180, 300, 600, 1200].map((t) => ({ durationS: t, power: 400 })),
      // 10 km en 17:11 corriendo: es el tramo de bici.
      efforts: [{ distanceM: 5000, timeS: 1250 }, { distanceM: 10000, timeS: 1031 }],
    };
    expect(usableBests(duathlon)).toMatchObject({ power: [], efforts: [] });
    const e = estimateAt([duathlon], "2026-11-20");
    expect(e.runCp).toBeNull();
    expect(e.vdot).toBeNull();
    // Una carrera normal se queda como está.
    const ok = { ...duathlon, efforts: [{ distanceM: 5000, timeS: 1250 }] };
    expect(usableBests(ok)).toBe(ok);
  });

  it("estima en ventanas de 90 días", () => {
    const run = (date: string, cp: number, fiveK: number) => ({
      activityId: date,
      date,
      family: "run" as const,
      power: [180, 300, 600, 1200].map((t) => ({ durationS: t, power: cp + 15000 / t })),
      efforts: [{ distanceM: 5000, timeS: fiveK }],
    });
    const rows = [run("2026-01-10", 280, 1260), run("2026-04-20", 300, 1197)];
    const e = estimateAt(rows, "2026-05-01");
    // ±1 W por el redondeo de la curva a vatios enteros.
    expect(Math.abs(e.runCp!.cp - 300)).toBeLessThanOrEqual(1);
    expect(e.vdot!.activityId).toBe("2026-04-20");
    // El 10 de enero ya queda fuera a 1 de mayo, pero cuenta a 1 de marzo.
    expect(Math.abs(estimateAt(rows, "2026-03-01").runCp!.cp - 280)).toBeLessThanOrEqual(1);
    const h = estimateHistory(rows, "2026-05-01", 20);
    expect(h).toHaveLength(20);
    expect(h.at(-1)!.runCp).toBe(e.runCp!.cp);
  });
});

describe("Fuerza: modo entrenamiento y vídeos", () => {
  it("ordena las series: simples seguidas y superseries por rondas", () => {
    const steps = strengthSequence({
      blocks: [
        { type: "single", exercises: [{ exerciseId: "sentadilla", name: "Sentadilla", sets: [{ setType: "working", reps: 5, restS: 120 }, { setType: "working", reps: 5, restS: 120 }] }] },
        {
          type: "superset",
          rounds: 2,
          restBetweenRoundsS: 90,
          exercises: [
            { exerciseId: "dominadas", name: "Dominadas", sets: [{ setType: "working", reps: 8 }] },
            { exerciseId: "fondos", name: "Fondos", sets: [{ setType: "working", reps: 10, restS: 15 }] },
          ],
        },
      ],
    });
    expect(steps.map((s) => `${s.name} ${s.label} ${s.restAfterS}`)).toEqual([
      "Sentadilla Serie 1/2 120",
      "Sentadilla Serie 2/2 120",
      "Dominadas Ronda 1/2 0",
      "Fondos Ronda 1/2 90",
      "Dominadas Ronda 2/2 0",
      "Fondos Ronda 2/2 0",
    ]);
  });

  it("incrusta YouTube, TikTok e Instagram y deja el resto como enlace", () => {
    expect(videoEmbed("https://youtu.be/dQw4w9WgXcQ?t=42").embedUrl).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42");
    expect(videoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ").embedUrl).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbed("https://youtube.com/shorts/abcdEFGH123").embedUrl).toBe("https://www.youtube-nocookie.com/embed/abcdEFGH123");
    expect(videoEmbed("https://www.tiktok.com/@coach/video/7234567890123456789").embedUrl).toBe("https://www.tiktok.com/embed/v2/7234567890123456789");
    expect(videoEmbed("https://www.instagram.com/reels/C1aBcD2eF3g/").embedUrl).toBe("https://www.instagram.com/reel/C1aBcD2eF3g/embed");
    expect(videoEmbed("https://vimeo.com/123")).toMatchObject({ source: "link", embedUrl: null });
    expect(videoEmbed("no es una url").source).toBe("link");
  });
});

import { toMapRideWorkout } from "../src/mapride.js";

describe("entreno de Trainiq → MapRide", () => {
  const athlete = { ftp: 250, lthr: 160 };
  it("potencia en fracción de FTP o vatios, pulso estimado y cadencia", () => {
    const w = toMapRideWorkout(
      {
        title: "Mixto",
        sport: "bike",
        structure: {
          primaryMetric: "power",
          items: [
            { type: "step", kind: "warmup", duration: { type: "time", seconds: 600 }, target: { metric: "power", unit: "watts", low: 140, high: 160 } },
            { type: "repeat", count: 2, steps: [{ type: "step", kind: "active", name: "Fuerza", duration: { type: "time", seconds: 120 }, target: { metric: "power", unit: "pct_ftp", low: 0.9, high: 0.95 }, secondaryTarget: { metric: "cadence", unit: "rpm", low: 60, high: 70 } }] },
            { type: "step", kind: "active", duration: { type: "time", seconds: 300 }, target: { metric: "heart_rate", unit: "bpm", low: 144, high: 144 } },
            { type: "step", kind: "active", duration: { type: "open" } },
          ],
        },
      },
      athlete,
    );
    expect(w.steps).toHaveLength(5);
    expect(w.steps[0]).toMatchObject({ target: { kind: "watts", start: 150 }, intensity: "warmup", label: "Calentamiento" });
    expect(w.steps[1]).toMatchObject({ target: { kind: "ftp", start: 0.925 }, cadenceRpm: 65, label: "Fuerza", repeat: { index: 1, of: 2 } });
    expect(w.steps[3]).toMatchObject({ target: { kind: "ftp", start: 0.9 }, label: "Intervalo (144 ppm)" });
    expect(w.steps[4]).toMatchObject({ durationS: 300, intensity: "free", target: { kind: "free" } });
  });
});

import { combineParts } from "../src/parts.js";

describe("entreno en varias partes", () => {
  it("suma tiempos, distancia y TSS y pondera pulso y potencia por el tiempo", () => {
    const t = combineParts([
      { durationS: 700, movingTimeS: 689, distanceM: 5976, tss: 9.7, intensityFactor: 0.71, avgHr: 123, avgPower: 168, normalizedPower: 171, maxHr: 140 },
      { durationS: 2300, movingTimeS: 2283, distanceM: 17178, tss: 35.7, intensityFactor: 0.75, avgHr: 147, avgPower: 180, normalizedPower: 180, maxHr: 160 },
    ]);
    expect(t).toMatchObject({ durationS: 3000, movingTimeS: 2972, distanceM: 23154, maxHr: 160 });
    expect(t.tss).toBeCloseTo(45.4, 5);
    expect(t.avgPower).toBeCloseTo((168 * 689 + 180 * 2283) / 2972, 5);
    expect(t.normalizedPower!).toBeGreaterThan(177);
    expect(t.intensityFactor).toBeCloseTo(Math.sqrt(45.4 / (100 * (2972 / 3600))), 2);
    expect(combineParts([{ durationS: 60 }])).toEqual({ durationS: 60 });
  });
});
