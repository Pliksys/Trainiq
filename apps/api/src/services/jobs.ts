/**
 * Estado de las tareas programadas (sincronizar Garmin, TrainerPlan, correo diario, avisos
 * push) para Admin › Sistema. Vive en memoria: se vacía al reiniciar el servidor.
 */
export type JobId = "garmin" | "trainerplan" | "email" | "push" | "nutrition";

export interface JobState {
  id: JobId;
  label: string;
  every: string;
  startedAt: Date;
  lastRunAt: Date | null;
  lastOkAt: Date | null;
  lastError: string | null;
  lastErrorAt: Date | null;
  /** Lo que hizo la última vez («2 usuarios», «3 enviados»…). */
  lastResult: string | null;
  runs: number;
  /** Lo que lleva hecho hoy (p. ej. correos enviados), si aplica. */
  todayCount: number;
  todayDate: string | null;
}

const LABELS: Record<JobId, string> = {
  garmin: "Sincronizar Garmin",
  trainerplan: "Importar TrainerPlan",
  email: "Correo diario",
  push: "Avisos push",
  nutrition: "Plan de nutrición",
};

const jobs = new Map<JobId, JobState>();

/** La tarea existe en este servidor (se llama al arrancarla). */
export function registerJob(id: JobId, every: string): void {
  jobs.set(id, {
    id,
    label: LABELS[id],
    every,
    startedAt: new Date(),
    lastRunAt: null,
    lastOkAt: null,
    lastError: null,
    lastErrorAt: null,
    lastResult: null,
    runs: 0,
    todayCount: 0,
    todayDate: null,
  });
}

/** Apunta una pasada de la tarea. `count` suma a lo de hoy (correos o avisos enviados). */
export function reportJob(id: JobId, r: { ok: boolean; result?: string | null; error?: string | null; count?: number }, now = new Date()): void {
  const j = jobs.get(id);
  if (!j) return;
  j.lastRunAt = now;
  j.runs++;
  if (r.result !== undefined) j.lastResult = r.result;
  if (r.ok) j.lastOkAt = now;
  if (r.error) {
    j.lastError = r.error.slice(0, 500);
    j.lastErrorAt = now;
  }
  const day = now.toISOString().slice(0, 10);
  if (j.todayDate !== day) {
    j.todayDate = day;
    j.todayCount = 0;
  }
  j.todayCount += r.count ?? 0;
}

export function listJobs(): JobState[] {
  return (["garmin", "trainerplan", "email", "push", "nutrition"] as const).map((id) => jobs.get(id)).filter((j): j is JobState => !!j);
}

/** Solo para los tests. */
export function resetJobs(): void {
  jobs.clear();
}
