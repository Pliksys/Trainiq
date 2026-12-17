import type { LiveSession } from "@trainiq/core";
import { isGrouped, mergeLiveBlocks, moveLiveBlock, splitLiveBlock } from "@trainiq/core";
import { useEffect, useState } from "react";
import { ActionSheetIOS, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useColors } from "../../lib/theme";
import { ExerciseThumb } from "../ExerciseThumb";
import { T } from "../ui";
import { Badge, useSupersetStyles } from "./shared";

/**
 * Hoja «Ordenar ejercicios»: se toca un ejercicio (o una superserie entera) para elegirlo y
 * se mueve con ▲ ▼. Abajo, «Superserie con…» lo une con otro y «Separar» deshace la
 * superserie. Los cambios se aplican al pulsar «Hecho».
 */
export function ReorderSheet(props: { visible: boolean; session: LiveSession; images: (id: string) => string[] | undefined; onClose: () => void; onApply: (s: LiveSession) => void }) {
  const c = useColors();
  const [draft, setDraft] = useState(props.session);
  const [selKey, setSelKey] = useState<string | null>(null);
  useEffect(() => {
    if (props.visible) {
      setDraft(props.session);
      setSelKey(null);
    }
  }, [props.visible, props.session]);
  const ss = useSupersetStyles(draft.blocks);
  const sel = selKey ? draft.blocks.findIndex((b) => b.key === selKey) : -1;
  const selBlock = sel >= 0 ? draft.blocks[sel] : undefined;

  const move = (d: -1 | 1) => {
    if (sel < 0) return;
    setDraft((s) => moveLiveBlock(s, sel, sel + d));
  };
  const supersetWith = () => {
    if (sel < 0 || !selBlock) return;
    const others = draft.blocks.map((b, i) => ({ b, i })).filter(({ b, i }) => i !== sel && !isGrouped(b));
    if (!others.length) return Alert.alert("No hay otro ejercicio libre", "Todos los demás ya están en una superserie.");
    const into = selBlock.key;
    const pick = (i: number) => {
      setDraft((s) => mergeLiveBlocks(s, i, s.blocks.findIndex((b) => b.key === into)));
      setSelKey(into);
    };
    const labels = others.map(({ b }) => b.exercises[0]!.name);
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions({ title: "Superserie con", options: [...labels, "Cancelar"], cancelButtonIndex: labels.length }, (k) => {
        const o = others[k];
        if (o) pick(o.i);
      });
    } else {
      Alert.alert("Superserie con", undefined, [...others.map(({ b, i }) => ({ text: b.exercises[0]!.name, onPress: () => pick(i) })), { text: "Cancelar", style: "cancel" as const }]);
    }
  };

  const tool = (label: string, onPress: () => void, disabled = false) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.tool, { backgroundColor: c.panel2 }, (pressed || disabled) && { opacity: 0.4 }]}
    >
      <T style={{ color: c.accent, fontWeight: "800", textAlign: "center" }}>{label}</T>
    </Pressable>
  );

  return (
    <Modal visible={props.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={props.onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={styles.top}>
          <Pressable onPress={props.onClose} hitSlop={8}>
            <T style={{ color: c.accent }}>Cancelar</T>
          </Pressable>
          <T bold>Ordenar ejercicios</T>
          <Pressable onPress={() => props.onApply(draft)} hitSlop={8}>
            <T style={{ color: c.accent, fontWeight: "700" }}>Hecho</T>
          </Pressable>
        </View>
        <T small muted style={{ textAlign: "center", paddingHorizontal: 20, paddingBottom: 8 }}>
          Toca un ejercicio o una superserie y muévelo con ▲ ▼.
        </T>
        <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 20 }}>
          {draft.blocks.map((b, i) => {
            const grouped = isGrouped(b);
            const style = ss.get(b.key);
            const on = i === sel;
            return (
              <Pressable
                key={b.key}
                onPress={() => setSelKey(on ? null : b.key)}
                style={[
                  styles.block,
                  { backgroundColor: on ? c.accentSoft : c.panel, borderColor: on ? c.accent : c.border, borderWidth: on ? 2 : 1 },
                  grouped && style && { borderLeftWidth: 4, borderLeftColor: style.color },
                ]}
              >
                {grouped && style && (
                  <T small style={{ color: style.color, fontWeight: "800", letterSpacing: 0.5 }}>SUPERSERIE {style.letter}</T>
                )}
                {b.exercises.map((e) => (
                  <View key={e.key} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <ExerciseThumb name={e.name} images={props.images(e.exerciseId)} size={36} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <T bold numberOfLines={1} style={{ flexShrink: 1 }}>{e.name}</T>
                        {e.added && <Badge text="AÑADIDO" color={c.warn} bg={c.warn + "26"} />}
                      </View>
                      <T small muted>
                        {e.sets.length} series{e.sets.some((s) => s.done) ? ` · ${e.sets.filter((s) => s.done).length} hechas` : ""}
                      </T>
                    </View>
                  </View>
                ))}
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={[styles.bar, { borderTopColor: c.border, backgroundColor: c.bg }]}>
          {selBlock ? (
            <>
              <T small muted numberOfLines={1} style={{ textAlign: "center" }}>
                {selBlock.exercises.map((e) => e.name).join(" + ")}
              </T>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {tool("▲ Subir", () => move(-1), sel <= 0)}
                {tool("▼ Bajar", () => move(1), sel >= draft.blocks.length - 1)}
              </View>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {isGrouped(selBlock)
                  ? tool("Separar superserie", () => setDraft((s) => splitLiveBlock(s, sel)))
                  : tool("Superserie con…", supersetWith)}
              </View>
            </>
          ) : (
            <T small muted style={{ textAlign: "center", paddingVertical: 10 }}>Elige un ejercicio para moverlo.</T>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 14, paddingTop: 18 },
  block: { borderRadius: 12, padding: 10, marginBottom: 8, gap: 6 },
  bar: { borderTopWidth: StyleSheet.hairlineWidth, padding: 14, paddingBottom: 34, gap: 8 },
  tool: { flex: 1, borderRadius: 12, paddingVertical: 12 },
});
