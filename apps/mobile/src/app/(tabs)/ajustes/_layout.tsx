import { Stack } from "expo-router";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Ajustes", headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="zonas" options={{ title: "Umbrales y zonas" }} />
    </Stack>
  );
}
