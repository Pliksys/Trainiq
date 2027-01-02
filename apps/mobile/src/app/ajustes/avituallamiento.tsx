import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SceneScreen } from "../../components/home/Terrain";
import type { FuelProduct, FuelProductKind } from "@trainiq/core";
import { useEffect, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { NumField, pickFrom, TextField } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { Button, Card, ErrorText, Loading, Row, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

const KINDS: [FuelProductKind, string][] = [["gel", "Gel"], ["drink", "Bebida"], ["bar", "Barrita"], ["chew", "Gominolas"], ["other", "Otro"]];
const newProduct = (): FuelProduct => ({ id: `p${Date.now().toString(36)}`, name: "", kind: "gel", carbsG: 25, sodiumMg: 0, fluidMl: 0, caffeineMg: 0 });

/** Mis productos para el plan de avituallamiento (geles, bebidas, barritas…). */
export default function Avituallamiento() {
  const c = useColors();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fuel-products"], queryFn: api.fuelProducts.get });
  const [list, setList] = useState<FuelProduct[] | null>(null);
  useEffect(() => {
    if (q.data) setList(q.data.products);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (p: FuelProduct[] | null) => api.fuelProducts.set(p),
    onSuccess: (r) => {
      qc.setQueryData(["fuel-products"], r);
      void qc.invalidateQueries({ queryKey: ["fueling"] });
    },
  });
  if (!list || !q.data) return q.error ? <SceneScreen><ErrorText error={q.error} /></SceneScreen> : <Loading />;
  const dirty = JSON.stringify(list) !== JSON.stringify(q.data.products);
  const upd = (i: number, p: Partial<FuelProduct>) => setList(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <SceneScreen>
      <T muted small>
        {q.data.custom ? "Los usa el plan de avituallamiento de tus carreras y entrenos largos." : "Son productos de ejemplo: pon los tuyos para que el plan diga cuántos llevar."}
      </T>
      {list.map((p, i) => (
        <Card key={p.id}>
          <TextField label="Nombre" value={p.name} onChange={(name) => upd(i, { name })} placeholder="p. ej. Maurten 100" />
          <ListSection>
            <ListRow label="Tipo" value={KINDS.find((k) => k[0] === p.kind)?.[1]} onPress={() => pickFrom("Tipo", KINDS.map((k) => k[1]), (k) => upd(i, { kind: KINDS[k]![0] }))} />
          </ListSection>
          <Row>
            <NumField label="Hidratos (g)" value={p.carbsG} onChange={(n) => upd(i, { carbsG: n ?? 0 })} />
            <NumField label="Sodio (mg)" value={p.sodiumMg} onChange={(n) => upd(i, { sodiumMg: n ?? 0 })} />
          </Row>
          <Row>
            <NumField label="Líquido (ml)" value={p.fluidMl} onChange={(n) => upd(i, { fluidMl: n ?? 0 })} />
            <NumField label="Cafeína (mg)" value={p.caffeineMg} onChange={(n) => upd(i, { caffeineMg: n ?? 0 })} />
          </Row>
          <Pressable onPress={() => setList(list.filter((_, j) => j !== i))} hitSlop={8} style={{ alignSelf: "flex-start" }}>
            <T style={{ color: c.danger }}>Quitar</T>
          </Pressable>
        </Card>
      ))}
      <ListSection>
        <ListRow label="Añadir producto" tone="accent" onPress={() => setList([...list, newProduct()])} />
      </ListSection>
      <ErrorText error={save.error} />
      <View style={{ gap: 10 }}>
        <Button title="Guardar" kind="brand" disabled={!dirty} loading={save.isPending} onPress={() => save.mutate(list.filter((p) => p.name.trim()))} />
        {q.data.custom && (
          <Button
            title="Volver a los de ejemplo"
            kind="plain"
            onPress={() =>
              Alert.alert("Productos", "¿Quitar tus productos y volver a los de ejemplo?", [
                { text: "Cancelar", style: "cancel" },
                { text: "Volver", style: "destructive", onPress: () => save.mutate(null) },
              ])
            }
          />
        )}
      </View>
    </SceneScreen>
  );
}
