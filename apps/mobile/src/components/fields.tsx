import { formatDuration, formatPace, type NumFieldMode } from "@trainiq/core";
import { ActionSheetIOS, Alert, Platform, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { useNumText } from "../lib/numText";
import { useColors } from "../lib/theme";
import { T } from "./ui";

const show = (v: number | null | undefined, mode: NumFieldMode) =>
  v == null ? "" : mode === "pace" ? formatPace(v) : mode === "duration" ? formatDuration(v) : mode === "decimal" ? String(Math.round(v * 100) / 100) : String(Math.round(v));

/**
 * Campo numérico que aplica el valor según se escribe: entero, decimal, ritmo
 * (m:ss) o duración (h:mm:ss, o minutos sueltos).
 */
export function NumField(props: {
  label?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  mode?: NumFieldMode;
  placeholder?: string;
  suffix?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const mode = props.mode ?? "int";
  const { input } = useNumText({ value: props.value, mode, show: (v) => show(v, mode), onChange: props.onChange });
  return (
    <View style={[{ flex: 1, minWidth: 0, gap: 4 }, props.style]}>
      {props.label && <T muted small numberOfLines={1}>{props.label}</T>}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <TextInput
          {...input}
          placeholder={props.placeholder ?? (mode === "pace" ? "m:ss" : mode === "duration" ? "h:mm:ss" : "—")}
          placeholderTextColor={c.muted}
          keyboardType={mode === "int" ? "number-pad" : mode === "decimal" ? "decimal-pad" : "numbers-and-punctuation"}
          returnKeyType="done"
          inputAccessoryViewButtonLabel="Listo"
          style={[styles.input, { flex: 1, minWidth: 0, color: c.text, borderColor: "transparent", backgroundColor: c.inputBg }]}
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
        style={[styles.input, { color: c.text, borderColor: "transparent", backgroundColor: c.inputBg }, props.multiline && { minHeight: 90, textAlignVertical: "top" }]}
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
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 12, fontSize: 17 },
});
