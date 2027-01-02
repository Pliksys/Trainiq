import { Children, isValidElement, useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, TextInput, View } from "react-native";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/**
 * Listas agrupadas de iOS (Ajustes): secciones con cabecera en mayúsculas y filas con
 * valor a la derecha y chevron.
 */
export function ListSection(props: { title?: ReactNode; footer?: string; children: ReactNode }) {
  const c = useColors();
  const rows = Children.toArray(props.children).filter(isValidElement);
  return (
    <View style={{ gap: 6 }}>
      {props.title != null &&
        (typeof props.title === "string" ? (
          <T muted small style={{ textTransform: "uppercase", paddingHorizontal: 16, letterSpacing: 0.3 }}>{props.title}</T>
        ) : (
          props.title
        ))}
      <View style={{ backgroundColor: c.panel, borderRadius: 12, overflow: "hidden" }}>
        {rows.map((r, i) => (
          <View key={i}>
            {i > 0 && <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 16 }} />}
            {r}
          </View>
        ))}
      </View>
      {props.footer && <T muted small style={{ paddingHorizontal: 16 }}>{props.footer}</T>}
    </View>
  );
}

/** Fila: etiqueta, valor (gris) y chevron si se puede pulsar. */
export function ListRow(props: {
  label: ReactNode;
  value?: ReactNode;
  onPress?: () => void;
  left?: ReactNode;
  right?: ReactNode;
  tone?: "accent" | "danger";
  chevron?: boolean;
}) {
  const c = useColors();
  const color = props.tone === "danger" ? c.danger : props.tone === "accent" ? c.accent : c.text;
  const chevron = props.chevron ?? (!!props.onPress && !props.tone);
  const body = (
    <View style={styles.row}>
      {props.left}
      {typeof props.label === "string" ? <T style={{ color, fontSize: 17, flexShrink: 0 }}>{props.label}</T> : props.label}
      <View style={{ flex: 1, alignItems: "flex-end" }}>
        {typeof props.value === "string" || typeof props.value === "number" ? (
          <T muted numberOfLines={1} style={{ fontSize: 17 }}>{props.value}</T>
        ) : (
          props.value
        )}
      </View>
      {props.right}
      {chevron && <T style={{ color: c.faint, fontSize: 20, marginLeft: 2 }}>›</T>}
    </View>
  );
  if (!props.onPress) return body;
  return (
    <Pressable onPress={props.onPress} style={({ pressed }) => pressed && { backgroundColor: c.border }}>
      {body}
    </Pressable>
  );
}

/** Fila con interruptor. */
export function ListSwitch(props: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return <ListRow label={props.label} right={<Switch value={props.value} onValueChange={props.onChange} />} />;
}

/** Fila editable: el valor de la derecha es un campo que se aplica al terminar de editar. */
export function ListInput(props: {
  label: string;
  value: string;
  onCommit: (text: string) => void;
  placeholder?: string;
  suffix?: string;
  keyboardType?: "default" | "number-pad" | "decimal-pad" | "numbers-and-punctuation";
}) {
  const c = useColors();
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  const commit = () => {
    if (text.trim() !== props.value) props.onCommit(text.trim());
  };
  return (
    <ListRow
      label={props.label}
      chevron={false}
      value={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "stretch" }}>
          <TextInput
            value={text}
            onChangeText={setText}
            onEndEditing={commit}
            onBlur={commit}
            placeholder={props.placeholder ?? "—"}
            placeholderTextColor={c.faint}
            keyboardType={props.keyboardType}
            returnKeyType="done"
            inputAccessoryViewButtonLabel="Listo"
            textAlign="right"
            style={{ flex: 1, minWidth: 0, fontSize: 17, color: c.muted, paddingVertical: 0, textAlign: "right" }}
          />
          {props.suffix && <T muted style={{ fontSize: 17 }}>{props.suffix}</T>}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 50, paddingVertical: 10 },
});
