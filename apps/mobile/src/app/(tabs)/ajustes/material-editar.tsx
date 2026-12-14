import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GEAR_BRANDS, GEAR_DEFAULT_MAX_KM, GEAR_SPORTS, SPORT_LABELS, type GearInput, type GearKind } from "@trainiq/core";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Switch, View } from "react-native";
import { NumField, TextField, pickFrom } from "../../../components/fields";
import { ListRow, ListSection } from "../../../components/list";
import { Button, ErrorText, Loading, Row, Screen, T } from "../../../components/ui";
import { api } from "../../../lib/api";

/** Alta o edición de unas zapatillas o un neumático; retirar o eliminar. */
export default function MaterialEditar() {
  const params = useLocalSearchParams<{ id?: string; kind?: GearKind }>();
  const list = useQuery({ queryKey: ["gear"], queryFn: api.gear.list });
  const gear = params.id ? list.data?.find((g) => g.id === params.id) : undefined;
  if (params.id && list.isPending) return <Loading />;
  if (params.id && !gear) return <Screen><ErrorText error={list.error ?? new Error("No encontrado")} /></Screen>;
  return <Form key={gear?.id ?? "nuevo"} gear={gear} kind={gear?.kind ?? (params.kind === "tyres" ? "tyres" : "shoes")} />;
}

function Form({ gear, kind }: { gear?: import("@trainiq/client").Gear; kind: GearKind }) {
  const qc = useQueryClient();
  const nav = useNavigation();
  useEffect(() => nav.setOptions({ title: gear ? gear.label : kind === "shoes" ? "Nuevas zapatillas" : "Nuevo neumático" }), [nav, gear, kind]);
  const [f, setF] = useState<Omit<GearInput, "kind">>({
    defaultSport: gear?.defaultSport ?? null,
    brand: gear?.brand ?? "",
    model: gear?.model ?? "",
    name: gear?.name ?? "",
    purchasedOn: gear?.purchasedOn ?? null,
    startKm: gear?.startKm ?? 0,
    maxKm: gear ? gear.maxKm : GEAR_DEFAULT_MAX_KM[kind],
    notifyKm: gear?.notifyKm ?? null,
  });
  const [notify, setNotify] = useState(gear ? gear.notifyKm != null : false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["gear"] });
    void qc.invalidateQueries({ queryKey: ["activity-gear"] });
    router.back();
  };
  const fail = (e: unknown) => Alert.alert("Material", e instanceof Error ? e.message : String(e));
  const body = { ...f, purchasedOn: f.purchasedOn || null, notifyKm: notify ? (f.notifyKm ?? f.maxKm ?? null) : null };
  const save = useMutation({ mutationFn: () => (gear ? api.gear.update(gear.id, body) : api.gear.create({ kind, ...body })), onSuccess: done, onError: fail });
  const retire = useMutation({ mutationFn: (retired: boolean) => api.gear.update(gear!.id, { retired }), onSuccess: done, onError: fail });
  const remove = useMutation({ mutationFn: () => api.gear.remove(gear!.id), onSuccess: done, onError: fail });
  const sports = GEAR_SPORTS[kind];
  const brands = GEAR_BRANDS[kind];
  return (
    <Screen>
      <ListSection>
        <ListRow
          label="Deporte predeterminado"
          value={f.defaultSport ? SPORT_LABELS[f.defaultSport] : "Ninguno"}
          onPress={gear?.retiredAt ? undefined : () => pickFrom("Deporte predeterminado", ["Ninguno", ...sports.map((s) => SPORT_LABELS[s])], (i) => set("defaultSport", i === 0 ? null : (sports[i - 1] as GearInput["defaultSport"])))}
        />
        <ListRow label="Marca" value={f.brand || "—"} onPress={() => pickFrom("Marca", [...brands], (i) => set("brand", brands[i]!))} />
      </ListSection>
      <View style={{ gap: 10 }}>
        <TextField label="Modelo" value={f.model ?? ""} onChange={(v) => set("model", v)} placeholder={kind === "shoes" ? "Pegasus 41" : "GP5000 28 mm"} />
        <TextField label="Nombre" value={f.name ?? ""} onChange={(v) => set("name", v)} placeholder={kind === "shoes" ? "P. ej. las de competir" : "P. ej. Delantero"} />
        <TextField label="Fecha de compra (AAAA-MM-DD)" value={f.purchasedOn ?? ""} onChange={(v) => set("purchasedOn", v.trim() || null)} placeholder="2026-12-14" />
        <Row style={{ gap: 10 }}>
          <NumField label="Distancia de inicio" value={f.startKm} onChange={(v) => set("startKm", v ?? 0)} mode="decimal" suffix="km" />
          <NumField label="Distancia máxima" value={f.maxKm} onChange={(v) => set("maxKm", v)} mode="decimal" suffix="km" placeholder="Sin máximo" />
        </Row>
        <Row>
          <T style={{ flex: 1 }}>Recibir notificación cuando llegue a:</T>
          <Switch value={notify} onValueChange={setNotify} />
        </Row>
        {notify && <NumField value={f.notifyKm ?? f.maxKm} onChange={(v) => set("notifyKm", v)} mode="decimal" suffix="km" />}
        <Button title={gear ? "Guardar" : "Añadir"} onPress={() => save.mutate()} loading={save.isPending} />
        {gear && <Button title={gear.retiredAt ? "Volver a usar" : "Retirar"} kind="plain" onPress={() => retire.mutate(!gear.retiredAt)} />}
        {gear && (
          <Button
            title="Eliminar"
            kind="danger"
            onPress={() =>
              Alert.alert("¿Eliminar?", `Se quita de sus ${gear.activityCount} actividades. Para conservarlo, mejor retíralo.`, [
                { text: "Cancelar", style: "cancel" },
                { text: "Eliminar", style: "destructive", onPress: () => remove.mutate() },
              ])
            }
          />
        )}
      </View>
    </Screen>
  );
}
