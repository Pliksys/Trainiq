import { Stack } from "expo-router";
import { ProfileButton } from "../../../components/ProfileButton";

export default function Layout() {
  return (
    <Stack>
      {/* Borde superior «hard»: con el fondo de montañas, el de por defecto deja leer las cifras detrás del título al bajar. */}
      <Stack.Screen name="index" options={{ title: "Inicio", scrollEdgeEffects: { top: "hard" }, headerRight: () => <ProfileButton />, headerLargeTitleEnabled: true, headerShadowVisible: false }} />
      <Stack.Screen name="actividades" options={{ title: "Actividades" }} />
      <Stack.Screen name="forma" options={{ title: "Forma", scrollEdgeEffects: { top: "hard" }, headerBackTitle: "Inicio" }} />
      <Stack.Screen name="semana" options={{ title: "Esta semana", scrollEdgeEffects: { top: "hard" }, headerBackTitle: "Inicio" }} />
    </Stack>
  );
}
