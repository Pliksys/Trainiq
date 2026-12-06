import { Stack } from "expo-router";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Coach", headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="archivo" options={{ title: "Cerebro" }} />
    </Stack>
  );
}
