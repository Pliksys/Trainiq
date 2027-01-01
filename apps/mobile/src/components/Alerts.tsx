import type { Alert as SmartAlert, AlertKind } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import type { SFSymbol } from "expo-symbols";
import { Pressable, View } from "react-native";
import { api } from "../lib/api";
import { useColors } from "../lib/theme";
import { Icon } from "./Icon";
import { T } from "./ui";

const ICON: Record<AlertKind, [SFSymbol, string]> = {
  fatigue: ["exclamationmark.triangle.fill", "!"],
  ramp: ["chart.line.uptrend.xyaxis", "↗"],
  taper: ["flag.checkered", "⚑"],
  missed: ["calendar.badge.exclamationmark", "!"],
  weather: ["cloud.rain.fill", "☂"],
  gear: ["shoeprints.fill", "•"],
  sync: ["arrow.triangle.2.circlepath", "↻"],
};

export function useAlerts() {
  return useQuery({ queryKey: ["alerts"], queryFn: api.alerts.list, staleTime: 10 * 60_000 });
}

/** Avisos arriba en Inicio: tinte suave, borde e icono (ámbar los importantes). */
export function AlertCards() {
  const c = useColors();
  const q = useAlerts();
  const list: SmartAlert[] = q.data?.alerts ?? [];
  if (!list.length) return null;
  return (
    <View style={{ gap: 8 }}>
      {list.map((a) => {
        const warn = a.level === "warn";
        const [name, glyph] = ICON[a.kind];
        return (
          <Pressable
            key={a.key}
            onPress={() => a.url !== "/" && router.push(a.url as "/")}
            style={({ pressed }) => ({
              flexDirection: "row",
              gap: 10,
              alignItems: "flex-start",
              backgroundColor: warn ? c.warnBg : c.infoBg,
              borderColor: warn ? c.warnBorder : c.infoBorder,
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Icon name={name} glyph={glyph} size={18} color={warn ? c.warnInk : c.infoInk} />
            <View style={{ flex: 1, gap: 2 }}>
              <T bold>{a.title}</T>
              <T small style={{ color: c.muted }}>{a.body}</T>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
