import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { BRAND, useColors } from "../../lib/theme";
import { Icon } from "../Icon";
import { timeLabel } from "./shared";

/** Barra flotante del descanso: anillo, tiempo que queda, −15 / +15 / Saltar cómo baja el pulso (con pulsómetro) y lo siguiente. */
export function RestBar(props: { left: number; total: number; next?: string; pulse?: { now: number; peak: number }; onAdd: (s: number) => void; onSkip: () => void }) {
  const c = useColors();
  const r = 15.5;
  const len = 2 * Math.PI * r;
  const frac = props.total > 0 ? Math.max(0, Math.min(1, props.left / props.total)) : 0;
  const dark = c.bg === BRAND.navy;
  return (
    <View style={[styles.bar, { backgroundColor: dark ? "#1b2a44" : BRAND.navy, borderColor: dark ? "#2b3d5c" : "transparent" }]}>
      <View style={styles.line}>
        <Svg width={46} height={46} viewBox="0 0 36 36">
          <Circle cx={18} cy={18} r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={3.5} />
          <Circle
            cx={18}
            cy={18}
            r={r}
            fill="none"
            stroke={BRAND.green}
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeDasharray={`${len}`}
            strokeDashoffset={len * (1 - frac)}
            transform="rotate(-90 18 18)"
          />
        </Svg>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.3}>Descanso</Text>
          <Text style={styles.time} numberOfLines={1} maxFontSizeMultiplier={1.2} adjustsFontSizeToFit>{timeLabel(props.left)}</Text>
        </View>
        <Btn title="−15" onPress={() => props.onAdd(-15)} />
        <Btn title="+15" onPress={() => props.onAdd(15)} />
        <Btn title="Saltar" go onPress={props.onSkip} />
      </View>
      {props.pulse ? (
        <View style={[styles.next, { flexDirection: "row", alignItems: "center", gap: 6 }]}>
          <Icon name="heart.fill" glyph="♥" color="#f43f5e" size={14} />
          <Text style={{ color: "#b6c3d8", fontSize: 12.5 }}>
            {props.pulse.peak - props.pulse.now >= 3 ? (
              <>Bajando: <Text style={styles.strong}>de {props.pulse.peak} a {props.pulse.now}</Text> ppm desde la serie</>
            ) : (
              <>Pulso: <Text style={styles.strong}>{props.pulse.now}</Text> ppm</>
            )}
          </Text>
        </View>
      ) : null}
      {props.next ? (
        <Text style={styles.next} numberOfLines={2}>
          Siguiente: <Text style={{ color: "#fff", fontWeight: "700" }}>{props.next}</Text>
        </Text>
      ) : null}
    </View>
  );
}

function Btn({ title, onPress, go }: { title: string; onPress: () => void; go?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.btn, { backgroundColor: go ? BRAND.cyan : "rgba(255,255,255,0.09)" }, pressed && { opacity: 0.6 }]}
    >
      <Text maxFontSizeMultiplier={1.2} style={{ color: go ? BRAND.navy : "#e6edf7", fontWeight: "800", fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 24,
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 8,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { color: "#8a9ab5", fontSize: 12 },
  time: { color: "#fff", fontSize: 30, fontWeight: "800", fontVariant: ["tabular-nums"] },
  strong: { color: "#fff", fontWeight: "700", fontVariant: ["tabular-nums"] },
  btn: { minHeight: 40, justifyContent: "center", paddingHorizontal: 12, borderRadius: 8 },
  next: { color: "#b6c3d8", fontSize: 12.5, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.12)", paddingTop: 8 },
});
