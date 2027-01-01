import { Stack } from "expo-router";
import { ProfileButton } from "../../../components/ProfileButton";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Coach", scrollEdgeEffects: { top: "hard" }, headerRight: () => <ProfileButton />, headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="archivo" options={{ title: "Cerebro" }} />
      <Stack.Screen name="crear" options={{ title: "Crear mi cerebro" }} />
      <Stack.Screen name="editar" options={{ title: "Editar", presentation: "modal" }} />
    </Stack>
  );
}
