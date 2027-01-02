import { addDays } from "@trainiq/core";
import { SceneScreen } from "../../../components/home/Terrain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Pressable } from "react-native";
import { AdjustDay } from "../../../components/HomeMenu";
import { Icon } from "../../../components/Icon";
import { BurnedCard, Credit, DaySummaryCard, MealCard } from "../../../components/Nutrition";
import { PlanWeek } from "../../../components/NutritionPlan";
import { ProfileButton } from "../../../components/ProfileButton";
import { Segmented } from "../../../components/Segmented";
import { pickFrom } from "../../../components/fields";
import { ErrorText, Loading, Row, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { runGarminAutoSync } from "../../../lib/autoSync";
import { capitalize, fmt } from "../../../lib/format";
import { useNutritionChanged, waitForDate } from "../../../lib/nutrition";
import { useColors } from "../../../lib/theme";

/** Nutrición: el diario de un día, con lo que queda del objetivo y lo quemado según Garmin. */
export default function Nutricion() {
  const c = useColors();
  const qc = useQueryClient();
  const changed = useNutritionChanged();
  // null: hoy, según el servidor (pasada la medianoche sigue siendo hoy).
  const [date, setDate] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["nutrition", "day", date ?? "hoy"], queryFn: () => api.nutrition.day(date ?? undefined), placeholderData: (p) => p });
  // Al entrar, las kcal de Garmin al día.
  useFocusEffect(useCallback(() => runGarminAutoSync(qc), [qc]));
  // El teclado de la hoja de apuntar también movería el diario, que queda debajo: solo el de aquí.
  const focused = useIsFocused();
  const [typing, setTyping] = useState(false);
  const copy = useMutation({
    mutationFn: (to: string) => api.nutrition.copy({ from: addDays(to, -1), to }),
    onSuccess: changed,
    onError: (e) => Alert.alert("Copiar el día anterior", e.message),
  });
  const d = q.data;
  // «Semana»: el plan de nutrición (también al tocar su aviso).
  const view = useLocalSearchParams<{ ver?: string }>().ver === "semana" ? "semana" : "dia";
  const tabs = <Segmented value={view} onChange={(v) => router.setParams({ ver: v })} options={[["dia", "Día"], ["semana", "Semana"]]} />;
  const menu = () =>
    pickFrom("Nutrición", [d?.plan ? "Mi objetivo" : "Objetivos", "Recetas", "Mis alimentos", "Copiar el día anterior"], (i) => {
      if (i === 0) router.push(d?.plan ? "/nutrition/goal" : "/nutrition/targets");
      if (i === 1) router.push("/nutrition/recipes");
      if (i === 2) router.push("/nutrition/foods");
      if (i === 3 && d) {
        if (d.meals.every((m) => !m.entries.length)) copy.mutate(d.date);
        else
          Alert.alert("Copiar el día anterior", "Este día ya tiene cosas apuntadas. ¿Añadir también las del día anterior?", [
            { text: "Cancelar", style: "cancel" },
            { text: "Añadir", onPress: () => copy.mutate(d.date) },
          ]);
      }
    });
  const go = (to: string) => setDate(to === d?.today ? null : to);
  const openCalendar = () => {
    if (!d) return;
    waitForDate(go);
    router.push({ pathname: "/nutrition/date", params: { date: d.date, today: d.today } });
  };
  const label = d && `${d.date === d.today ? "Hoy, " : d.date === addDays(d.today, -1) ? "Ayer, " : ""}${fmt.dayLong(d.date)}${d.date.slice(0, 4) === d.today.slice(0, 4) ? "" : ` de ${d.date.slice(0, 4)}`}`;
  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Row style={{ gap: 14 }}>
              <Pressable onPress={menu} hitSlop={8} accessibilityRole="button" accessibilityLabel="Objetivos, recetas y mis alimentos">
                <Icon name="ellipsis.circle" glyph="⋯" color={c.accent} size={24} />
              </Pressable>
              <ProfileButton />
            </Row>
          ),
        }}
      />
      {view === "semana" ? (
        <PlanWeek header={tabs} />
      ) : !d ? (
        q.error ? <SceneScreen onRefresh={q.refetch}><ErrorText error={q.error} /></SceneScreen> : <Loading />
      ) : (
        <SceneScreen onRefresh={() => { runGarminAutoSync(qc); void q.refetch(); }} refreshing={q.isRefetching && !q.isPlaceholderData} keyboardInsets={focused || typing}>
          {tabs}
          <Row style={{ justifyContent: "space-between" }}>
            <Pressable onPress={() => go(addDays(d.date, -1))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Día anterior"><Icon name="chevron.left" glyph="‹" color={c.accent} size={20} /></Pressable>
            <Row style={{ flexShrink: 1, gap: 14 }}>
              <Pressable onPress={openCalendar} hitSlop={8} accessibilityRole="button" accessibilityHint="Abre el calendario" style={{ flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 7 }}>
                <Icon name="calendar" glyph="▦" color={c.accent} size={17} />
                <T bold numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1 }}>{capitalize(label!)}</T>
              </Pressable>
              {d.date !== d.today && (
                <Pressable onPress={() => setDate(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Volver a hoy"><T bold style={{ color: c.accent }}>Hoy</T></Pressable>
              )}
            </Row>
            <Pressable onPress={() => go(addDays(d.date, 1))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Día siguiente"><Icon name="chevron.right" glyph="›" color={c.accent} size={20} /></Pressable>
          </Row>
          <DaySummaryCard d={d} />
          {d.meals.map((m) => <MealCard key={m.meal} m={m} date={d.date} />)}
          <AdjustDay key={d.date} d={d} onTyping={setTyping} />
          <BurnedCard d={d} />
          <Credit />
        </SceneScreen>
      )}
    </>
  );
}
