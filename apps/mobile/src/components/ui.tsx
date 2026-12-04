import type { Sport } from "@trainiq/core";
import { SPORT_LABELS } from "@trainiq/core";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { sportColor, useColors } from "../lib/theme";

/** Pantalla con scroll, «tirar para refrescar» y márgenes de iOS. */
export function Screen(props: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean; title?: string }) {
  const c = useColors();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      refreshControl={props.onRefresh ? <RefreshControl refreshing={!!props.refreshing} onRefresh={props.onRefresh} /> : undefined}
    >
      {props.title && <T style={{ fontSize: 32, fontWeight: "700", marginTop: 4 }}>{props.title}</T>}
      {props.children}
    </ScrollView>
  );
}

/** Texto con el color del tema. */
export function T(props: { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean; small?: boolean; bold?: boolean; numberOfLines?: number }) {
  const c = useColors();
  return (
    <Text
      numberOfLines={props.numberOfLines}
      style={[
        { color: props.muted ? c.muted : c.text, fontSize: props.small ? 13 : 16 },
        props.bold && { fontWeight: "600" },
        props.style,
      ]}
    >
      {props.children}
    </Text>
  );
}

export function Card(props: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; title?: string }) {
  const c = useColors();
  const body = (
    <>
      {props.title && <T style={{ fontSize: 13, fontWeight: "600", color: c.muted, textTransform: "uppercase", marginBottom: 2 }}>{props.title}</T>}
      {props.children}
    </>
  );
  const style = [{ backgroundColor: c.panel, borderRadius: 14, padding: 14, gap: 8 }, props.style];
  if (!props.onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable onPress={props.onPress} style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}>
      {body}
    </Pressable>
  );
}

export function SportDot({ sport, hollow, size = 10 }: { sport: Sport | null | undefined; hollow?: boolean; size?: number }) {
  const color = sportColor(sport);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: hollow ? "transparent" : color,
        borderWidth: hollow ? 1.5 : 0,
        borderColor: color,
      }}
    />
  );
}

export function SportLabel({ sport }: { sport: Sport }) {
  return (
    <View style={styles.row}>
      <SportDot sport={sport} />
      <T muted small>{SPORT_LABELS[sport]}</T>
    </View>
  );
}

/** Cifra con etiqueta (CTL, TSS...). */
export function Stat({ label, value, color, hint }: { label: string; value: ReactNode; color?: string; hint?: ReactNode }) {
  return (
    <View style={{ flex: 1, minWidth: 70, gap: 2 }}>
      <T muted small>{label}</T>
      <T style={{ fontSize: 22, fontWeight: "700", color }}>{value}</T>
      {hint != null && <T muted small>{hint}</T>}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function Button(props: { title: string; onPress: () => void; kind?: "primary" | "plain" | "danger"; disabled?: boolean; loading?: boolean }) {
  const c = useColors();
  const kind = props.kind ?? "primary";
  const bg = kind === "primary" ? c.accent : c.panel;
  const fg = kind === "primary" ? "#fff" : kind === "danger" ? c.danger : c.accent;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled || props.loading}
      style={({ pressed }) => [
        { backgroundColor: bg, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, alignItems: "center" },
        kind !== "primary" && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
        (pressed || props.disabled) && { opacity: 0.55 },
      ]}
    >
      {props.loading ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: 16, fontWeight: "600" }}>{props.title}</Text>}
    </Pressable>
  );
}

/** Fila de lista: etiqueta a la izquierda, valor a la derecha. */
export function KV({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <T muted>{label}</T>
      <T>{value}</T>
    </Row>
  );
}

export function Loading() {
  const c = useColors();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.bg, padding: 40 }}>
      <ActivityIndicator />
    </View>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  const c = useColors();
  if (!error) return null;
  return <T style={{ color: c.danger }}>{error instanceof Error ? error.message : String(error)}</T>;
}

/** Selector de 1..n en botones (RPE, sensaciones). */
export function Scale(props: { value: number | null; max: number; onChange: (v: number | null) => void; labels?: string[] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {Array.from({ length: props.max }, (_, i) => i + 1).map((n) => {
        const on = props.value === n;
        return (
          <Pressable
            key={n}
            onPress={() => props.onChange(on ? null : n)}
            style={{
              minWidth: 38,
              height: 38,
              paddingHorizontal: 8,
              borderRadius: 19,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: on ? c.accent : c.bg,
            }}
          >
            <Text style={{ color: on ? "#fff" : c.text, fontSize: props.labels ? 20 : 15, fontWeight: "600" }}>{props.labels?.[n - 1] ?? n}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
});
