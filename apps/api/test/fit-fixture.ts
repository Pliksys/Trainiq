import { Encoder, Profile } from "@garmin/fitsdk";

/** Genera un .fit de prueba: `minutes` minutos a potencia y pulso constantes. */
export function makeFit(opts: {
  start: Date;
  minutes: number;
  watts?: number;
  hr: number;
  sport?: string;
  speed?: number;
  serial?: number;
  /** Potencia solo en un campo de Connect IQ «Power» (como Stryd), no en el estándar. */
  ciqPower?: number;
  subSport?: string;
  /** Fuerza hecha siguiendo un entreno del reloj: sus series activas (con un descanso entre ellas). */
  sets?: { reps?: number; weight?: number; duration: number }[];
}): Uint8Array {
  // Campo de desarrollador como el de Stryd: «Power» en vatios.
  const ciq = {
    developerDataIdMesg: { mesgNum: 207, developerDataIndex: 0, applicationVersion: 1 },
    fieldDescriptionMesg: { mesgNum: 206, developerDataIndex: 0, fieldDefinitionNumber: 0, fitBaseTypeId: 132, fieldName: "Power", units: "Watts", nativeMesgNum: 20 },
  };
  const enc = new Encoder(opts.ciqPower ? { fieldDescriptions: { 0: ciq } } : undefined);
  const N = Profile.MesgNum as unknown as Record<"FILE_ID" | "RECORD" | "LAP" | "SESSION" | "ACTIVITY" | "WORKOUT" | "SET", number>;
  // Los tipos del SDK dependen del mesgNum literal; aquí basta con objetos sueltos.
  const write = (m: Record<string, unknown>) => enc.writeMesg(m as never);
  const seconds = opts.minutes * 60;
  const speed = opts.speed ?? 8.33;
  const end = new Date(opts.start.getTime() + seconds * 1000);
  write({ mesgNum: N.FILE_ID, type: "activity", manufacturer: "development", product: 0, timeCreated: opts.start, serialNumber: opts.serial ?? 1234 });
  if (opts.ciqPower) {
    write(ciq.developerDataIdMesg);
    write(ciq.fieldDescriptionMesg);
  }
  for (let s = 0; s <= seconds; s++) {
    write({
      mesgNum: N.RECORD,
      timestamp: new Date(opts.start.getTime() + s * 1000),
      heartRate: opts.hr,
      ...(opts.watts ? { power: opts.watts } : {}),
      ...(opts.ciqPower ? { developerFields: { 0: opts.ciqPower } } : {}),
      speed,
      distance: s * speed,
      temperature: s < seconds / 2 ? 18 : 22,
    });
  }
  if (opts.sets) {
    write({ mesgNum: N.WORKOUT, sport: "training", subSport: "strengthTraining", wktName: "Fuerza", numValidSteps: opts.sets.length });
    let t = opts.start.getTime();
    for (const x of opts.sets) {
      write({ mesgNum: N.SET, timestamp: new Date(t + x.duration * 1000), startTime: new Date(t), duration: x.duration, setType: "active", ...(x.reps != null ? { repetitions: x.reps } : {}), ...(x.weight != null ? { weight: x.weight } : {}) });
      t += x.duration * 1000;
      write({ mesgNum: N.SET, timestamp: new Date(t + 30_000), startTime: new Date(t), duration: 30, setType: "rest" });
      t += 30_000;
    }
  }
  write({ mesgNum: N.LAP, startTime: opts.start, timestamp: end, totalElapsedTime: seconds, totalTimerTime: seconds, totalDistance: seconds * speed, avgHeartRate: opts.hr, ...(opts.watts ? { avgPower: opts.watts } : {}) });
  write({
    mesgNum: N.SESSION,
    startTime: opts.start,
    timestamp: end,
    sport: opts.sport ?? "cycling",
    subSport: opts.subSport ?? "generic",
    totalElapsedTime: seconds,
    totalTimerTime: seconds,
    totalDistance: seconds * speed,
    totalAscent: 40,
    totalDescent: 35,
    avgHeartRate: opts.hr,
    maxHeartRate: opts.hr,
    ...(opts.watts ? { avgPower: opts.watts } : {}),
  });
  write({ mesgNum: N.ACTIVITY, timestamp: end, numSessions: 1, totalTimerTime: seconds, type: "manual" });
  return enc.close();
}
