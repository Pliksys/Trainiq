import { Pressable, View } from "react-native";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/** Control segmentado (como el de iOS). */
export function Segmented<K extends string>({ value, onChange, options }: { value: K; onChange: (v: K) => void; options: [K, string][] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", backgroundColor: "#e4e4e9", borderRadius: 9, padding: 2 }}>
      {options.map(([k, label]) => (
        <Pressable
          key={k}
          onPress={() => onChange(k)}
          style={{ flex: 1, paddingVertical: 7, borderRadius: 7, alignItems: "center", backgroundColor: value === k ? c.panel : "transparent" }}
        >
          <T small bold={value === k}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}
