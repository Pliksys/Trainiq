import { NativeTabs } from "expo-router/native-tabs";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useGarminAutoSync } from "../../lib/autoSync";

/** Barra de pestañas nativa de iOS (con Liquid Glass en iOS 26). */
export default function TabsLayout() {
  useGarminAutoSync();
  // La última pestaña es el atleta: su nombre, y al pulsarla, su perfil.
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const first = me.data?.name.trim().split(/\s+/)[0] ?? "";
  return (
    <NativeTabs>
      <NativeTabs.Trigger name="(hoy)">
        <NativeTabs.Trigger.Label>Hoy</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="calendario">
        <NativeTabs.Trigger.Label>Calendario</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="rendimiento">
        <NativeTabs.Trigger.Label>Rendimiento</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="chart.line.uptrend.xyaxis" md="trending_up" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="coach">
        <NativeTabs.Trigger.Label>Coach</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "bubble.left.and.text.bubble.right", selected: "bubble.left.and.text.bubble.right.fill" }} md="forum" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="ajustes">
        <NativeTabs.Trigger.Label>{first || "Perfil"}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "person.crop.circle", selected: "person.crop.circle.fill" }} md="account_circle" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
