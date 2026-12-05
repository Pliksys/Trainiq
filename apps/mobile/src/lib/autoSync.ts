import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { api } from "./api";

/**
 * Al abrir la app y cada vez que vuelve a primer plano pide a la API que mire Garmin (solo
 * lo hace si la última vez fue hace más de 2 min). Si entra algo nuevo, refresca las vistas.
 */
export function useGarminAutoSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const run = () => {
      api.garmin
        .autoSync()
        .then((r) => {
          if (!r.ran) return;
          void qc.invalidateQueries({ queryKey: ["garmin"] });
          if (r.imported) for (const k of ["calendar", "dashboard", "activities", "workout", "activity"]) void qc.invalidateQueries({ queryKey: [k] });
        })
        .catch(() => {}); // sin red o sin Garmin: ya lo hará el servidor
    };
    run();
    const sub = AppState.addEventListener("change", (s) => s === "active" && run());
    return () => sub.remove();
  }, [qc]);
}
