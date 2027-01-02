import { Pressable, View } from "react-native";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/** Control segmentado (como el de iOS). */
export function Segmented<K extends string>({ value, onChange, options }: { value: K; onChange: (v: K) => void; options: [K, string][] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", backgroundColor: c.chip, borderRadius: 24, padding: 4 }}>
      {options.map(([k, label]) => (
        <Pressable
          key={k}
          onPress={() => onChange(k)}
          style={{ flex: 1, minHeight: 40, justifyContent: "center", borderRadius: 20, alignItems: "center", backgroundColor: value === k ? c.text : "transparent" }}
        >
          <T small bold style={{ color: value === k ? c.bg : c.muted }}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}
