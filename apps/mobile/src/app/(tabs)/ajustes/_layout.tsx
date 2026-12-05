import { Stack } from "expo-router";

export default function Layout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ title: "Ajustes", headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="cuenta" options={{ title: "Cuenta" }} />
      <Stack.Screen name="metricas" options={{ title: "Métricas" }} />
      <Stack.Screen name="zonas" options={{ title: "Zonas" }} />
      <Stack.Screen name="zona" options={{ title: "Zonas" }} />
      <Stack.Screen name="garmin" options={{ title: "Garmin Connect" }} />
    </Stack>
  );
}
