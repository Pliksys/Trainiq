import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo } from "react";
import { AppState, View } from "react-native";
import { Button, T } from "../components/ui";
import { API_URL, api, session, useSession } from "../lib/api";
import { clearOffline, dropSaved, restoreOffline, startOffline } from "../lib/offline";
import { listenPushTaps, refreshPush } from "../lib/push";
import { loadThemePref, useColors, useScheme, useThemeLoaded } from "../lib/theme";
import { useOtaUpdates } from "../lib/updates";
import { clearWeighIns, sendWeighIns } from "../lib/scale";
import { useHeartRateSync } from "../lib/heartRate";
import { endLiveActivity } from "../lib/liveActivity";
import { clearWidgets } from "../lib/widget";

void SplashScreen.preventAutoHideAsync();

// Al abrir una pantalla desde fuera (widget, aviso), debajo quedan las pestañas para volver.
export const unstable_settings = { anchor: "(tabs)" };

// gcTime largo: lo cargado (y lo restaurado del disco) sigue a mano sin conexión.
const queryClient = new QueryClient({
  // Las mutaciones se intentan siempre: sin red fallan con «Sin conexión» en vez de quedarse esperando.
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, gcTime: 24 * 3600_000 }, mutations: { networkMode: "always" } },
});
restoreOffline(queryClient);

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

/** Un fallo al pintar una pantalla: sin esto, iOS cierra la app. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const c = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, justifyContent: "center", padding: 24, gap: 14 }}>
      <T bold style={{ fontSize: 22 }}>Algo ha fallado</T>
      <T muted>No se ha perdido nada de lo que tenías guardado. Vuelve a cargar los datos para seguir.</T>
      <Button
        title="Volver a cargar"
        onPress={() => {
          dropSaved(queryClient);
          void retry();
        }}
      />
      <T muted small>{error.message}</T>
    </View>
  );
}

export default function RootLayout() {
  const { ready, signedIn } = useSession();
  const themeLoaded = useThemeLoaded();
  const scheme = useScheme();
  const navTheme = useNavTheme();
  useOtaUpdates();
  // Pulsómetro del modo entreno: sigue apuntando aunque se salga de la pantalla.
  useHeartRateSync(signedIn);

  useEffect(() => {
    void session.load();
    void loadThemePref();
  }, []);
  useEffect(() => {
    if (ready && themeLoaded) void SplashScreen.hideAsync();
  }, [ready, themeLoaded]);
  // Sin conexión: restaurar lo guardado y enviar lo pendiente al volver la red.
  useEffect(() => {
    if (!signedIn) return;
    return startOffline(queryClient, API_URL, async (p) => {
      await api.workouts.complete(p.id, p.input);
      for (const k of ["calendar", "dashboard", "workout", "activity", "activities", "exercise-history"]) void queryClient.invalidateQueries({ queryKey: [k] });
    }, () => void sendWeighIns(queryClient));
  }, [signedIn]);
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
    clearOffline();
    clearWeighIns();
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
          {/* El título es lo que lee VoiceOver en el botón de volver. */}
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "Atrás" }} />
          {/* Perfil y configuración: se abren con la foto de arriba, desde cualquier pestaña, y al volver se sigue en ella.
              Sin título grande: encima de las pestañas, iOS baja el contenido 60 puntos más cada vez que se abre desde otra. */}
          <Stack.Screen name="ajustes/index" options={{ title: "Perfil" }} />
          <Stack.Screen name="ajustes/configuracion" options={{ title: "Configuración" }} />
          <Stack.Screen name="ajustes/cuenta" options={{ title: "Cuenta" }} />
          <Stack.Screen name="ajustes/metricas" options={{ title: "Métricas" }} />
          <Stack.Screen name="ajustes/zonas" options={{ title: "Zonas" }} />
          <Stack.Screen name="ajustes/zona" options={{ title: "Zonas" }} />
          <Stack.Screen name="ajustes/garmin" options={{ title: "Garmin Connect" }} />
          <Stack.Screen name="ajustes/avisos" options={{ title: "Avisos" }} />
          <Stack.Screen name="ajustes/idioma" options={{ title: "Idioma" }} />
          <Stack.Screen name="ajustes/apariencia" options={{ title: "Apariencia" }} />
          <Stack.Screen name="ajustes/ia" options={{ title: "Atleta IA" }} />
          <Stack.Screen name="ajustes/material" options={{ title: "Material" }} />
          <Stack.Screen name="ajustes/material-editar" options={{ title: "Material" }} />
          <Stack.Screen name="ajustes/avituallamiento" options={{ title: "Avituallamiento" }} />
          <Stack.Screen name="ajustes/localidad" options={{ title: "Localidad" }} />
          <Stack.Screen name="ajustes/admin" options={{ title: "Admin" }} />
          <Stack.Screen name="ajustes/admin-invitar" options={{ title: "Invitar", presentation: "formSheet", sheetAllowedDetents: [0.75, 1] }} />
          {/* En iOS 26 se vuelve atrás deslizando desde cualquier punto: girar el mapa de la ruta cerraba la ficha. Aquí, solo desde el borde. */}
          <Stack.Screen name="workout/[id]" options={{ title: "Entreno", fullScreenGestureEnabled: false, scrollEdgeEffects: { top: "hard" } }} />
          <Stack.Screen name="workout/edit" options={{ title: "Entreno", presentation: "modal" }} />
          {/* Barra opaca: la cabecera del entreno (tiempo y pulso) se queda fija justo debajo. Con la barra
              de cristal de iOS 26, que es la de por defecto, la pantalla empieza por detrás de ella. */}
          <Stack.Screen
            name="workout/train"
            options={{ title: "Entreno", presentation: "fullScreenModal", gestureEnabled: false, headerTransparent: false, headerShadowVisible: false }}
          />
          <Stack.Screen name="workout/date" options={{ title: "Entreno", presentation: "formSheet", sheetAllowedDetents: [0.75, 1] }} />
          <Stack.Screen name="exercise/[id]" options={{ title: "Ejercicio", headerBackButtonDisplayMode: "default", headerBackTitle: "Entreno" }} />
          <Stack.Screen name="dispositivos" options={{ title: "Dispositivos" }} />
          <Stack.Screen name="activity/[id]" options={{ title: "Actividad", fullScreenGestureEnabled: false, scrollEdgeEffects: { top: "hard" } }} />
          <Stack.Screen name="peso/index" options={{ title: "Peso" }} />
          <Stack.Screen name="peso/pesar" options={{ title: "Pesarme", presentation: "modal" }} />
          <Stack.Screen name="peso/edit" options={{ title: "Peso", presentation: "modal" }} />
          <Stack.Screen name="metrics/[date]" options={{ title: "Métricas" }} />
          <Stack.Screen name="activity/edit" options={{ title: "Datos de lo hecho", presentation: "modal" }} />
          <Stack.Screen name="add" options={{ title: "Añadir", presentation: "modal" }} />
          <Stack.Screen name="library/index" options={{ title: "Biblioteca" }} />
          <Stack.Screen name="library/[id]" options={{ title: "Plantilla" }} />
          <Stack.Screen name="library/save" options={{ title: "Guardar en la biblioteca", presentation: "formSheet", sheetAllowedDetents: [0.6, 1] }} />
          <Stack.Screen name="library/edit" options={{ title: "Nueva plantilla", presentation: "modal" }} />
          <Stack.Screen name="event/edit" options={{ title: "Evento", presentation: "modal" }} />
          <Stack.Screen name="fueling/index" options={{ title: "Avituallamiento" }} />
          <Stack.Screen name="fueling/edit" options={{ title: "Avituallamiento", presentation: "modal" }} />
          <Stack.Screen name="nutrition/add" options={{ title: "Añadir", presentation: "modal" }} />
          <Stack.Screen name="nutrition/scan" options={{ title: "Escanear", presentation: "modal" }} />
          <Stack.Screen name="nutrition/food" options={{ title: "Alimento", presentation: "modal" }} />
          <Stack.Screen name="nutrition/food-edit" options={{ title: "Alimento", presentation: "modal" }} />
          <Stack.Screen name="nutrition/entry" options={{ title: "Alimento", presentation: "modal" }} />
          <Stack.Screen name="nutrition/date" options={{ title: "Ir a fecha", presentation: "formSheet", sheetAllowedDetents: [0.6, 1] }} />
          <Stack.Screen name="nutrition/targets" options={{ title: "Objetivos", presentation: "modal" }} />
          <Stack.Screen name="nutrition/goal" options={{ title: "Mi objetivo", presentation: "modal" }} />
          <Stack.Screen name="nutrition/menu" options={{ title: "Menú de casa", presentation: "modal" }} />
          <Stack.Screen name="nutrition/menu-week" options={{ title: "Menú de la semana" }} />
          <Stack.Screen name="nutrition/planned" options={{ title: "Previsto", presentation: "modal" }} />
          <Stack.Screen name="nutrition/recipe" options={{ title: "Receta", presentation: "modal" }} />
          <Stack.Screen name="nutrition/recipe-edit" options={{ title: "Receta", presentation: "modal" }} />
          <Stack.Screen name="nutrition/recipes" options={{ title: "Recetas" }} />
          <Stack.Screen name="nutrition/foods" options={{ title: "Mis alimentos" }} />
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
