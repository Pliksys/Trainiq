import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo } from "react";
import { AppState } from "react-native";
import { session, useSession } from "../lib/api";
import { listenPushTaps, refreshPush } from "../lib/push";
import { loadThemePref, useColors, useScheme, useThemeLoaded } from "../lib/theme";
import { useOtaUpdates } from "../lib/updates";
import { endLiveActivity } from "../lib/liveActivity";
import { clearWidgets } from "../lib/widget";

void SplashScreen.preventAutoHideAsync();

// Al abrir una pantalla desde fuera (widget, aviso), debajo quedan las pestañas para volver.
export const unstable_settings = { anchor: "(tabs)" };

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

// En React Native no hay «foco de ventana»: al volver la app a primer plano se recargan los
// datos caducados (lo que el servidor importó mientras tanto aparece sin tocar nada).
focusManager.setEventListener((onFocus) => {
  const sub = AppState.addEventListener("change", (s) => onFocus(s === "active"));
  return () => sub.remove();
});

/**
 * Tema de React Navigation con la paleta de Trainiq: cabeceras, fondos de las pantallas y
 * pestañas cambian con el modo claro/oscuro.
 */
function useNavTheme() {
  const scheme = useScheme();
  const c = useColors();
  return useMemo(() => {
    const base = scheme === "dark" ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: c.accent, background: c.bg, card: c.panel, text: c.text, border: c.border, notification: c.danger },
    };
  }, [scheme, c]);
}

export default function RootLayout() {
  const { ready, signedIn } = useSession();
  const themeLoaded = useThemeLoaded();
  const scheme = useScheme();
  const navTheme = useNavTheme();
  useOtaUpdates();

  useEffect(() => {
    void session.load();
    void loadThemePref();
  }, []);
  useEffect(() => {
    if (ready && themeLoaded) void SplashScreen.hideAsync();
  }, [ready, themeLoaded]);
  // Avisos push: renovar el registro del móvil y abrir la app al tocar un aviso.
  useEffect(() => {
    if (!signedIn) return;
    void refreshPush();
    return listenPushTaps(queryClient);
  }, [signedIn]);
  // Al cerrar sesión no deben quedar datos del usuario en caché.
  useEffect(() => {
    if (!ready || signedIn) return;
    queryClient.clear();
    clearWidgets();
    endLiveActivity();
  }, [ready, signedIn]);

  if (!ready || !themeLoaded) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={navTheme}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="workout/[id]" options={{ title: "Entreno" }} />
          <Stack.Screen name="workout/edit" options={{ title: "Entreno", presentation: "modal" }} />
          <Stack.Screen name="workout/train" options={{ title: "Entreno", presentation: "fullScreenModal", gestureEnabled: false }} />
          <Stack.Screen name="workout/date" options={{ title: "Entreno", presentation: "formSheet", sheetAllowedDetents: [0.75, 1] }} />
          <Stack.Screen name="exercise/[id]" options={{ title: "Ejercicio", headerBackButtonDisplayMode: "default", headerBackTitle: "Entreno" }} />
          <Stack.Screen name="activity/[id]" options={{ title: "Actividad" }} />
          <Stack.Screen name="metrics/[date]" options={{ title: "Métricas" }} />
          <Stack.Screen name="activity/edit" options={{ title: "Datos de lo hecho", presentation: "modal" }} />
          <Stack.Screen name="add" options={{ title: "Añadir", presentation: "modal" }} />
          <Stack.Screen name="library/index" options={{ title: "Biblioteca" }} />
          <Stack.Screen name="library/[id]" options={{ title: "Plantilla" }} />
          <Stack.Screen name="library/save" options={{ title: "Guardar en la biblioteca", presentation: "formSheet", sheetAllowedDetents: [0.6, 1] }} />
          <Stack.Screen name="library/edit" options={{ title: "Nueva plantilla", presentation: "modal" }} />
          <Stack.Screen name="event/edit" options={{ title: "Evento", presentation: "modal" }} />
          <Stack.Screen name="note/edit" options={{ title: "Nota", presentation: "modal" }} />
          <Stack.Screen name="mapride/[id]" options={{ headerShown: false, presentation: "transparentModal", animation: "none" }} />
          <Stack.Screen name="calendar-goto" options={{ title: "Ir a fecha", presentation: "formSheet", sheetAllowedDetents: [0.7, 1] }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
