import { useQuery } from "@tanstack/react-query";
import { SceneScreen } from "../../../components/home/Terrain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { ListRow, ListSection } from "../../../components/list";
import { Markdown } from "../../../components/Markdown";
import { Pressable } from "react-native";
import { Card, ErrorText, Loading, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

/** Un archivo del cerebro (`path`) o los de una carpeta (`folder`). */
export default function Archivo() {
  const c = useColors();
  const { path, folder } = useLocalSearchParams<{ path?: string; folder?: string }>();
  const file = useQuery({ queryKey: ["cerebro-file", path], queryFn: () => api.cerebro.file(path!), enabled: !!path, staleTime: 60_000 });
  const overview = useQuery({ queryKey: ["cerebro-overview"], queryFn: api.cerebro.overview, enabled: !!folder, staleTime: 60_000 });
  const open = (p: string) => router.push({ pathname: "/coach/archivo", params: { path: p } });
  const status = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const local = status.data?.connection?.kind === "trainiq";

  if (folder) {
    const files = (overview.data?.files ?? [])
      .filter((f) => f.path.startsWith(`${folder}/`) && !f.path.slice(folder.length + 1).includes("/"))
      .reverse();
    return (
      <SceneScreen>
        <Stack.Screen options={{ title: folder.replace("operaciones/", "") }} />
        {overview.isLoading ? (
          <Loading />
        ) : (
          <ListSection>
            {files.map((f) => (
              <ListRow key={f.path} label={f.path.slice(folder.length + 1).replace(/\.md$/, "").replace(/_/g, " ")} onPress={() => open(f.path)} />
            ))}
          </ListSection>
        )}
        <ErrorText error={overview.error} />
      </SceneScreen>
    );
  }
  return (
    <SceneScreen onRefresh={() => void file.refetch()} refreshing={file.isRefetching}>
      <Stack.Screen
        options={{
          title: (path ?? "").split("/").pop()?.replace(/\.md$/, "") ?? "Cerebro",
          headerRight: local ? () => <Pressable onPress={() => router.push({ pathname: "/coach/editar", params: { path } })} hitSlop={8}><T style={{ color: c.accent, fontSize: 17 }}>Editar</T></Pressable> : undefined,
        }}
      />
      {file.isLoading ? <Loading /> : file.data ? <Card><Markdown text={file.data.content} path={path} onOpen={open} /></Card> : <ErrorText error={file.error} />}
    </SceneScreen>
  );
}
