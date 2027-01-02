import { MEAL_LABELS, plannedDetail } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { MenuCard, useMenu } from "../../components/HomeMenu";
import { HeaderButton, n0 } from "../../components/Nutrition";
import { Card, ErrorText, Loading, Row, T } from "../../components/ui";
import { capitalize, fmt } from "../../lib/format";
import { useColors } from "../../lib/theme";

/** `/nutrition/menu-week?week`: lo previsto cada día, con tu ración. */
export default function MenuWeek() {
  const c = useColors();
  const { week } = useLocalSearchParams<{ week: string }>();
  const q = useMenu(week);
  const v = q.data;
  if (!v) return q.error ? <SceneScreen onRefresh={q.refetch}><ErrorText error={q.error} /></SceneScreen> : <Loading />;
  return (
    <>
      <Stack.Screen options={{ headerRight: () => (v.ai ? <HeaderButton title="Cambiar" onPress={() => router.push(`/nutrition/menu?week=${v.weekStart}`)} /> : null) }} />
      <SceneScreen onRefresh={() => void q.refetch()}>
        {v.status !== "ready" && <MenuCard week={v.weekStart} />}
        {v.days.filter((d) => d.meals.length).map((d) => (
          <Card key={d.date} style={{ gap: 8 }}>
            <Row>
              <T bold style={{ flex: 1, fontSize: 17 }}>{d.date === v.today ? "Hoy" : capitalize(fmt.day(d.date))}</T>
              <T muted small>{n0(d.total.kcal)} de {n0(d.goal.kcal)} kcal</T>
            </Row>
            {d.meals.map((m) => (
              <View key={m.meal} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 8 }}>
                <T muted small>{MEAL_LABELS[m.meal]}</T>
                {m.items.map((i) => (
                  <Pressable key={i.id} disabled={i.logged} onPress={() => router.push({ pathname: "/nutrition/planned", params: { id: i.id, date: d.date } })} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }, pressed && { opacity: 0.6 }]}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T bold={i.home} muted={i.logged}>{i.name}</T>
                      <T muted small>{[i.home && "De casa", plannedDetail(i), i.logged ? "apuntado" : i.estimated && "estimado"].filter(Boolean).join(" · ")}</T>
                    </View>
                    <T muted style={{ fontVariant: ["tabular-nums"] }}>{n0(i.nutrients.kcal)}</T>
                  </Pressable>
                ))}
              </View>
            ))}
          </Card>
        ))}
        {v.status === "ready" && <T muted small style={{ paddingHorizontal: 16 }}>Tu ración se ajusta a lo que te queda cada día. Lo estimado mejora si lo corriges o le pones una receta.</T>}
      </SceneScreen>
    </>
  );
}
