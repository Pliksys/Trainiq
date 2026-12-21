import { formatDuration, formatPace, parsePace } from "@trainiq/core";
import { useEffect, useState } from "react";
import { ActionSheetIOS, Alert, Platform, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/** "1:15:00", "45:00" o "45" (minutos) → segundos. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  if (/^\d+$/.test(t)) return Number(t) * 60;
  const m = /^(?:(\d+):)?(\d{1,2}):([0-5]\d)$/.exec(t);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

type Mode = "int" | "decimal" | "pace" | "duration";

const show = (v: number | null | undefined, mode: Mode) =>
  v == null ? "" : mode === "pace" ? formatPace(v) : mode === "duration" ? formatDuration(v) : mode === "decimal" ? String(Math.round(v * 100) / 100) : String(Math.round(v));

/**
 * Campo numérico que aplica el valor al terminar de editar: entero, decimal, ritmo
 * (m:ss) o duración (h:mm:ss, o minutos sueltos).
 */
export function NumField(props: {
  label?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  mode?: Mode;
  placeholder?: string;
  suffix?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const mode = props.mode ?? "int";
  const [text, setText] = useState(show(props.value, mode));
  useEffect(() => setText(show(props.value, mode)), [props.value, mode]);
  const commit = () => {
    const t = text.trim();
    if (!t) return props.onChange(null);
    const v = mode === "pace" ? parsePace(t) : mode === "duration" ? parseDuration(t) : Number(t.replace(",", "."));
    if (v != null && Number.isFinite(v) && v >= 0) props.onChange(mode === "int" ? Math.round(v) : v);
    else setText(show(props.value, mode));
  };
  return (
    <View style={[{ flex: 1, minWidth: 0, gap: 4 }, props.style]}>
      {props.label && <T muted small numberOfLines={1}>{props.label}</T>}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <TextInput
          value={text}
          onChangeText={setText}
          onEndEditing={commit}
          onBlur={commit}
          placeholder={props.placeholder ?? (mode === "pace" ? "m:ss" : mode === "duration" ? "h:mm:ss" : "—")}
          placeholderTextColor={c.muted}
          keyboardType={mode === "int" ? "number-pad" : mode === "decimal" ? "decimal-pad" : "numbers-and-punctuation"}
          returnKeyType="done"
          style={[styles.input, { flex: 1, minWidth: 0, color: c.text, borderColor: c.border, backgroundColor: c.bg }]}
        />
        {props.suffix && <T muted small>{props.suffix}</T>}
      </View>
    </View>
  );
}

/** Campo de texto (una línea o varias). */
export function TextField(props: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  /** Para correos: teclado de email, sin mayúscula inicial ni autocorrección. */
  email?: boolean;
}) {
  const c = useColors();
  return (
    <View style={{ gap: 4 }}>
      {props.label && <T muted small>{props.label}</T>}
      <TextInput
        value={props.value}
        onChangeText={props.onChange}
        placeholder={props.placeholder}
        placeholderTextColor={c.muted}
        multiline={props.multiline}
        {...(props.email ? { keyboardType: "email-address" as const, autoCapitalize: "none" as const, autoCorrect: false, autoComplete: "email" as const } : {})}
        style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.bg }, props.multiline && { minHeight: 90, textAlignVertical: "top" }]}
      />
    </View>
  );
}

/** Elegir de una lista con la hoja de acciones de iOS. */
export function pickFrom(title: string, options: string[], onPick: (i: number) => void, destructiveIndex?: number) {
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: [...options, "Cancelar"], cancelButtonIndex: options.length, destructiveButtonIndex: destructiveIndex },
      (i) => {
        if (i < options.length) onPick(i);
      },
    );
  } else {
    Alert.alert(title, undefined, [...options.slice(0, 2).map((o, i) => ({ text: o, onPress: () => onPick(i) })), { text: "Cancelar", style: "cancel" }]);
  }
}

const styles = StyleSheet.create({
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 17 },
});
