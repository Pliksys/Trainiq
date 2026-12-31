import { Stack } from "expo-router";
import { ProfileButton } from "../../../components/ProfileButton";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Inicio", headerRight: () => <ProfileButton />, headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="actividades" options={{ title: "Actividades" }} />
      <Stack.Screen name="forma" options={{ title: "Forma", headerBackTitle: "Inicio" }} />
      <Stack.Screen name="semana" options={{ title: "Esta semana", headerBackTitle: "Inicio" }} />
    </Stack>
  );
}
