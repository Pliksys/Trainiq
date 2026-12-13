import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";
import { session, useSession } from "../lib/api";
import { listenPushTaps, refreshPush } from "../lib/push";
import { useOtaUpdates } from "../lib/updates";

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

// En React Native no hay «foco de ventana»: al volver la app a primer plano se recargan los
// datos caducados (lo que el servidor importó mientras tanto aparece sin tocar nada).
focusManager.setEventListener((onFocus) => {
  const sub = AppState.addEventListener("change", (s) => onFocus(s === "active"));
  return () => sub.remove();
});

export default function RootLayout() {
  const { ready, signedIn } = useSession();
  useOtaUpdates();

  useEffect(() => {
    void session.load();
  }, []);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  // Avisos push: renovar el registro del móvil y abrir la app al tocar un aviso.
  useEffect(() => {
    if (!signedIn) return;
    void refreshPush();
    return listenPushTaps(queryClient);
  }, [signedIn]);
  // Al cerrar sesión no deben quedar datos del usuario en caché.
  useEffect(() => {
    if (!signedIn) queryClient.clear();
  }, [signedIn]);

  if (!ready) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="workout/[id]" options={{ title: "Entreno" }} />
          <Stack.Screen name="workout/edit" options={{ title: "Entreno", presentation: "modal" }} />
          <Stack.Screen name="workout/train" options={{ title: "Entreno", presentation: "fullScreenModal", gestureEnabled: false }} />
          <Stack.Screen name="workout/date" options={{ title: "Entreno", presentation: "formSheet", sheetAllowedDetents: [0.75, 1] }} />
          <Stack.Screen name="activity/[id]" options={{ title: "Actividad" }} />
          <Stack.Screen name="activity/edit" options={{ title: "Datos de lo hecho", presentation: "modal" }} />
          <Stack.Screen name="add" options={{ title: "Añadir", presentation: "modal" }} />
          <Stack.Screen name="event/edit" options={{ title: "Evento", presentation: "modal" }} />
          <Stack.Screen name="note/edit" options={{ title: "Nota", presentation: "modal" }} />
          <Stack.Screen name="calendar-goto" options={{ title: "Ir a fecha", presentation: "formSheet", sheetAllowedDetents: [0.7, 1] }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </QueryClientProvider>
  );
}
