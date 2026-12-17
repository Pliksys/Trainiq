import type { Exercise } from "@trainiq/client";
import type { AddWhere, LiveSession, NewExercise } from "@trainiq/core";
import { entryDefaults, isGrouped } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { api } from "../../lib/api";
import { equipmentLabel, muscleLabel } from "../../lib/labels";
import { useColors } from "../../lib/theme";
import { ExerciseThumb } from "../ExerciseThumb";
import { Button, T } from "../ui";

const EQUIPMENT = ["bodyweight", "dumbbell", "barbell", "kettlebell", "machine", "cable", "band"] as const;

/** Lo que se añade de un ejercicio del catálogo: cómo se apunta y si va por tiempo. */
export function toNewExercise(e: Exercise): NewExercise {
  return { exerciseId: e.id, name: e.name, ...entryDefaults(e), timed: e.defaultMeasure === "time" };
}

/**
 * Hoja «Añadir ejercicio»: buscador del catálogo (y los propios) con filtro por material,
 * selección de uno o varios y dónde van: al final, después del actual o en superserie con
 * un ejercicio de la sesión que no esté ya en una.
 */
export function AddExerciseSheet(props: { visible: boolean; session: LiveSession; currentBlock: number | null; onClose: () => void; onAdd: (list: NewExercise[], where: AddWhere) => void }) {
  const c = useColors();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [equipment, setEquipment] = useState<string | null>(null);
  const [picked, setPicked] = useState<Exercise[]>([]);
  const [whereKind, setWhereKind] = useState<AddWhere["kind"]>("end");
  const [ssBlock, setSsBlock] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!props.visible) return;
    setQ("");
    setPicked([]);
    setWhereKind("end");
    setSsBlock(null);
  }, [props.visible]);
  const results = useQuery({
    queryKey: ["exercise-search", debounced, equipment],
    queryFn: () => api.exercises.search({ q: debounced || undefined, equipment: equipment ?? undefined, limit: 60 }),
    enabled: props.visible,
  });
  const isPicked = (id: string) => picked.some((p) => p.id === id);
  const toggle = (e: Exercise) => setPicked((x) => (isPicked(e.id) ? x.filter((p) => p.id !== e.id) : [...x, e]));
  const where: AddWhere | null =
    whereKind === "end" ? { kind: "end" } : whereKind === "after" ? (props.currentBlock != null ? { kind: "after", b: props.currentBlock } : { kind: "end" }) : ssBlock != null ? { kind: "superset", b: ssBlock } : null;
  const canAdd = picked.length > 0 && where != null;

  const chip = (label: string, on: boolean, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} style={[styles.chip, { backgroundColor: on ? c.accentFill : c.panel2 }]}>
      <T small style={{ color: on ? c.onAccent : c.muted, fontWeight: "600" }}>{label}</T>
    </Pressable>
  );
  const seg = (k: AddWhere["kind"], label: string) => (
    <Pressable
      onPress={() => setWhereKind(k)}
      style={[styles.seg, { backgroundColor: whereKind === k ? c.accentSoft : c.panel2, borderColor: whereKind === k ? c.accent : "transparent" }]}
    >
      <T small style={{ color: whereKind === k ? c.accent : c.muted, fontWeight: "600", textAlign: "center" }}>{label}</T>
    </Pressable>
  );

  return (
    <Modal visible={props.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={props.onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={styles.top}>
          <Pressable onPress={props.onClose} hitSlop={8}>
            <T style={{ color: c.accent }}>Cancelar</T>
          </Pressable>
          <T bold>Añadir ejercicio</T>
          <View style={{ width: 64 }} />
        </View>
        <View style={{ paddingHorizontal: 14, gap: 10 }}>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Buscar ejercicio"
            placeholderTextColor={c.muted}
            autoCorrect={false}
            clearButtonMode="while-editing"
            style={[styles.search, { backgroundColor: c.panel2, color: c.text }]}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {chip("Todos", equipment == null, () => setEquipment(null))}
            {EQUIPMENT.map((e) => chip(equipmentLabel(e), equipment === e, () => setEquipment(equipment === e ? null : e)))}
          </ScrollView>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 6, paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
          {picked.filter((p) => !(results.data ?? []).some((r) => r.id === p.id)).map((e) => (
            <ExRow key={e.id} e={e} on onPress={() => toggle(e)} />
          ))}
          {(results.data ?? []).map((e) => (
            <ExRow key={e.id} e={e} on={isPicked(e.id)} onPress={() => toggle(e)} />
          ))}
          {results.isSuccess && !results.data.length && (
            <T muted small style={{ textAlign: "center", padding: 20 }}>
              Nada con «{debounced}». Los ejercicios propios se crean en la web.
            </T>
          )}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: c.border, backgroundColor: c.bg }]}>
          <T small muted style={{ fontWeight: "700", letterSpacing: 0.4 }}>DÓNDE</T>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {seg("end", "Al final")}
            {seg("after", "Después del actual")}
            {seg("superset", "En superserie con…")}
          </View>
          {whereKind === "superset" && (
            <ScrollView style={[styles.pick, { backgroundColor: c.panel, borderColor: c.border }]} nestedScrollEnabled>
              {props.session.blocks.map((b, i) => {
                const grouped = isGrouped(b);
                const on = ssBlock === i;
                const done = b.exercises.every((e) => e.sets.every((s) => s.done));
                return (
                  <Pressable key={b.key} disabled={grouped} onPress={() => setSsBlock(i)} style={[styles.opt, { borderBottomColor: c.border }]}>
                    <View style={[styles.radio, { borderColor: on ? c.accent : c.faint, borderWidth: on ? 6 : 2 }]} />
                    <T style={{ flex: 1, color: grouped ? c.faint : c.text }} numberOfLines={1}>
                      {b.exercises.map((e) => e.name).join(" + ")}
                    </T>
                    {grouped ? <T small muted>ya en superserie</T> : done ? <T small muted>hecho</T> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          <Button
            title={picked.length > 1 ? `Añadir ${picked.length} ejercicios` : "Añadir ejercicio"}
            disabled={!canAdd}
            onPress={() => {
              if (!where) return;
              props.onAdd(picked.map(toNewExercise), where);
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

function ExRow({ e, on, onPress }: { e: Exercise; on: boolean; onPress: () => void }) {
  const c = useColors();
  const meta = [e.primaryMuscles.slice(0, 2).map(muscleLabel).join(", "), e.equipment.slice(0, 2).map(equipmentLabel).join(", ")].filter(Boolean).join(" · ");
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: c.panel, borderColor: on ? c.accent : c.border, borderWidth: on ? 1.5 : StyleSheet.hairlineWidth },
        pressed && { opacity: 0.7 },
      ]}
    >
      <ExerciseThumb name={e.name} images={e.images} size={40} />
      <View style={{ flex: 1 }}>
        <T bold numberOfLines={1}>{e.name}</T>
        {meta ? <T small muted numberOfLines={1}>{meta}</T> : null}
      </View>
      <View style={[styles.plus, { backgroundColor: on ? c.accentFill : c.accentSoft }]}>
        <T style={{ color: on ? c.onAccent : c.accent, fontWeight: "800" }}>{on ? "✓" : "+"}</T>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 14, paddingTop: 18 },
  search: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  chip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 12, padding: 8 },
  plus: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, padding: 14, paddingBottom: 30, gap: 8 },
  seg: { flex: 1, borderRadius: 10, borderWidth: 1, paddingVertical: 8, paddingHorizontal: 4, justifyContent: "center" },
  pick: { maxHeight: 180, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  opt: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  radio: { width: 20, height: 20, borderRadius: 10 },
});
