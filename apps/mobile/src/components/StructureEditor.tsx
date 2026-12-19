import {
  BUILDER_PRESETS,
  STEP_KIND_LABELS,
  TARGET_UNIT_INFO,
  newStep,
  targetFromOption,
  targetOptionLabel,
  targetOptionOf,
  targetOptionsFor,
  thresholdFamily,
  type Sport,
  type Step,
  type StepKind,
  type StepTarget,
  type StructureItem,
  type WorkoutStructure,
} from "@trainiq/core";
import { type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { NumField, TextField, pickFrom } from "./fields";
import { Row, T } from "./ui";
import { useColors } from "../lib/theme";

export function Stepper({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={10} style={{ paddingHorizontal: 10 }}>
      <T style={{ fontSize: 24, color: c.accent }}>{children}</T>
    </Pressable>
  );
}

// ── Constructor de pasos ───────────────────────────────────────────────────────────

const KINDS = Object.keys(STEP_KIND_LABELS) as StepKind[];

export function StructureEditor({ sport, value, onChange }: { sport: Sport; value: WorkoutStructure; onChange: (s: WorkoutStructure) => void }) {
  const c = useColors();
  const items = value.items;
  const setItems = (next: StructureItem[]) => onChange({ ...value, items: next });
  const update = (i: number, item: StructureItem) => setItems(items.map((it, j) => (j === i ? item : it)));
  const remove = (i: number) => setItems(items.filter((_, j) => j !== i));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setItems(next);
  };
  const tools = (i: number) => (
    <Row style={{ gap: 14 }}>
      <Pressable onPress={() => move(i, -1)} hitSlop={8}><T style={{ color: c.accent }}>↑</T></Pressable>
      <Pressable onPress={() => move(i, 1)} hitSlop={8}><T style={{ color: c.accent }}>↓</T></Pressable>
    </Row>
  );

  return (
    <View style={{ gap: 10 }}>
      {items.map((item, i) =>
        item.type === "step" ? (
          <StepEditor key={i} step={item} sport={sport} onChange={(s) => update(i, s)} onRemove={() => remove(i)} tools={tools(i)} />
        ) : (
          <View key={i} style={[styles.block, { borderColor: c.accent }]}>
            <Row style={{ justifyContent: "space-between" }}>
              <Row style={{ gap: 10 }}>
                <T bold>Repetir</T>
                <Stepper onPress={() => update(i, { ...item, count: Math.max(1, item.count - 1) })}>−</Stepper>
                <T bold style={{ fontSize: 18 }}>{item.count}</T>
                <Stepper onPress={() => update(i, { ...item, count: Math.min(100, item.count + 1) })}>+</Stepper>
                <T muted>veces</T>
              </Row>
              {tools(i)}
            </Row>
            {item.steps.map((s, k) => (
              <StepEditor
                key={k}
                step={s}
                sport={sport}
                onChange={(ns) => update(i, { ...item, steps: item.steps.map((x, m) => (m === k ? ns : x)) })}
                onRemove={() => {
                  const rest = item.steps.filter((_, m) => m !== k);
                  if (rest.length) update(i, { ...item, steps: rest });
                  else remove(i);
                }}
              />
            ))}
            <Row style={{ justifyContent: "space-between" }}>
              <Pressable onPress={() => update(i, { ...item, steps: [...item.steps, newStep(sport, "active", 60, 0.7, 0.75)] })} hitSlop={6}>
                <T style={{ color: c.accent, fontWeight: "600" }}>+ Paso en el bloque</T>
              </Pressable>
              <Pressable onPress={() => remove(i)} hitSlop={6}>
                <T style={{ color: c.danger }}>Quitar bloque</T>
              </Pressable>
            </Row>
          </View>
        ),
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {BUILDER_PRESETS.map((p) => (
          <Pressable key={p.label} onPress={() => setItems([...items, p.make(sport)])} style={[styles.chip, { borderColor: c.border }]}>
            <T small style={{ color: c.accent, fontWeight: "600" }}>+ {p.label}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function StepEditor({ step, sport, onChange, onRemove, tools }: { step: Step; sport: Sport; onChange: (s: Step) => void; onRemove: () => void; tools?: ReactNode }) {
  const c = useColors();
  const d = step.duration;
  const options = targetOptionsFor(sport);
  const t = step.target;
  const info = t ? TARGET_UNIT_INFO[t.unit] : undefined;
  const setT = (patch: Partial<StepTarget>) => t && onChange({ ...step, target: { ...t, ...patch } });
  const swim = thresholdFamily(sport) === "swim";

  return (
    <View style={[styles.step, { borderColor: c.border, backgroundColor: c.bg }]}>
      <Row style={{ justifyContent: "space-between" }}>
        <Pressable onPress={() => pickFrom("Tipo de paso", KINDS.map((k) => STEP_KIND_LABELS[k]), (i) => onChange({ ...step, kind: KINDS[i]! }))} hitSlop={6}>
          <T bold>{STEP_KIND_LABELS[step.kind]} <T small style={{ color: c.accent }}>▾</T></T>
        </Pressable>
        <Row style={{ gap: 14 }}>
          {tools}
          <Pressable onPress={onRemove} hitSlop={8}><T style={{ color: c.danger }}>✕</T></Pressable>
        </Row>
      </Row>

      <Row style={{ gap: 8, alignItems: "flex-end" }}>
        <Pressable
          onPress={() =>
            pickFrom("Duración", ["Tiempo", "Distancia", "Libre (hasta pulsar vuelta)"], (i) =>
              onChange({ ...step, duration: i === 0 ? { type: "time", seconds: 300 } : i === 1 ? { type: "distance", meters: swim ? 100 : 1000 } : { type: "open" } }),
            )
          }
          style={[styles.select, { borderColor: c.border }]}
        >
          <T small>{d.type === "time" ? "Tiempo" : d.type === "distance" ? "Distancia" : "Libre"} ▾</T>
        </Pressable>
        {d.type === "time" && <NumField mode="duration" value={d.seconds} onChange={(v) => v && onChange({ ...step, duration: { type: "time", seconds: v } })} />}
        {d.type === "distance" && <NumField value={d.meters} suffix="m" onChange={(v) => v && onChange({ ...step, duration: { type: "distance", meters: v } })} />}
        {d.type === "open" && <View style={{ flex: 1 }} />}
      </Row>

      <Row style={{ gap: 8, alignItems: "flex-end" }}>
        <Pressable
          onPress={() =>
            pickFrom("Objetivo", ["Sin objetivo", ...options.map(targetOptionLabel)], (i) => onChange({ ...step, target: i === 0 ? undefined : targetFromOption(options[i - 1]!) }))
          }
          style={[styles.select, { borderColor: c.border }]}
        >
          <T small>{t ? targetOptionLabel(targetOptionOf(t) || "rpe") : "Sin objetivo"} ▾</T>
        </Pressable>
        {t && info?.pct && (
          <>
            <NumField value={t.low * 100} onChange={(v) => setT({ low: (v ?? 0) / 100 })} />
            <T muted>–</T>
            <NumField value={t.high * 100} suffix="%" onChange={(v) => setT({ high: (v ?? 0) / 100 })} />
          </>
        )}
        {t && info?.pace && (
          <>
            <NumField mode="pace" value={t.low} onChange={(v) => setT({ low: v ?? 0 })} />
            <T muted>–</T>
            <NumField mode="pace" value={t.high} suffix={swim ? "/100m" : "/km"} onChange={(v) => setT({ high: v ?? 0 })} />
          </>
        )}
        {t && !info?.pct && !info?.pace && (
          <>
            <NumField value={t.low} onChange={(v) => setT({ low: v ?? 0 })} placeholder={t.unit === "zone" ? "Z" : undefined} />
            <T muted>–</T>
            <NumField value={t.high} onChange={(v) => setT({ high: v ?? 0 })} />
          </>
        )}
        {!t && <View style={{ flex: 1 }} />}
      </Row>
      <TextField value={step.notes ?? ""} onChange={(v) => onChange({ ...step, notes: v || undefined })} placeholder="Nota del paso (opcional)" />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  block: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 10 },
  step: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10, gap: 8 },
  select: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 12, minWidth: 96 },
});
