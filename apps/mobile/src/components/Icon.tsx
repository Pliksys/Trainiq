import { SymbolView, type SFSymbol } from "expo-symbols";

/** Icono SF Symbols de iOS (en web, Icon.web.tsx pinta el carácter de reserva). */
export function Icon(props: { name: SFSymbol; color: string; size?: number; glyph: string }) {
  return <SymbolView name={props.name} tintColor={props.color} size={props.size ?? 20} />;
}
