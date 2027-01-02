import { useQuery } from "@tanstack/react-query";
import { SceneScreen } from "../../components/home/Terrain";
import type { Gear } from "@trainiq/client";
import { GEAR_KIND_LABELS, SPORT_LABELS } from "@trainiq/core";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { GearBar } from "../../components/Gear";
import { ListSection } from "../../components/list";
import { Button, ErrorText, Loading, Row, T } from "../../components/ui";
import { api } from "../../lib/api";
import { fmt } from "../../lib/format";
import { useColors } from "../../lib/theme";

/** Material: zapatillas y neumáticos con sus km; lo retirado, aparte. */
export default function Material() {
  const list = useQuery({ queryKey: ["gear"], queryFn: api.gear.list });
  if (list.isPending) return <Loading />;
  if (!list.data) return <SceneScreen><ErrorText error={list.error} /></SceneScreen>;
  const active = list.data.filter((g) => !g.retiredAt);
  const retired = list.data.filter((g) => g.retiredAt);
  return (
    <SceneScreen onRefresh={() => void list.refetch()} refreshing={list.isRefetching}>
      {(["shoes", "tyres"] as const).map((kind) => (
        <ListSection key={kind} title={GEAR_KIND_LABELS[kind]}>
          {active.filter((g) => g.kind === kind).map((g) => <Item key={g.id} g={g} />)}
          <View style={{ padding: 10 }}>
            <Button title={kind === "shoes" ? "+ Añadir zapatillas" : "+ Añadir neumático"} kind="plain" onPress={() => router.push({ pathname: "/ajustes/material-editar", params: { kind } })} />
          </View>
        </ListSection>
      ))}
      {retired.length > 0 && <ListSection title="Retirado">{retired.map((g) => <Item key={g.id} g={g} />)}</ListSection>}
      <T muted small>
        Las actividades nuevas de carrera, caminar y senderismo llevan las zapatillas de su deporte predeterminado, y las de bici y BTT, sus neumáticos; en cada
        actividad se puede cambiar. Los km suman las actividades más la distancia de inicio.
      </T>
    </SceneScreen>
  );
}

function Item({ g }: { g: Gear }) {
  const c = useColors();
  return (
    <Pressable onPress={() => router.push({ pathname: "/ajustes/material-editar", params: { id: g.id } })} style={({ pressed }) => pressed && { backgroundColor: c.border }}>
      <View style={{ paddingHorizontal: 16, paddingVertical: 10, gap: 4, borderBottomWidth: 0.5, borderColor: c.border, opacity: g.retiredAt ? 0.7 : 1 }}>
        <Row>
          <T bold style={{ flex: 1 }} numberOfLines={1}>{g.label}</T>
          {g.defaultSport && <T muted small>Por defecto · {SPORT_LABELS[g.defaultSport]}</T>}
        </Row>
        <GearBar g={g} />
        <T muted small>
          {g.activityCount} actividad{g.activityCount === 1 ? "" : "es"}
          {g.lastUsed ? ` · última el ${fmt.short(g.lastUsed)}` : ""}
          {g.retiredAt ? ` · retirado` : ""}
        </T>
      </View>
    </Pressable>
  );
}
