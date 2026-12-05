import type { SFSymbol } from "expo-symbols";
import { T } from "./ui";

export function Icon(props: { name: SFSymbol; color: string; size?: number; glyph: string }) {
  return <T style={{ color: props.color, fontSize: props.size ?? 20 }}>{props.glyph}</T>;
}
