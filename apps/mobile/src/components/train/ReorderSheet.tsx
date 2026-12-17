import type { LiveSession } from "@trainiq/core";
import { isGrouped, mergeLiveBlocks, moveLiveBlock, splitLiveBlock } from "@trainiq/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Modal, PanResponder, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useColors } from "../../lib/theme";
import { ExerciseThumb } from "../ExerciseThumb";
import { T } from "../ui";
import { Badge } from "./shared";

type Drop = { kind: "move"; to: number } | { kind: "merge"; into: number };

/**
 * Hoja «Ordenar ejercicios»: cada ejercicio (o superserie entera) se arrastra por ≡ a su
 * sitio. Soltarlo encima de otro los une en superserie; «Separar» la deshace. Los cambios se
 * aplican al pulsar «Hecho».
 */
export function ReorderSheet(props: { visible: boolean; session: LiveSession; images: (id: string) => string[] | undefined; onClose: () => void; onApply: (s: LiveSession) => void }) {
  const c = useColors();
  const [draft, setDraft] = useState(props.session);
  const [drag, setDrag] = useState<number | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [scroll, setScroll] = useState(true);
  const layouts = useRef<{ y: number; h: number }[]>([]);
  const dy = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (props.visible) setDraft(props.session);
  }, [props.visible, props.session]);

  // Dónde cae el bloque i desplazado d: encima de otro (en su mitad central) o entre dos.
  const target = (i: number, d: number): Drop => {
    const me = layouts.current[i];
    if (!me) return { kind: "move", to: i };
    const centre = me.y + me.h / 2 + d;
    for (let j = 0; j < layouts.current.length; j++) {
      const l = layouts.current[j];
      if (j === i || !l) continue;
      if (centre > l.y + l.h * 0.3 && centre < l.y + l.h * 0.7) return { kind: "merge", into: j };
    }
    const before = layouts.current.filter((l, j) => j !== i && l && l.y + l.h / 2 < centre).length;
    return { kind: "move", to: before };
  };

  // Un PanResponder estable por posición: si se recreara en cada render, el gesto en curso
  // perdería su estado al moverse.
  const count = draft.blocks.length;
  const responders = useMemo(() => Array.from({ length: count }, (_, i) => makeResponder(i)), [count]);
  function makeResponder(i: number) {
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        dy.setValue(0);
        setDrag(i);
        setScroll(false);
        setDrop(null);
      },
      onPanResponderMove: (_, g) => {
        dy.setValue(g.dy);
        setDrop(target(i, g.dy));
      },
      onPanResponderRelease: (_, g) => {
        const t = target(i, g.dy);
        setDraft((s) => (t.kind === "merge" ? mergeLiveBlocks(s, i, t.into) : moveLiveBlock(s, i, t.to)));
        setDrag(null);
        setDrop(null);
        setScroll(true);
        dy.setValue(0);
      },
      onPanResponderTerminate: () => {
        setDrag(null);
        setDrop(null);
        setScroll(true);
        dy.setValue(0);
      },
    });
  }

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
          Arrastra con ≡. Suelta un ejercicio encima de otro para hacer superserie.
        </T>
        <ScrollView scrollEnabled={scroll} contentContainerStyle={{ padding: 12, paddingBottom: 40 }}>
          {draft.blocks.map((b, i) => {
            const grouped = isGrouped(b);
            const dragging = drag === i;
            const mergeHere = drop?.kind === "merge" && drop.into === i;
            const lineBefore = drag != null && drop?.kind === "move" && drop.to === (i > drag ? i - 1 : i) && i !== drag && drop.to !== drag;
            return (
              <View key={b.key} onLayout={(ev) => (layouts.current[i] = { y: ev.nativeEvent.layout.y, h: ev.nativeEvent.layout.height })}>
                {lineBefore && <View style={[styles.line, { backgroundColor: c.accent }]} />}
                <Animated.View
                  style={[
                    styles.block,
                    { backgroundColor: c.panel, borderColor: mergeHere || dragging ? c.accent : c.border },
                    grouped && { borderLeftWidth: 3, borderLeftColor: c.accent },
                    mergeHere && { backgroundColor: c.accentSoft },
                    dragging && { transform: [{ translateY: dy }, { scale: 1.03 }], zIndex: 10, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 8 } },
                  ]}
                >
                  <View style={{ flex: 1, gap: 6 }}>
                    {grouped && (
                      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                        <T small style={{ color: c.accent, fontWeight: "800", letterSpacing: 0.5 }}>SUPERSERIE</T>
                        <Pressable onPress={() => setDraft((s) => splitLiveBlock(s, i))} hitSlop={8}>
                          <T small muted style={{ fontWeight: "600" }}>Separar</T>
                        </Pressable>
                      </View>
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
                    {mergeHere && <T small style={{ color: c.accent, fontWeight: "700" }}>Suelta para hacer superserie</T>}
                  </View>
                  <View {...responders[i]?.panHandlers} hitSlop={10} style={styles.handle} accessibilityLabel="Arrastrar para ordenar">
                    <T style={{ color: dragging ? c.accent : c.faint, fontSize: 24 }}>≡</T>
                  </View>
                </Animated.View>
              </View>
            );
          })}
          {drag != null && drop?.kind === "move" && drop.to >= draft.blocks.length - 1 && drag !== draft.blocks.length - 1 && (
            <View style={[styles.line, { backgroundColor: c.accent }]} />
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 14, paddingTop: 18 },
  block: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, padding: 10, marginBottom: 8 },
  handle: { paddingHorizontal: 8, paddingVertical: 6, alignSelf: "stretch", justifyContent: "center" },
  line: { height: 3, borderRadius: 2, marginBottom: 6, marginTop: -3 },
});
