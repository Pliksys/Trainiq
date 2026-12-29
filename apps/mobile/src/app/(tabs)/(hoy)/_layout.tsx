import { Stack } from "expo-router";
import { ProfileButton } from "../../../components/ProfileButton";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Hoy", headerRight: () => <ProfileButton />, headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="actividades" options={{ title: "Actividades" }} />
      <Stack.Screen name="forma" options={{ title: "Forma", headerBackTitle: "Hoy" }} />
      <Stack.Screen name="semana" options={{ title: "Esta semana", headerBackTitle: "Hoy" }} />
    </Stack>
  );
}
