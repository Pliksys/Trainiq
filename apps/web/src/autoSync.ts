import type { QueryClient } from "@tanstack/react-query";
import { api } from "./api";

/**
 * Pide a la API que mire Garmin (solo lo hace si la última vez fue hace más de 2 min o los
 * datos de hoy tienen más de 5) y refresca las vistas con lo que entre.
 */
export function runGarminAutoSync(qc: QueryClient) {
  api.garmin
    .autoSync()
    .then((r) => {
      if (!r.ran) return;
      // Inicio, siempre: las kcal y los pasos cambian aunque no haya actividades nuevas.
      for (const k of ["garmin", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
      if (r.imported) for (const k of ["calendar", "activities", "workout", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
    })
    .catch(() => {}); // sin red o sin Garmin: ya lo hará el servidor
}
