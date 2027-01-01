import { NativeTabs } from "expo-router/native-tabs";
import { useGarminAutoSync } from "../../lib/autoSync";
import { useColors } from "../../lib/theme";
import { useLiveActivitySync } from "../../lib/liveActivity";
import { useWidgetsSync } from "../../lib/widget";

/** Barra de pestañas nativa de iOS (con Liquid Glass en iOS 26). */
export default function TabsLayout() {
  useGarminAutoSync();
  useWidgetsSync();
  useLiveActivitySync();
  const c = useColors();
  return (
    <NativeTabs tintColor={c.accent}>
      <NativeTabs.Trigger name="(hoy)">
        <NativeTabs.Trigger.Label>Inicio</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="calendario">
        <NativeTabs.Trigger.Label>Calendario</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="nutricion">
        <NativeTabs.Trigger.Label>Nutrición</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="fork.knife" md="restaurant" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="rendimiento">
        <NativeTabs.Trigger.Label>Rendimiento</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="chart.line.uptrend.xyaxis" md="trending_up" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="coach">
        <NativeTabs.Trigger.Label>Coach</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "bubble.left.and.text.bubble.right", selected: "bubble.left.and.text.bubble.right.fill" }} md="forum" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
