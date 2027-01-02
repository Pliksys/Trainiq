import { Pressable, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { useColors } from "../lib/theme";

export const FEEL_LABELS = ["Muy débil", "Débil", "Normal", "Fuerte", "Muy fuerte"];

/** Las mismas caras que en la web (`components/Icon.tsx`, `feel1` a `feel5`). */
const FACES = [
  "M8.5 16.5a4 4 0 0 1 7 0M7.5 9l2.5 1.5L7.5 12M16.5 9 14 10.5l2.5 1.5",
  "M8.5 16a4.5 4.5 0 0 1 7 0M9 10h.01M15 10h.01",
  "M8.5 15h7M9 10h.01M15 10h.01",
  "M8.5 14.5a4.5 4.5 0 0 0 7 0M9 10h.01M15 10h.01",
  "M7.5 13.5h9a4.5 4.5 0 0 1-9 0zM8 10.5a1.3 1.3 0 0 1 2.5 0M13.5 10.5a1.3 1.3 0 0 1 2.5 0",
];

export function FeelFace({ feel, size = 18, color }: { feel: number; size?: number; color?: string }) {
  const c = useColors();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? c.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={12} cy={12} r={8.5} />
      <Path d={FACES[feel - 1] ?? FACES[2]!} />
    </Svg>
  );
}

/** Cinco caras; lo elegido lo dice el título de encima, que así no se corta con letra grande. */
export function FeelPicker({ value, onChange }: { value: number | null | undefined; onChange: (v: number | null) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {FEEL_LABELS.map((label, i) => {
        const on = value === i + 1;
        return (
          <Pressable
            key={label}
            onPress={() => onChange(on ? null : i + 1)}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            style={{ flex: 1, minHeight: 48, borderRadius: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, backgroundColor: on ? c.accentSoft : c.chip, borderColor: on ? c.accent : "transparent" }}
          >
            <FeelFace feel={i + 1} size={28} color={on ? c.accent : c.text} />
          </Pressable>
        );
      })}
    </View>
  );
}
