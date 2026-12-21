import { Stack } from "expo-router";

export default function Layout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ title: "Perfil", headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="configuracion" options={{ title: "Configuración" }} />
      <Stack.Screen name="cuenta" options={{ title: "Cuenta" }} />
      <Stack.Screen name="metricas" options={{ title: "Métricas" }} />
      <Stack.Screen name="zonas" options={{ title: "Zonas" }} />
      <Stack.Screen name="zona" options={{ title: "Zonas" }} />
      <Stack.Screen name="garmin" options={{ title: "Garmin Connect" }} />
      <Stack.Screen name="avisos" options={{ title: "Avisos" }} />
      <Stack.Screen name="idioma" options={{ title: "Idioma" }} />
      <Stack.Screen name="apariencia" options={{ title: "Apariencia" }} />
      <Stack.Screen name="ia" options={{ title: "Atleta IA" }} />
      <Stack.Screen name="material" options={{ title: "Material" }} />
      <Stack.Screen name="material-editar" options={{ title: "Material" }} />
      <Stack.Screen name="avituallamiento" options={{ title: "Avituallamiento" }} />
      <Stack.Screen name="localidad" options={{ title: "Localidad" }} />
      <Stack.Screen name="admin" options={{ title: "Admin" }} />
      <Stack.Screen name="admin-invitar" options={{ title: "Invitar", presentation: "formSheet", sheetAllowedDetents: [0.75, 1] }} />
    </Stack>
  );
}
