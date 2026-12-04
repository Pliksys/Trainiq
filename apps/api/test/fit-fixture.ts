import { Encoder, Profile } from "@garmin/fitsdk";

/** Genera un .fit de prueba: `minutes` minutos a potencia y pulso constantes. */
export function makeFit(opts: { start: Date; minutes: number; watts?: number; hr: number; sport?: string; speed?: number; serial?: number }): Uint8Array {
  const enc = new Encoder();
  const N = Profile.MesgNum as unknown as Record<"FILE_ID" | "RECORD" | "LAP" | "SESSION" | "ACTIVITY", number>;
  // Los tipos del SDK dependen del mesgNum literal; aquí basta con objetos sueltos.
  const write = (m: Record<string, unknown>) => enc.writeMesg(m as never);
  const seconds = opts.minutes * 60;
  const speed = opts.speed ?? 8.33;
  const end = new Date(opts.start.getTime() + seconds * 1000);
  write({ mesgNum: N.FILE_ID, type: "activity", manufacturer: "development", product: 0, timeCreated: opts.start, serialNumber: opts.serial ?? 1234 });
  for (let s = 0; s <= seconds; s++) {
    write({
      mesgNum: N.RECORD,
      timestamp: new Date(opts.start.getTime() + s * 1000),
      heartRate: opts.hr,
      ...(opts.watts ? { power: opts.watts } : {}),
      speed,
      distance: s * speed,
    });
  }
  write({ mesgNum: N.LAP, startTime: opts.start, timestamp: end, totalElapsedTime: seconds, totalTimerTime: seconds, totalDistance: seconds * speed, avgHeartRate: opts.hr, ...(opts.watts ? { avgPower: opts.watts } : {}) });
  write({
    mesgNum: N.SESSION,
    startTime: opts.start,
    timestamp: end,
    sport: opts.sport ?? "cycling",
    subSport: "generic",
    totalElapsedTime: seconds,
    totalTimerTime: seconds,
    totalDistance: seconds * speed,
    avgHeartRate: opts.hr,
    maxHeartRate: opts.hr,
    ...(opts.watts ? { avgPower: opts.watts } : {}),
  });
  write({ mesgNum: N.ACTIVITY, timestamp: end, numSessions: 1, totalTimerTime: seconds, type: "manual" });
  return enc.close();
}
