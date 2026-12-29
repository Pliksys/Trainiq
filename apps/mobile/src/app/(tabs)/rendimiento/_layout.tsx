import { Stack } from "expo-router";
import { ProfileButton } from "../../../components/ProfileButton";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Rendimiento", headerRight: () => <ProfileButton />, headerLargeTitleEnabled: true, headerShadowVisible: false }} />
    </Stack>
  );
}
