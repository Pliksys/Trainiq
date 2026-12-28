import { Stack } from "expo-router";

// Al abrir el perfil desde fuera (vuelta de Strava, aviso), debajo queda Hoy.
export const unstable_settings = { anchor: "index" };

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Hoy", headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="actividades" options={{ title: "Actividades" }} />
      <Stack.Screen name="forma" options={{ title: "Forma", headerBackTitle: "Hoy" }} />
      <Stack.Screen name="semana" options={{ title: "Esta semana", headerBackTitle: "Hoy" }} />
      {/* Perfil y configuración: se abren con la foto de arriba a la derecha de Hoy. */}
      <Stack.Screen name="ajustes/index" options={{ title: "Perfil", headerLargeTitleEnabled: true, headerShadowVisible: false, headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/configuracion" options={{ title: "Configuración", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/cuenta" options={{ title: "Cuenta", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/metricas" options={{ title: "Métricas", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/zonas" options={{ title: "Zonas", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/zona" options={{ title: "Zonas", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/garmin" options={{ title: "Garmin Connect", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/avisos" options={{ title: "Avisos", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/idioma" options={{ title: "Idioma", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/apariencia" options={{ title: "Apariencia", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/ia" options={{ title: "Atleta IA", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/material" options={{ title: "Material", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/material-editar" options={{ title: "Material", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/avituallamiento" options={{ title: "Avituallamiento", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/localidad" options={{ title: "Localidad", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/admin" options={{ title: "Admin", headerBackButtonDisplayMode: "minimal" }} />
      <Stack.Screen name="ajustes/admin-invitar" options={{ title: "Invitar", presentation: "formSheet", sheetAllowedDetents: [0.75, 1] }} />
    </Stack>
  );
}
