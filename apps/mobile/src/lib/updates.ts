import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Actualizaciones en caliente (EAS Update): los cambios que solo tocan JavaScript llegan
 * sin pasar por TestFlight. La app ya busca una al arrancar (y la aplica en el siguiente
 * arranque); además, al volver a primer plano la descarga para que el próximo arranque la
 * tenga. Solo en las builds de la tienda (en desarrollo, Updates.isEnabled es false).
 */
const CHECK_EVERY_MS = 30 * 60_000;
let lastCheck = 0;

async function fetchIfAny(): Promise<void> {
  if (!Updates.isEnabled || Date.now() - lastCheck < CHECK_EVERY_MS) return;
  lastCheck = Date.now();
  try {
    const r = await Updates.checkForUpdateAsync();
    if (r.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // Sin conexión o servidor de Expo caído: ya se intentará.
  }
}

export function useOtaUpdates(): void {
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void fetchIfAny();
    });
    return () => sub.remove();
  }, []);
}

/** «0.19.0», y si va con una actualización en caliente, su fecha. */
export function appVersionLabel(nativeVersion: string | null, build: string | null): string {
  const v = Constants.expoConfig?.version ?? nativeVersion ?? "?";
  const ota = Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.createdAt;
  const when = ota ? ` · act. ${Updates.createdAt!.toLocaleDateString("es-ES", { day: "numeric", month: "short" })}` : "";
  return `${v}${build ? ` (${build})` : ""}${when}`;
}
