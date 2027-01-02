import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import type { Sport } from "@trainiq/core";
import { SPORT_LABELS, activityLabel } from "@trainiq/core";
import { createContext, useContext, type ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BRAND, sportColor, useColors, useScheme } from "../lib/theme";
import { ago, useOffline } from "../lib/offline";
import { Icon } from "./Icon";

/** Pantalla con scroll, «tirar para refrescar» y márgenes de iOS. */
export function Screen(props: {
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  title?: string;
  keyboardInsets?: boolean;
  /** Fondo dentro del scroll, detrás del contenido, y su desplazamiento (animación nativa). */
  background?: ReactNode;
  scroll?: Animated.Value;
}) {
  const c = useColors();
  return (
    <Animated.ScrollView
      onScroll={props.scroll ? Animated.event([{ nativeEvent: { contentOffset: { y: props.scroll } } }], { useNativeDriver: true }) : undefined}
      scrollEventThrottle={16}
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets={props.keyboardInsets ?? true}
      refreshControl={props.onRefresh ? <RefreshControl refreshing={!!props.refreshing} onRefresh={props.onRefresh} tintColor={c.muted} /> : undefined}
    >
      {props.background}
      <OfflineBanner />
      {props.title && <T style={{ fontSize: 32, lineHeight: 40, fontWeight: "700", letterSpacing: -0.6, paddingLeft: 16 }}>{props.title}</T>}
      {props.children}
      {props.scroll && Platform.OS === "ios" && <HeaderVeil scroll={props.scroll} />}
    </Animated.ScrollView>
  );
}

/**
 * Valor inicial de `scroll`: hasta el primer desplazamiento iOS no dice dónde está el contenido, y con 0
 * (por debajo del título grande) el velo taparía lo primero de la pantalla.
 */
export const BEFORE_SCROLL = -1000;

/**
 * Con el terreno de fondo, iOS deja leer el contenido que pasa por detrás del título al bajar. Este velo,
 * del color del fondo, lo tapa: sigue al scroll para quedarse arriba y aparece al recogerse el título grande.
 */
function HeaderVeil({ scroll }: { scroll: Animated.Value }) {
  const { bg } = useColors();
  const bar = useSafeAreaInsets().top + 48;
  const FADE = 14;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        zIndex: 1,
        top: 0,
        left: 0,
        right: 0,
        height: bar + FADE,
        opacity: scroll.interpolate({ inputRange: [-bar - 24, -bar + 6], outputRange: [0, 1], extrapolate: "clamp" }),
        transform: [{ translateY: scroll }],
      }}
    >
      <View style={{ height: bar, backgroundColor: bg }} />
      <Svg width="100%" height={FADE}>
        <Defs>
          <LinearGradient id="velo" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={bg} stopOpacity={1} />
            <Stop offset="1" stopColor={bg} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={FADE} fill="url(#velo)" />
      </Svg>
    </Animated.View>
  );
}

/** Franja de «Sin conexión · datos de hace X» y de lo pendiente de enviar. */
export function OfflineBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const { offline, savedAt, pending } = useOffline();
  if (!offline && !pending.length) return null;
  return (
    <View style={[{ backgroundColor: c.warnBg, borderColor: c.warnBorder, borderWidth: 1, borderRadius: 24, padding: 16, gap: 8 }, style]}>
      {offline && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="wifi.slash" glyph="⌀" size={16} color={c.warnInk} />
          <T small bold style={{ color: c.warnInk, flex: 1 }}>Sin conexión{savedAt ? ` · datos de ${ago(savedAt)}` : ""}</T>
        </View>
      )}
      {pending.map((p) => (
        <T key={p.id} small style={{ color: c.warnInk }}>Pendiente de enviar: {p.title}. Se envía solo al recuperar la conexión.</T>
      ))}
      {offline && <T small style={{ color: c.warnInk }}>Puedes ver lo cargado y hacer el modo entreno; crear o editar pide conexión.</T>}
    </View>
  );
}

/** Texto con el color del tema. */
export function T(props: { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean; small?: boolean; bold?: boolean; numberOfLines?: number; adjustsFontSizeToFit?: boolean; maxFontSizeMultiplier?: number }) {
  const c = useColors();
  // En iOS, un `color: undefined` en `style` anula el del tema y el texto sale negro.
  const color = StyleSheet.flatten(props.style)?.color ?? (props.muted ? c.muted : c.text);
  return (
    <Text
      numberOfLines={props.numberOfLines}
      adjustsFontSizeToFit={props.adjustsFontSizeToFit}
      maxFontSizeMultiplier={props.maxFontSizeMultiplier}
      style={[{ fontSize: props.small ? 13 : 16 }, props.bold && { fontWeight: "600" }, props.style, { color }]}
    >
      {props.children}
    </Text>
  );
}

/** Dentro de una pantalla con el relieve detrás (`SceneScreen`), las tarjetas lo dejan ver un poco. */
export const OnTerrain = createContext(false);

/** Cristal de las tarjetas: esquinas de 24 y 16 de aire, así que lo de dentro lleva 8. */
export const useGlass = (): ViewStyle => {
  const dark = useScheme() === "dark";
  return {
    borderRadius: 24,
    backgroundColor: dark ? "rgba(30,52,92,0.46)" : "rgba(255,255,255,0.62)",
    borderWidth: 1,
    borderColor: dark ? "rgba(148,178,228,0.20)" : "rgba(255,255,255,0.85)",
    ...(Platform.OS === "web" ? ({ backdropFilter: "blur(20px) saturate(1.5)", boxShadow: dark ? "inset 0 1px 0 rgba(190,215,255,.16)" : "0 4px 20px rgba(15,35,62,.08)" } as object) : {}),
  };
};

/** El cristal de Apple (iOS 26). Con iOS anterior y en la web no lo hay: queda el panel translúcido. */
const NATIVE_GLASS = Platform.OS === "ios" && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/**
 * Panel de cristal. Con el de Apple, el tinte es el mismo que el del panel translúcido y no se baja la
 * opacidad al pulsar (iOS lo pinta mal): se aclara por encima. Para tarjetas, no para filas que se
 * repiten mucho (calendario, actividades): ahí basta `useGlass`.
 */
export function Glass(props: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; label?: string }) {
  const glass = useGlass();
  const scheme = useScheme();
  const c = useColors();
  const style: StyleProp<ViewStyle> = [glass, NATIVE_GLASS && { backgroundColor: "transparent", borderWidth: 0 }, props.style];
  const back = NATIVE_GLASS && (
    <GlassView pointerEvents="none" glassEffectStyle="regular" tintColor={glass.backgroundColor} colorScheme={scheme === "dark" ? "dark" : "light"} style={[StyleSheet.absoluteFill, { borderRadius: 24 }]} />
  );
  if (!props.onPress) return <View style={style}>{back}{props.children}</View>;
  return (
    <Pressable onPress={props.onPress} accessibilityRole="button" accessibilityLabel={props.label} style={({ pressed }) => [style, pressed && (NATIVE_GLASS ? { backgroundColor: c.chip } : { opacity: 0.6 })]}>
      {back}
      {props.children}
    </Pressable>
  );
}

export function Card(props: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; title?: string }) {
  const body = (
    <>
      {props.title && <T style={{ fontSize: 17, lineHeight: 24, fontWeight: "700" }}>{props.title}</T>}
      {props.children}
    </>
  );
  return <Glass style={[{ padding: 16, gap: 8 }, props.style]} onPress={props.onPress}>{body}</Glass>;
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

export function SportLabel({ sport, virtual }: { sport: Sport; virtual?: boolean }) {
  return (
    <View style={styles.row}>
      <SportDot sport={sport} />
      <T muted small>{activityLabel({ sport, virtual })}</T>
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

/**
 * Botón. `brand`: el principal de una pantalla («Iniciar entrenamiento»), con el degradado
 * de marca cian → verde; `primary`: relleno cian; `plain` y `danger`: sobre el panel.
 */
type ButtonIcon = "play" | "check" | "ai" | "plus";
const BUTTON_ICONS = { play: ["play.fill", "▶"], check: ["checkmark", "✓"], ai: ["sparkles", "✦"], plus: ["plus", "+"] } as const;

export function Button(props: { title: string; onPress: () => void; kind?: "brand" | "primary" | "plain" | "danger"; disabled?: boolean; loading?: boolean; icon?: ButtonIcon }) {
  const c = useColors();
  const kind = props.kind ?? "primary";
  const filled = kind === "primary" || kind === "brand";
  const bg = kind === "primary" ? c.accentFill : kind === "brand" ? "transparent" : c.chip;
  const fg = filled ? c.onAccent : kind === "danger" ? c.danger : c.text;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled || props.loading}
      style={({ pressed }) => [
        { backgroundColor: bg, borderRadius: 8, minHeight: 48, justifyContent: "center", paddingHorizontal: 16, alignItems: "center", overflow: "hidden" },
        (pressed || props.disabled) && { opacity: 0.55 },
      ]}
    >
      {kind === "brand" && <BrandGradient />}
      {props.loading ? <ActivityIndicator color={fg} /> : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {props.icon && <Icon name={BUTTON_ICONS[props.icon][0]} glyph={BUTTON_ICONS[props.icon][1]} size={15} color={fg} />}
          <Text style={{ color: fg, fontSize: 16, fontWeight: filled ? "700" : "600", flexShrink: 1, textAlign: "center" }}>{props.title}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Degradado de marca (cian → verde) que llena a su padre. */
export function BrandGradient() {
  return (
    <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 10" pointerEvents="none">
      <Defs>
        <LinearGradient id="trainiq-brand" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={BRAND.cyan} />
          <Stop offset="1" stopColor={BRAND.green} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100" height="10" fill="url(#trainiq-brand)" />
    </Svg>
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
      <ActivityIndicator color={c.muted} />
    </View>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  const c = useColors();
  if (!error) return null;
  const msg = error instanceof TypeError && /network|fetch/i.test(error.message) ? "Sin conexión: esto necesita internet." : error instanceof Error ? error.message : String(error);
  return <T style={{ color: c.danger }}>{msg}</T>;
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
              backgroundColor: on ? c.accentFill : c.inputBg,
            }}
          >
            <Text style={{ color: on ? c.onAccent : c.text, fontSize: props.labels ? 20 : 15, fontWeight: "600" }}>{props.labels?.[n - 1] ?? n}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
});
