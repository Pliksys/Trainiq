import type { DoneSet, LiveExercise, LivePos, LiveSet } from "@trainiq/core";
import { carriedLoadKg, isLivePr } from "@trainiq/core";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useNumText } from "../../lib/numText";
import { useColors } from "../../lib/theme";
import { ExerciseThumb } from "../ExerciseThumb";
import { ExerciseTags } from "../Strength";
import { SwipeRow } from "../SwipeRow";
import { T } from "../ui";
import { Badge, Pill, PrBadge, fallbackOf, isTimed, setLabels, shortSet, type PrevInfo } from "./shared";
import { Icon } from "../Icon";

type Patch = Partial<Pick<LiveSet, "done" | "reps" | "loadKg" | "durationS">>;

/**
 * Un ejercicio de la sesión en la vista de lista: cabecera (se desliza para quitarlo) y la
 * tabla de series con lo de la última vez, kg, reps (o tiempo) y ✓. Cada serie se desliza
 * para eliminarla.
 */
export function ExerciseCard(props: {
  ex: LiveExercise;
  b: number;
  e: number;
  images?: string[];
  prev?: PrevInfo;
  /** Serie que toca ahora (se resalta). */
  current: LivePos | null;
  onSet: (p: LivePos, patch: Patch) => void;
  onToggleDone: (p: LivePos) => void;
  onRemoveSet: (p: LivePos) => void;
  onAddSet: () => void;
  onRemove: () => void;
  onMenu: () => void;
  onOpen: () => void;
}) {
  const c = useColors();
  const { ex, b, e, prev } = props;
  const timed = isTimed(ex);
  const labels = setLabels(ex);
  const isCurrentEx = props.current?.b === b && props.current?.e === e;
  return (
    <View style={[styles.card, { backgroundColor: c.panel, borderColor: isCurrentEx ? c.accent : c.border }, isCurrentEx && { borderWidth: 1.5 }]}>
      <SwipeRow right={[{ label: "Quitar", color: c.danger, onPress: props.onRemove }]}>
        <View style={[styles.head, { backgroundColor: c.panel }]}>
          <ExerciseThumb name={ex.name} images={props.images} size={46} onPress={props.onOpen} />
          <Pressable onPress={props.onOpen} style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <T bold style={{ fontSize: 16 }}>{ex.name}</T>
              {ex.added && <Badge text="AÑADIDO" color={c.warn} bg={c.warn + "26"} />}
            </View>
            <ExerciseTags ex={ex} />
          </Pressable>
          <Pressable onPress={props.onMenu} hitSlop={10} accessibilityLabel="Opciones del ejercicio">
            <Icon name="ellipsis" color={c.muted} size={20} glyph="⋯" />
          </Pressable>
        </View>
      </SwipeRow>
      {ex.notes ? <T muted small>{ex.notes}</T> : null}
      <View style={styles.headerRow}>
        <T maxFontSizeMultiplier={1.2} style={[styles.th, { color: c.muted, width: 44 }]}>Serie</T>
        <T maxFontSizeMultiplier={1.2} style={[styles.th, { color: c.muted, flex: 1, textAlign: "left", paddingLeft: 8 }]} numberOfLines={1}>Anterior</T>
        <T maxFontSizeMultiplier={1.2} style={[styles.th, { color: c.muted, width: 62 }]}>{ex.perDumbbell ? "Kg ×2" : "Kg"}</T>
        <T maxFontSizeMultiplier={1.2} style={[styles.th, { color: c.muted, width: 62 }]}>{timed ? "Seg" : ex.perSide ? "Reps/l" : "Reps"}</T>
        <T maxFontSizeMultiplier={1.2} style={[styles.th, { color: c.muted, width: 40 }]}>✓</T>
      </View>
      {ex.sets.map((s, si) => {
        const p = { b, e, s: si };
        const now = props.current?.b === b && props.current.e === e && props.current.s === si;
        const pr = s.done && isLivePr(s, prev?.records);
        return (
          <SwipeRow key={s.key} right={[{ label: "Eliminar", color: c.danger, onPress: () => props.onRemoveSet(p) }]}>
            <SetRow
              label={labels[si]!}
              set={s}
              prev={prev?.sets[si]}
              carriedKg={carriedLoadKg(ex, si)}
              timed={timed}
              now={now}
              pr={pr}
              onPatch={(patch) => props.onSet(p, patch)}
              onToggle={() => props.onToggleDone(p)}
            />
          </SwipeRow>
        );
      })}
      <View style={{ flexDirection: "row", justifyContent: "center", paddingTop: 4 }}>
        <Pill title="+ Añadir serie" onPress={props.onAddSet} />
      </View>
    </View>
  );
}

function SetRow(props: { label: string; set: LiveSet; prev?: DoneSet; carriedKg: number | null; timed: boolean; now: boolean; pr: boolean; onPatch: (p: Patch) => void; onToggle: () => void }) {
  const c = useColors();
  const { set, timed } = props;
  const fb = fallbackOf(set, props.prev, props.carriedKg);
  const [bad, setBad] = useState({ load: false, amount: false });
  const toggle = () => {
    if (!set.done && (bad.load || bad.amount)) return Alert.alert("Revisa la serie", `${bad.load ? "El peso" : timed ? "El tiempo" : "El número de repeticiones"} no es válido.`);
    props.onToggle();
  };
  const bg = set.done ? c.progress + "24" : props.now ? c.accentSoft : c.panel;
  return (
    <View style={[styles.row, { backgroundColor: bg }]}>
      <T style={{ width: 44, textAlign: "center", fontWeight: "800", color: props.label === "C" ? c.warn : set.done || props.now ? c.text : c.muted }}>{props.label}</T>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 8 }}>
        <T small muted numberOfLines={1}>{shortSet(props.prev)}</T>
        {props.pr && <PrBadge />}
      </View>
      <Cell value={set.loadKg} placeholder={fb.loadKg} decimal onInvalid={(load) => setBad((x) => ({ ...x, load }))} done={set.done} now={props.now} onChange={(v) => props.onPatch({ loadKg: v })} />
      {timed ? (
        <Cell value={set.durationS} placeholder={fb.durationS} onInvalid={(amount) => setBad((x) => ({ ...x, amount }))} done={set.done} now={props.now} onChange={(v) => props.onPatch({ durationS: v })} />
      ) : (
        <Cell value={set.reps} placeholder={fb.reps} onInvalid={(amount) => setBad((x) => ({ ...x, amount }))} done={set.done} now={props.now} onChange={(v) => props.onPatch({ reps: v == null ? null : Math.round(v) })} />
      )}
      <View style={{ width: 40, alignItems: "center" }}>
        <Pressable
          onPress={toggle}
          hitSlop={8}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: set.done }}
          style={({ pressed }) => [
            styles.check,
            set.done
              ? { backgroundColor: c.progress }
              : { backgroundColor: props.now ? c.panel : c.panel2, borderWidth: props.now ? 2 : 0, borderColor: c.accent },
            pressed && { opacity: 0.6 },
          ]}
        >
          <T style={{ fontWeight: "900", color: set.done ? "#0b1424" : props.now ? c.accent : c.faint }}>✓</T>
        </Pressable>
      </View>
    </View>
  );
}

const show = (v: number | null | undefined) => (v == null ? "" : String(Math.round(v * 100) / 100).replace(".", ","));

/** Campo numérico de la tabla: vacío enseña lo previsto o lo de la última vez en gris; lo no válido, en rojo. */
function Cell(props: {
  value: number | null;
  placeholder: number | null;
  decimal?: boolean;
  done: boolean;
  now: boolean;
  onChange: (v: number | null) => void;
  onInvalid: (invalid: boolean) => void;
}) {
  const c = useColors();
  const { input, invalid } = useNumText({ value: props.value, mode: props.decimal ? "decimal" : "int", show, onChange: props.onChange, resetKey: props.done, keepInvalid: true });
  useEffect(() => props.onInvalid(invalid), [invalid]);
  return (
    <View style={{ width: 62, alignItems: "center" }}>
      <TextInput
        {...input}
        selectTextOnFocus
        placeholder={show(props.placeholder) || "—"}
        placeholderTextColor={c.faint}
        keyboardType={props.decimal ? "decimal-pad" : "number-pad"}
        returnKeyType="done"
        inputAccessoryViewButtonLabel="Listo"
        style={[
          styles.input,
          { color: c.text },
          props.done
            ? { backgroundColor: "transparent", borderColor: "transparent" }
            : { backgroundColor: props.now ? c.panel : c.inputBg, borderColor: props.now ? c.accent : c.border },
          invalid && { color: c.danger, borderColor: c.danger },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 4 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 2 },
  headerRow: { flexDirection: "row", alignItems: "center", paddingTop: 6, paddingBottom: 2 },
  th: { fontSize: 12, fontWeight: "600", textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 5, borderRadius: 8 },
  input: { width: 54, height: 34, borderRadius: 8, borderWidth: 1, textAlign: "center", fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
  check: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
});
