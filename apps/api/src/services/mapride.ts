import { addDays, thresholdFamily, toMapRideWorkout, today as todayIn, type MapRideWorkout } from "@trainiq/core";
import { badRequest, notFound } from "../errors.js";
import type { Ctx } from "./context.js";
import { getUser, thresholdsOf } from "./profile.js";
import { getWorkout, listWorkouts } from "./workouts.js";

/**
 * Entrenos de bici estructurados para MapRide (app de rodillo, repo Pliksys/RodaMap), que
 * se conecta con OAuth y los muestra en su apartado «Trainiq». Los objetivos van en
 * fracción de FTP para que MapRide los lleve en ERG con su propio FTP.
 */

export interface MapRideItem {
  id: string;
  date: string;
  title: string;
  plannedDurationS: number | null;
  plannedTss: number | null;
  plannedIf: number | null;
  /** Ya hecho (tiene actividad vinculada). */
  done: boolean;
  updatedAt: string;
  workout: MapRideWorkout;
}

const MAX_DAYS = 62;

/** Datos del ciclista que MapRide copia en sus ajustes (Trainiq manda). */
export interface MapRideAthlete {
  ftp: number | null;
  weightKg: number | null;
  maxHr: number | null;
  restHr: number | null;
  lthr: number | null;
  updatedAt: string;
}

export async function mapRideAthlete(ctx: Ctx): Promise<MapRideAthlete> {
  const user = await getUser(ctx);
  const t = thresholdsOf(user);
  return {
    ftp: t.ftp ?? null,
    weightKg: t.weightKg ?? null,
    maxHr: t.maxHr ?? null,
    restHr: t.restHr ?? null,
    lthr: t.lthr ?? null,
    updatedAt: user.updatedAt.toISOString(),
  };
}

export async function mapRideWorkouts(
  ctx: Ctx,
  from?: string,
  to?: string,
): Promise<{ ftp: number | null; athlete: MapRideAthlete; from: string; to: string; workouts: MapRideItem[] }> {
  const user = await getUser(ctx);
  const today = todayIn(user.timeZone);
  const f = from ?? addDays(today, -1);
  const t = to ?? addDays(today, 14);
  if (t < f || addDays(f, MAX_DAYS) < t) throw badRequest(`Rango de fechas no válido (como mucho ${MAX_DAYS} días)`);
  const athlete = thresholdsOf(user);
  const list = await listWorkouts(ctx, f, t);
  const workouts = list.filter(isMapRideWorkout).map((w) => toItem(w, athlete));
  return { ftp: user.ftp, athlete: await mapRideAthlete(ctx), from: f, to: t, workouts };
}

type WorkoutRow = Awaited<ReturnType<typeof getWorkout>>;

/** Se puede rodar en MapRide: de bici y con estructura. */
export const isMapRideWorkout = (w: Pick<WorkoutRow, "sport" | "structure">) => thresholdFamily(w.sport) === "bike" && !!w.structure?.items.length;

function toItem(w: WorkoutRow, athlete: ReturnType<typeof thresholdsOf>): MapRideItem {
  return {
    id: w.id,
    date: w.date,
    title: w.title,
    plannedDurationS: w.plannedDurationS,
    plannedTss: w.plannedTss,
    plannedIf: w.plannedIf,
    done: !!w.activityId,
    updatedAt: w.updatedAt.toISOString(),
    workout: toMapRideWorkout({ title: w.title, sport: w.sport, description: w.description, structure: w.structure! }, athlete),
  };
}

/** Un entreno concreto (botón «Abrir en MapRide» de Trainiq): de cualquier fecha. */
export async function mapRideWorkout(ctx: Ctx, id: string): Promise<MapRideItem & { ftp: number | null }> {
  const w = await getWorkout(ctx, id);
  if (!isMapRideWorkout(w)) throw notFound("Entreno de bici con estructura");
  const user = await getUser(ctx);
  return { ...toItem(w, thresholdsOf(user)), ftp: user.ftp };
}
