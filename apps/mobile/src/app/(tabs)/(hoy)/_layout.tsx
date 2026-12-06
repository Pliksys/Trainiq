import { Stack } from "expo-router";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Hoy", headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="actividades" options={{ title: "Actividades" }} />
    </Stack>
  );
}
