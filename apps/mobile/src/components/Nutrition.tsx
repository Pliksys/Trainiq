import type { Dashboard } from "@trainiq/client";
import {
  MEALS,
  MEAL_LABELS,
  MEAL_OF,
  amountChoices,
  amountLabel,
  entryDetail,
  goalReason,
  mealAt,
  mealTotal,
  plannedDetail,
  type EntryUnit,
  type Food,
  type Macros,
  type Meal,
  type Nutrients,
  type NutritionDay,
} from "@trainiq/core";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Alert, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { api } from "../lib/api";
import { useNutritionChanged } from "../lib/nutrition";
import { sportColor, useColors } from "../lib/theme";
import { Icon } from "./Icon";
import { NumField, pickFrom } from "./fields";
import { BrandGradient, Card, Row, Stat, T } from "./ui";

export const n0 = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const n1 = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
const signed = (v: number) => (v < 0 ? `−${n0(-v)}` : v > 0 ? `+${n0(v)}` : "0");
const pct = (v: number, of: number) => `${of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)) : 0}%` as const;

export const MACROS = [
  { key: "protein", label: "Proteínas", short: "Prot." },
  { key: "carbs", label: "Hidratos", short: "Hidr." },
  { key: "fat", label: "Grasas", short: "Grasas" },
] as const;

function ProgressBar({ value, max, height = 10 }: { value: number; max: number; height?: number }) {
  const c = useColors();
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: c.border, overflow: "hidden" }}>
      <View style={{ height, borderRadius: height / 2, overflow: "hidden", width: pct(value, max) }}><BrandGradient /></View>
    </View>
  );
}

export function MacroBars({ eaten, goal }: { eaten: Macros; goal: Macros }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 14 }}>
      {MACROS.map((m) => (
        <View key={m.key} style={{ flex: 1, gap: 4 }}>
          <T muted small numberOfLines={1}>{m.label}</T>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c[m.key], width: pct(eaten[m.key], goal[m.key]) }} />
          </View>
          <T bold numberOfLines={1} adjustsFontSizeToFit>{n0(eaten[m.key])}<T muted small style={{ fontWeight: "400" }}> / {n0(goal[m.key])} g</T></T>
        </View>
      ))}
    </View>
  );
}

/** kcal y macros en cuatro columnas. */
export function FourMacros({ n, title }: { n: Nutrients; title?: string }) {
  const c = useColors();
  return (
    <Card title={title}>
      <View style={{ flexDirection: "row" }}>
        <View style={styles.col}><T style={styles.big}>{n0(n.kcal)}</T><T muted small>kcal</T></View>
        {MACROS.map((m) => (
          <View key={m.key} style={styles.col}>
            <T style={styles.big} numberOfLines={1} adjustsFontSizeToFit>{n1(n[m.key])} g</T>
            <Row style={{ gap: 5 }}><View style={[styles.dot, { backgroundColor: c[m.key] }]} /><T muted small>{m.short}</T></Row>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Resumen del día: lo que queda, los macros y de dónde sale el objetivo. */
export function DaySummaryCard({ d }: { d: NutritionDay }) {
  const c = useColors();
  return (
    <Card style={{ gap: 12 }}>
      <Row style={{ alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <T style={{ fontSize: 42, fontWeight: "800", lineHeight: 46, fontVariant: ["tabular-nums"] }}>{n0(Math.abs(d.left.kcal))}</T>
          <T muted>{d.left.kcal >= 0 ? "kcal te quedan" : "kcal por encima"}</T>
        </View>
        <View style={{ alignItems: "flex-end" }}><T bold>{n0(d.goal.kcal)}</T><T muted small>objetivo</T></View>
        <View style={{ alignItems: "flex-end", marginLeft: 10 }}><T bold>{n0(d.eaten.kcal)}</T><T muted small>comido</T></View>
      </Row>
      <ProgressBar value={d.eaten.kcal} max={d.goal.kcal} />
      <MacroBars eaten={d.eaten} goal={d.goal} />
      <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 10, gap: 6 }}>
        <T muted small>
          {goalReason(d)}
        </T>
        {d.targets.suggested && !d.plan && (
          <Pressable onPress={() => router.push("/nutrition/targets")} hitSlop={8}>
            <T muted small>Es una propuesta a partir de tu peso. <T small bold style={{ color: c.accent }}>Pon tus objetivos</T></T>
          </Pressable>
        )}
      </View>
    </Card>
  );
}

/** Quemadas según Garmin y el balance con lo comido (hoy, con lo previsto al acabar el día). */
export function BurnedCard({ d }: { d: NutritionDay }) {
  const c = useColors();
  const b = d.burned;
  if (!b) return null;
  const today = b.forecast != null;
  const parts = [
    { label: "Reposo", value: b.resting, color: sportColor("other") },
    { label: "Activas", value: b.active, color: sportColor("run") },
  ];
  return (
    <Card>
      <Row>
        <Icon name="flame" glyph="△" color={sportColor("run")} size={18} />
        <T bold style={{ flex: 1 }}>Quemadas</T>
        <T muted small>Garmin{b.dataUntil ? ` · ${b.dataUntil}` : ""}</T>
      </Row>
      <Row style={{ alignItems: "flex-start" }}>
        <Stat label={today ? "Ahora" : "kcal"} value={n0(b.total)} />
        {b.forecast != null && <Stat label="Previstas" value={n0(b.forecast)} />}
        {(b.forecast != null || d.eaten.kcal > 0) && (
          <Stat label={today ? "Balance previsto" : "Balance"} value={signed(b.forecast != null ? Math.max(d.goal.kcal, d.eaten.kcal) - b.forecast : d.eaten.kcal - b.total)} />
        )}
      </Row>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: c.border, overflow: "hidden", flexDirection: "row" }}>
        {parts.map((p) => <View key={p.label} style={{ width: pct(p.value, Math.max(1, b.forecast ?? b.total)), backgroundColor: p.color }} />)}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 3 }}>
        {parts.map((p) => <Row key={p.label} style={{ gap: 5 }}><View style={[styles.dot, { backgroundColor: p.color }]} /><T muted small>{p.label} {n0(p.value)}</T></Row>)}
        {today && <T muted small>Balance si comes tu objetivo</T>}
      </View>
    </Card>
  );
}

/** Una comida del diario con lo apuntado y su «+». */
export function MealCard({ m, date }: { m: NutritionDay["meals"][number]; date: string }) {
  const c = useColors();
  const changed = useNutritionChanged();
  const add = () => router.push({ pathname: "/nutrition/add", params: { date, meal: m.meal } });
  const total = mealTotal(m);
  const log = useMutation({
    mutationFn: (id: string | undefined) => api.nutrition.logMenu({ date, meal: m.meal, id }),
    onSuccess: changed,
    onError: (e) => Alert.alert("Apuntar lo previsto", e.message),
  });
  return (
    <View style={{ backgroundColor: c.panel, borderRadius: 14, overflow: "hidden" }}>
      <Pressable onPress={add} style={({ pressed }) => [styles.mealHead, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={`Añadir a ${MEAL_LABELS[m.meal].toLowerCase()}`}>
        <T bold style={{ flex: 1, fontSize: 17 }}>{MEAL_LABELS[m.meal]}</T>
        {m.entries.length || m.planned.length ? (
          <View style={{ alignItems: "flex-end" }}>
            <T small style={{ fontVariant: ["tabular-nums"] }}>{n0(total.kcal)} kcal</T>
            {m.planned.length > 0 && <T muted small>{m.entries.length ? `${n0(total.pending)} por apuntar` : "Previsto"}</T>}
          </View>
        ) : <T muted small>Sin apuntar</T>}
        <Plus />
      </Pressable>
      {m.entries.map((e) => (
        <Pressable
          key={e.id}
          onPress={() => router.push({ pathname: "/nutrition/entry", params: { id: e.id, date } })}
          style={({ pressed }) => [styles.entry, { borderTopColor: c.border }, pressed && { backgroundColor: c.border }]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <T numberOfLines={1}>{e.name}</T>
            {!!entryDetail(e) && <T muted small numberOfLines={1}>{entryDetail(e)}</T>}
          </View>
          <T muted style={{ fontVariant: ["tabular-nums"] }}>{n0(e.nutrients.kcal)}</T>
        </Pressable>
      ))}
      {m.planned.map((p) => (
        <View key={p.id} style={{ flexDirection: "row", alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
          <Pressable onPress={() => router.push({ pathname: "/nutrition/planned", params: { id: p.id, date } })} style={({ pressed }) => [styles.food, { paddingLeft: 14 }, pressed && { backgroundColor: c.border }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T muted numberOfLines={1}>{p.name}</T>
              <T muted small numberOfLines={1}>{[p.home && "De casa", plannedDetail(p)].filter(Boolean).join(" · ")}</T>
            </View>
            <T muted style={{ fontVariant: ["tabular-nums"] }}>{n0(p.nutrients.kcal)}</T>
          </Pressable>
          <Pressable onPress={() => log.mutate(p.id)} disabled={log.isPending} style={{ paddingHorizontal: 10, paddingVertical: 8, opacity: log.isPending ? 0.4 : 1 }} accessibilityRole="button" accessibilityLabel={`Apuntar ${p.name}`}>
            <Plus check />
          </Pressable>
        </View>
      ))}
      {m.planned.length > 1 && (
        <Pressable onPress={() => log.mutate(undefined)} disabled={log.isPending} accessibilityRole="button" style={({ pressed }) => [styles.entry, { borderTopColor: c.border, justifyContent: "center", minHeight: 44 }, pressed && { opacity: 0.6 }]}>
          <T bold style={{ color: c.accent }}>Apuntar {MEAL_OF[m.meal]}</T>
        </Pressable>
      )}
    </View>
  );
}

function Plus({ done, check }: { done?: boolean; check?: boolean }) {
  const c = useColors();
  return (
    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center" }}>
      <Icon name={done || check ? "checkmark" : "plus"} glyph={done || check ? "✓" : "+"} color={done ? c.ok : c.accent} size={16} />
    </View>
  );
}

/** Fila de un alimento o receta: el nombre abre el detalle y el «+» lo añade tal cual. */
export function FoodRow({ name, detail, kcal, onOpen, onAdd }: { name: string; detail: string; kcal: number; onOpen: () => void; onAdd?: () => Promise<unknown> }) {
  const c = useColors();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const add = async () => {
    setState("busy");
    try {
      await onAdd!();
      setState("done");
      timer.current = setTimeout(() => setState("idle"), 1500);
    } catch {
      setState("idle");
    }
  };
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Pressable onPress={onOpen} style={({ pressed }) => [styles.food, pressed && { backgroundColor: c.border }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T numberOfLines={1}>{name}</T>
          {!!detail && <T muted small numberOfLines={1}>{detail}</T>}
        </View>
        <T muted style={{ fontVariant: ["tabular-nums"] }}>{n0(kcal)}</T>
      </Pressable>
      {onAdd && (
        <Pressable onPress={() => void add()} disabled={state !== "idle"} style={{ paddingHorizontal: 12, paddingVertical: 8, opacity: state === "busy" ? 0.4 : 1 }} accessibilityRole="button" accessibilityLabel={state === "done" ? `${name}: añadido` : `Añadir ${name}`}>
          <Plus done={state === "done"} />
        </Pressable>
      )}
    </View>
  );
}

/** Cantidad: porciones habituales de un toque y el campo para otra. */
export function AmountPicker({ food, unit, amount, onChange }: { food?: Pick<Food, "lastAmount" | "portions" | "unit">; unit: EntryUnit; amount: number | null; onChange: (v: number | null) => void }) {
  const c = useColors();
  return (
    <Card style={{ gap: 12 }}>
      {food && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {amountChoices(food).map((x) => {
            const plain = amountLabel(x.amount, food.unit);
            const on = amount === x.amount;
            return (
              <Pressable
                key={x.amount}
                onPress={() => onChange(x.amount)}
                accessibilityState={{ selected: on }}
                style={{ borderRadius: 999, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 8, borderColor: on ? c.accent : c.border, backgroundColor: on ? c.accentSoft : "transparent" }}
              >
                <T small bold={on} style={on ? { color: c.accent } : undefined}>{x.label === plain ? plain : `${x.label} · ${plain}`}</T>
              </Pressable>
            );
          })}
        </View>
      )}
      <Row><NumField label={unit === "serving" ? "Raciones" : "Cantidad"} mode="decimal" suffix={unit === "serving" ? undefined : unit} value={amount} onChange={onChange} /></Row>
    </Card>
  );
}

export function HeaderButton({ title, onPress, disabled, bold }: { title: string; onPress: () => void; disabled?: boolean; bold?: boolean }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} accessibilityRole="button">
      <T style={{ color: c.accent, fontWeight: bold ? "700" : "400", opacity: disabled ? 0.4 : 1 }}>{title}</T>
    </Pressable>
  );
}

export const pickMeal = (onPick: (m: Meal) => void) => {
  pickFrom("¿En qué comida?", MEALS.map((m) => MEAL_LABELS[m]), (i) => onPick(MEALS[i]!));
};

export const Note = ({ children }: { children: ReactNode }) => <T muted style={{ paddingHorizontal: 16 }}>{children}</T>;

export const Credit = () => <T muted small style={{ paddingHorizontal: 16 }}>Datos de Ciqual 2020 (ANSES) y Open Food Facts (ODbL).</T>;

/** Botón de fondo suave con icono, para acciones secundarias. */
export function SoftButton({ icon, glyph, title, onPress }: { icon: ComponentProps<typeof Icon>["name"]; glyph: string; title: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [{ flex: 1, backgroundColor: c.accentSoft, borderRadius: 10, paddingVertical: 11, flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center" }, pressed && { opacity: 0.6 }]}
    >
      <Icon name={icon} glyph={glyph} color={c.accent} size={17} />
      <T bold style={{ color: c.accent }}>{title}</T>
    </Pressable>
  );
}

/** Tarjeta de Inicio: lo que queda por comer. */
export function NutritionCard({ n, date, style }: { n: Dashboard["nutrition"]; date: string; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const meal = mealAt(new Date().getHours());
  return (
    <Card onPress={() => router.push("/nutricion")} style={[{ gap: 10 }, style]}>
      <Row>
        <Icon name="fork.knife" glyph="Ψ" color={c.accent} size={17} />
        <T style={{ fontSize: 17, fontWeight: "700", flex: 1 }}>Nutrición</T>
        <T style={{ color: c.faint, fontSize: 20 }}>›</T>
      </Row>
      <Row style={{ alignItems: "baseline", gap: 6 }}>
        <T style={{ fontSize: 28, fontWeight: "800" }}>{n0(Math.abs(n.left.kcal))}</T>
        <T muted>{n.left.kcal >= 0 ? "kcal te quedan" : "kcal por encima"}</T>
      </Row>
      <ProgressBar value={n.eaten.kcal} max={n.goal.kcal} />
      <MacroBars eaten={n.eaten} goal={n.goal} />
      <Row style={{ marginTop: 2 }}>
        <SoftButton icon="plus" glyph="+" title={MEAL_LABELS[meal]} onPress={() => router.push({ pathname: "/nutrition/add", params: { date, meal } })} />
        <SoftButton icon="barcode.viewfinder" glyph="▥" title="Escanear" onPress={() => router.push({ pathname: "/nutrition/scan", params: { date, meal } })} />
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  col: { flex: 1, alignItems: "center", gap: 2, minWidth: 0 },
  big: { fontSize: 19, fontWeight: "700", fontVariant: ["tabular-nums"] },
  dot: { width: 9, height: 9, borderRadius: 3 },
  mealHead: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 14, paddingRight: 10, minHeight: 50 },
  entry: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth },
  food: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16, paddingRight: 12, paddingVertical: 9, minHeight: 52 },
});
