import type { QueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";
import { api } from "./api";

/**
 * Avisos push: la app pide permiso, obtiene su token de Expo Push y lo registra en Trainiq;
 * el servidor manda el aviso diario con lo que toca ese día (ver services/push.ts).
 */

// Con la app abierta, el aviso también se ve (banner y lista).
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

async function token(): Promise<string> {
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/** Pide permiso (si hace falta) y registra el móvil. Devuelve false si se deniega. */
export async function enablePush(): Promise<boolean> {
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return false;
  await api.push.register(await token(), Platform.OS === "android" ? "android" : "ios");
  return true;
}

/** Al abrir la app con permiso ya dado, renueva el registro (el token puede cambiar). */
export async function refreshPush(): Promise<void> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status === "granted") await api.push.register(await token(), Platform.OS === "android" ? "android" : "ios");
  } catch {
    /* sin red o sin servicio de avisos: se reintenta la próxima vez */
  }
}

const FRESH = ["calendar", "dashboard", "activities", "workout", "activity", "garmin", "ai-plans", "nutrition"];

/**
 * Tocar un aviso abre la pantalla que indique (`data.url`, por defecto Inicio). Al llegar un
 * aviso (p. ej. «Actividad cargada»), con la app abierta o al tocarlo, se recargan los datos.
 */
export function listenPushTaps(qc: QueryClient): () => void {
  const refresh = () => FRESH.forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  const taps = Notifications.addNotificationResponseReceivedListener((r) => {
    refresh();
    const url = (r.notification.request.content.data as { url?: string } | undefined)?.url;
    router.push((url as "/") ?? "/");
  });
  const received = Notifications.addNotificationReceivedListener(refresh);
  return () => {
    taps.remove();
    received.remove();
  };
}
