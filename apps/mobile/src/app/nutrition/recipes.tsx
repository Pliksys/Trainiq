import { amountLabel } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { FoodRow, Note } from "../../components/Nutrition";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, Screen } from "../../components/ui";
import { api } from "../../lib/api";

/** Recetario: kcal por ración de cada receta. */
export default function Recipes() {
  const q = useQuery({ queryKey: ["recipes"], queryFn: api.recipes.list });
  if (q.isPending) return <Loading />;
  return (
    <SceneScreen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <ErrorText error={q.error} />
      {q.data?.length ? (
        <ListSection title="kcal por ración">
          {q.data.map((r) => <FoodRow key={r.id} name={r.name} detail={amountLabel(r.servings, "serving")} kcal={r.perServing.kcal} onOpen={() => router.push({ pathname: "/nutrition/recipe", params: { id: r.id } })} />)}
        </ListSection>
      ) : (
        <Note>Guarda tus platos con sus ingredientes: calcula las kcal y los macros por ración y los apuntas de un toque.</Note>
      )}
      <ListSection><ListRow label="Nueva receta" tone="accent" onPress={() => router.push("/nutrition/recipe-edit")} /></ListSection>
    </SceneScreen>
  );
}
