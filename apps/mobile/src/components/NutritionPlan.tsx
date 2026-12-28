import { addDays, goalLabel, reviewPoints, reviewTitle, startOfWeek, type NutritionPlanView } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { api } from "../lib/api";
import { fmt } from "../lib/format";
import { useNutritionChanged } from "../lib/nutrition";
import { useColors } from "../lib/theme";
import { MenuCard } from "./HomeMenu";
import { Icon } from "./Icon";
import { n0, n1 } from "./Nutrition";
import { WeightChart, WeightLegend } from "./Weight";
import { TextField } from "./fields";
import { Button, Card, ErrorText, Loading, Row, Screen, Stat, T } from "./ui";

const kg = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${n1(Math.abs(v))} kg`;

/** Plan de nutrición de una semana: lo propuesto o lo que está en marcha, y la revisión. */
export function PlanWeek({ header }: { header: ReactNode }) {
  const c = useColors();
  const qc = useQueryClient();
  const changed = useNutritionChanged();
  const [week, setWeek] = useState<string | undefined>();
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState("");
  const q = useQuery({
    queryKey: ["nutrition", "plan", week ?? "ahora"],
    queryFn: () => api.nutrition.plan(week),
    placeholderData: (p) => p,
    refetchInterval: (x) => (x.state.data?.status === "generating" ? 3000 : false),
  });
  const v = q.data;
  const show = (next: NutritionPlanView) => {
    qc.setQueryData(["nutrition", "plan", week ?? "ahora"], next);
    changed();
  };
  const prepare = useMutation({
    mutationFn: (msg?: string) => api.nutrition.preparePlan({ week: v!.weekStart, message: msg }),
    onSuccess: (next) => {
      setAsking(false);
      setMessage("");
      show(next);
    },
  });
  const accept = useMutation({ mutationFn: () => api.nutrition.acceptPlan(v!.weekStart), onSuccess: show });
  const discard = useMutation({ mutationFn: () => api.nutrition.discardPlan(v!.weekStart), onSuccess: show });
  if (!v) return q.error ? <Screen onRefresh={q.refetch}>{header}<ErrorText error={q.error} /></Screen> : <Loading />;
  const thisWeek = startOfWeek(v.today);
  const isThis = v.weekStart === thisWeek;
  const max = Math.max(1, ...v.days.map((d) => d.goal.kcal));
  const busy = v.status === "generating";
  const proposed = v.status === "proposed";
  return (
    <Screen onRefresh={() => void q.refetch()}>
      {header}
      <Row style={{ justifyContent: "space-between" }}>
        <Arrow name="chevron.left" glyph="‹" label="Esta semana" hidden={isThis} onPress={() => setWeek(thisWeek)} />
        <T bold>{fmt.short(v.weekStart)} – {fmt.short(addDays(v.weekStart, 6))}</T>
        <Arrow name="chevron.right" glyph="›" label="Semana siguiente" hidden={!isThis} onPress={() => setWeek(addDays(thisWeek, 7))} />
      </Row>
      {!v.goal ? (
        <Card style={{ gap: 12 }}>
          <T bold style={{ fontSize: 17 }}>Tus kcal y macros, cada semana</T>
          <T muted>Di si quieres bajar, mantener o subir. El plan reparte las kcal de cada día según tus entrenos y tus carreras, y los lunes se revisa con tu peso.</T>
          <Button kind="brand" title="Poner mi objetivo" onPress={() => router.push(`/nutrition/goal?week=${v.weekStart}`)} />
        </Card>
      ) : (
        <Card onPress={() => router.push(`/nutrition/goal?week=${v.weekStart}`)}>
          <Row>
            <View style={{ flex: 1 }}>
              <T muted small>Mi objetivo</T>
              <T bold>{goalLabel(v.goal)}</T>
            </View>
            <T style={{ color: c.faint, fontSize: 20 }}>›</T>
          </Row>
        </Card>
      )}
      {!!v.error && <ErrorText error={new Error(v.error)} />}
      <ErrorText error={prepare.error ?? accept.error ?? discard.error} />
      {busy && (
        <Card>
          <Row><ActivityIndicator color={c.ai} /><T style={{ flex: 1 }}>Preparando tu plan. Tarda en torno a un minuto; puedes salir de aquí.</T></Row>
        </Card>
      )}
      {v.goal && v.status === "none" && <Button kind="brand" title="Preparar mi plan" loading={prepare.isPending} onPress={() => prepare.mutate(undefined)} />}
      {v.plan?.review && !busy && <Review r={v.plan.review} proposed={proposed} />}
      {v.plan && !busy && (
        <View style={{ backgroundColor: c.aiSoft, borderColor: c.aiBorder, borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 }}>
          <Row>
            <Icon name="sparkles" glyph="+" color={c.ai} size={17} />
            <T bold style={{ flex: 1, color: c.ai }}>{proposed ? "Propuesta para la semana" : "Plan de la semana"}</T>
          </Row>
          {!!v.plan.reply && <T style={{ color: c.aiInk }}>{v.plan.reply}</T>}
          <T style={{ color: c.aiInk }}>{v.plan.summary}</T>
        </View>
      )}
      {v.days.length > 0 && !busy && (
        <Card style={{ gap: 0 }}>
          <Row style={{ alignItems: "flex-start", paddingBottom: 12 }}>
            <Stat label="kcal de media" value={n0(v.avg!.kcal)} />
            <Stat label="Proteína al día" value={`${n0(v.avg!.protein)} g`} />
            <Stat label="Peso previsto" value={kg(v.expectedKg)} />
          </Row>
          {v.days.map((d) => (
            <View key={d.date} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingVertical: 10, gap: 5 }}>
              <Row style={{ alignItems: "flex-start" }}>
                <T bold style={{ width: 62, textTransform: "capitalize" }}>{d.date === v.today ? "Hoy" : fmt.weekdayShort(d.date)}</T>
                <T style={{ flex: 1 }} numberOfLines={2}>{d.titles.join(" · ") || "Descanso"}</T>
                <View style={{ alignItems: "flex-end" }}>
                  <T bold style={{ fontVariant: ["tabular-nums"] }}>{n0(d.goal.kcal)}</T>
                  {d.before && <T muted small>antes {n0(d.before.kcal)}</T>}
                </View>
              </Row>
              <View style={{ marginLeft: 72, gap: 4 }}>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: c.accent, width: `${(d.goal.kcal / max) * 100}%` }} />
                </View>
                <T muted small>{[`Hidratos ${n0(d.goal.carbs)} g`, d.note].filter(Boolean).join(" · ")}</T>
              </View>
            </View>
          ))}
        </Card>
      )}
      {proposed && !busy && <Button kind="brand" title="Usar este plan" loading={accept.isPending} onPress={() => accept.mutate()} />}
      {v.plan && v.ai && !busy && !asking && <Button kind="plain" title="Pedir un cambio" onPress={() => setAsking(true)} />}
      {asking && !busy && (
        <Card style={{ gap: 10 }}>
          <TextField multiline label="Qué quieres cambiar" placeholder="El jueves como fuera, el sábado prefiero no recortar…" value={message} onChange={setMessage} />
          <Button title="Pedir el cambio" disabled={!message.trim()} loading={prepare.isPending} onPress={() => prepare.mutate(message.trim())} />
          <Button kind="plain" title="Cancelar" onPress={() => setAsking(false)} />
        </Card>
      )}
      {proposed && !busy && <Button kind="plain" title="Descartar la propuesta" loading={discard.isPending} onPress={() => discard.mutate()} />}
      {v.goal && v.status === "active" && <Button kind="plain" title="Preparar otra propuesta" loading={prepare.isPending} onPress={() => prepare.mutate(undefined)} />}
      <MenuCard week={v.weekStart} />
      {v.days.length > 0 && <T muted small style={{ paddingHorizontal: 16 }}>Si cambia un entreno, cambia el objetivo de ese día. Es una ayuda, no sustituye a un dietista.</T>}
    </Screen>
  );
}

function Arrow({ name, glyph, label, hidden, onPress }: { name: "chevron.left" | "chevron.right"; glyph: string; label: string; hidden: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={hidden} hitSlop={12} accessibilityRole="button" accessibilityLabel={label} style={{ opacity: hidden ? 0 : 1 }}>
      <Icon name={name} glyph={glyph} color={c.accent} size={20} />
    </Pressable>
  );
}

/** Revisión de lo anterior: qué ha hecho el peso, qué se esperaba y qué se ajusta. */
function Review({ r, proposed }: { r: NonNullable<NonNullable<NutritionPlanView["plan"]>["review"]>; proposed: boolean }) {
  const points = reviewPoints(r);
  return (
    <Card style={{ gap: 10 }}>
      <T muted small>Revisión</T>
      <T bold style={{ fontSize: 17 }}>{reviewTitle(r)}</T>
      {points.length > 1 && <><WeightChart points={points} height={120} /><WeightLegend /></>}
      <Row style={{ alignItems: "flex-start" }}>
        {r.realKg != null && <Stat label="Tu peso" value={kg(r.realKg)} />}
        {r.plannedKg != null && <Stat label="Previsto" value={kg(r.plannedKg)} />}
        <Stat label="Días apuntados" value={`${r.loggedDays} de ${r.days}`} />
      </Row>
      <T>{r.text}</T>
      {r.changeKcal !== 0 && <T bold>{r.changeKcal > 0 ? "+" : "−"}{n0(Math.abs(r.changeKcal))} kcal al día en {proposed ? "la propuesta" : "el plan"}</T>}
    </Card>
  );
}
