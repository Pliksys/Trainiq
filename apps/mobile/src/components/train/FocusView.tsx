import type { LiveExercise, LivePos, LiveSet } from "@trainiq/core";
import { carriedLoadKg } from "@trainiq/core";
import { Pressable, StyleSheet, View } from "react-native";
import { useColors } from "../../lib/theme";
import { ExerciseImages, ExerciseThumb } from "../ExerciseThumb";
import { ExerciseTags, describePlannedSet } from "../Strength";
import { Button, T } from "../ui";
import { fallbackOf, isTimed, setLabels, shortSet, timeLabel, type PrevInfo } from "./shared";

type Patch = Partial<Pick<LiveSet, "done" | "reps" | "loadKg" | "durationS">>;

/**
 * Vista «Tarjeta»: una serie cada vez, con la animación grande, lo de la última vez frente a
 * lo previsto, botones − / + (sin teclado) y lo que viene después.
 */
export function FocusView(props: {
  ex: LiveExercise;
  pos: LivePos;
  images?: string[];
  prev?: PrevInfo;
  next?: { ex: LiveExercise; s: number; images?: string[] };
  onSet: (patch: Patch) => void;
  onDone: () => void;
  onSkip: () => void;
  onOpen: () => void;
}) {
  const c = useColors();
  const { ex, pos } = props;
  const set = ex.sets[pos.s]!;
  const prev = props.prev?.sets[pos.s];
  const fb = fallbackOf(set, prev, carriedLoadKg(ex, pos.s));
  const timed = isTimed(ex);
  const labels = setLabels(ex);
  const kgStep = ex.perDumbbell ? 1 : 2.5;
  const step = (v: number | null, d: number, min = 0) => Math.max(min, Math.round(((v ?? 0) + d) * 100) / 100);
  return (
    <View style={{ gap: 12 }}>
      <Pressable onPress={props.onOpen} style={[styles.media, { backgroundColor: c.panel2 }]}>
        {props.images?.length ? (
          <ExerciseImages images={props.images} resizeMode="contain" style={StyleSheet.absoluteFill} />
        ) : (
          <ExerciseThumb name={ex.name} size={110} />
        )}
        <View style={{ position: "absolute", left: 8, bottom: 8, backgroundColor: c.panel, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}><T small muted>Toca para ver la ficha</T></View>
      </Pressable>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <T bold style={{ fontSize: 22, fontWeight: "800" }}>{ex.name}</T>
          <ExerciseTags ex={ex} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {ex.sets.map((s, i) => (
            <View key={s.key} style={{ width: 24, height: 6, borderRadius: 3, backgroundColor: s.done ? c.progress : i === pos.s ? c.accent : c.border }} />
          ))}
          <T small muted style={{ marginLeft: 4 }}>
            {labels[pos.s] === "C" ? "Calentamiento" : `Serie ${labels[pos.s]} de ${labels.filter((l) => l !== "C").length}`}
          </T>
        </View>
      </View>
      <View style={[styles.box, { backgroundColor: c.panel, borderColor: c.border }]}>
        <View style={{ flex: 1 }}>
          <T small muted>La última vez</T>
          <T bold>{shortSet(prev)}</T>
        </View>
        <View style={{ flex: 2 }}>
          <T small muted>Previsto</T>
          <T bold numberOfLines={2}>{describePlannedSet(set.set, ex)}</T>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Stepper
          label={ex.perDumbbell ? "KG POR MANCUERNA" : "KG"}
          value={fb.loadKg}
          hint={`de ${String(kgStep).replace(".", ",")} en ${String(kgStep).replace(".", ",")}`}
          onMinus={() => props.onSet({ loadKg: step(fb.loadKg, -kgStep) })}
          onPlus={() => props.onSet({ loadKg: step(fb.loadKg, kgStep) })}
        />
        {timed ? (
          <Stepper
            label={ex.perSide ? "TIEMPO/LADO" : "TIEMPO"}
            value={fb.durationS}
            format={(v) => timeLabel(v)}
            onMinus={() => props.onSet({ durationS: step(fb.durationS, -5) })}
            onPlus={() => props.onSet({ durationS: step(fb.durationS, 5) })}
          />
        ) : (
          <Stepper
            label={ex.perSide ? "REPS POR LADO" : "REPS"}
            value={fb.reps}
            onMinus={() => props.onSet({ reps: step(fb.reps, -1) })}
            onPlus={() => props.onSet({ reps: step(fb.reps, 1) })}
          />
        )}
      </View>
      <Button title="✓ Serie hecha" onPress={props.onDone} />
      <Pressable onPress={props.onSkip} hitSlop={8} style={{ alignItems: "center", paddingVertical: 4 }}>
        <T style={{ color: c.accent, fontWeight: "600" }}>Saltar serie</T>
      </Pressable>
      {props.next && (
        <View style={[styles.box, { backgroundColor: c.panel, borderColor: c.border, justifyContent: "flex-start", gap: 10, alignItems: "center" }]}>
          <ExerciseThumb name={props.next.ex.name} images={props.next.images} size={36} />
          <View style={{ flex: 1 }}>
            <T small muted style={{ fontSize: 11, fontWeight: "700" }}>DESPUÉS</T>
            <T small numberOfLines={1}>
              <T small bold>{props.next.ex.name}</T> · {describePlannedSet(props.next.ex.sets[props.next.s]!.set, props.next.ex)}
            </T>
          </View>
        </View>
      )}
    </View>
  );
}

function Stepper(props: { label: string; value: number | null; hint?: string; format?: (v: number) => string; onMinus: () => void; onPlus: () => void }) {
  const c = useColors();
  const btn = (t: string, on: () => void) => (
    <Pressable onPress={on} hitSlop={4} style={({ pressed }) => [styles.pm, { backgroundColor: c.panel2 }, pressed && { opacity: 0.6 }]}>
      <T style={{ color: c.accent, fontSize: 24, fontWeight: "700" }}>{t}</T>
    </Pressable>
  );
  return (
    <View style={[styles.stepper, { backgroundColor: c.panel, borderColor: c.border }]}>
      <T small muted style={{ fontSize: 11, fontWeight: "700" }}>{props.label}</T>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", alignSelf: "stretch" }}>
        {btn("−", props.onMinus)}
        <T style={{ fontSize: 30, fontWeight: "800", fontVariant: ["tabular-nums"] }}>
          {props.value == null ? "—" : props.format ? props.format(props.value) : String(props.value).replace(".", ",")}
        </T>
        {btn("+", props.onPlus)}
      </View>
      {props.hint ? <T small muted style={{ fontSize: 11 }}>{props.hint}</T> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  media: { height: 200, borderRadius: 16, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, flexDirection: "row", justifyContent: "space-between", gap: 8 },
  stepper: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 8, alignItems: "center", gap: 4 },
  pm: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
