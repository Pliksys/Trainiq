import { useQuery } from "@tanstack/react-query";
import { SceneScreen } from "../../components/home/Terrain";
import { router } from "expo-router";
import { FoodRow, Note } from "../../components/Nutrition";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, Screen } from "../../components/ui";
import { api } from "../../lib/api";

/** Los alimentos que ha creado o corregido. */
export default function Foods() {
  const q = useQuery({ queryKey: ["foods", "mine"], queryFn: api.foods.mine });
  if (q.isPending) return <Loading />;
  return (
    <SceneScreen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <ErrorText error={q.error} />
      {q.data?.length ? (
        <ListSection title="kcal por 100 g o ml">
          {q.data.map((f) => <FoodRow key={f.id} name={f.name} detail={[f.brand, f.barcode].filter(Boolean).join(" · ")} kcal={f.per100.kcal} onOpen={() => router.push({ pathname: "/nutrition/food", params: { id: f.id } })} />)}
        </ListSection>
      ) : (
        <Note>Aquí salen los alimentos que crees o corrijas.</Note>
      )}
      <ListSection><ListRow label="Crear alimento" tone="accent" onPress={() => router.push("/nutrition/food-edit")} /></ListSection>
    </SceneScreen>
  );
}
