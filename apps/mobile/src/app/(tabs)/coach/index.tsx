import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { COACH_PROMPTS, claudeUrl } from "@trainiq/client";
import { Linking, Pressable, View } from "react-native";
import { ListRow, ListSection } from "../../../components/list";
import { Markdown } from "../../../components/Markdown";
import { Card, ErrorText, Loading, Row, Screen, T } from "../../../components/ui";
import { API_URL, api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

/** Coach: Seguimiento (el cerebro del atleta) y tareas para Claude con el conector de Trainiq. */
export default function Coach() {
  const [tab, setTab] = useState<"seguimiento" | "claude">("seguimiento");
  const cerebro = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const overview = useQuery({
    queryKey: ["cerebro-overview"],
    queryFn: api.cerebro.overview,
    enabled: !!cerebro.data?.connection,
    staleTime: 60_000,
  });
  const refresh = () => void Promise.all([cerebro.refetch(), overview.refetch()]);
  return (
    <Screen onRefresh={refresh} refreshing={overview.isRefetching}>
      <Segmented value={tab} onChange={setTab} options={[["seguimiento", "Seguimiento"], ["claude", "Con Claude"]]} />
      {tab === "seguimiento" ? <Tracking connected={!!cerebro.data?.connection} available={!!cerebro.data?.available} loading={cerebro.isPending || overview.isLoading} overview={overview} /> : <WithClaude />}
    </Screen>
  );
}

function Segmented<K extends string>({ value, onChange, options }: { value: K; onChange: (v: K) => void; options: [K, string][] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", backgroundColor: "#e4e4e9", borderRadius: 9, padding: 2 }}>
      {options.map(([k, label]) => (
        <Pressable
          key={k}
          onPress={() => onChange(k)}
          style={{ flex: 1, paddingVertical: 6, borderRadius: 7, alignItems: "center", backgroundColor: value === k ? c.panel : "transparent" }}
        >
          <T small bold={value === k}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}

function Tracking(props: {
  connected: boolean;
  available: boolean;
  loading: boolean;
  overview: ReturnType<typeof useQuery<Awaited<ReturnType<typeof api.cerebro.overview>>>>;
}) {
  const [open, setOpen] = useState<string | null>("block");
  if (props.loading) return <Loading />;
  if (!props.available) return <T muted>El servidor no tiene configurada la conexión con el cerebro.</T>;
  if (!props.connected) {
    return (
      <Card>
        <T>Conecta tu «cerebro» (un repositorio de GitHub con tu wiki y tus operaciones en Markdown) desde la web: Ajustes → Conexiones → Cerebro.</T>
        <T muted small>Aquí verás tu bloque actual, las decisiones vigentes y la última revisión semanal, y Claude lo tendrá en cuenta con el conector de Trainiq.</T>
      </Card>
    );
  }
  const o = props.overview.data;
  if (!o) return <ErrorText error={props.overview.error} />;
  const openFile = (path: string) => router.push({ pathname: "/coach/archivo", params: { path } });
  return (
    <>
      {o.sections.map((s) => (
        <Card key={s.key}>
          <Pressable onPress={() => setOpen(open === s.key ? null : s.key)}>
            <Row>
              <T bold style={{ flex: 1 }}>{s.title}</T>
              <T muted>{open === s.key ? "▾" : "▸"}</T>
            </Row>
          </Pressable>
          {open === s.key && <Markdown text={s.content} path={s.path} onOpen={openFile} />}
        </Card>
      ))}
      <ListSection title={`Archivos · ${o.repo}`}>
        {["wiki", "operaciones/bloques", "operaciones/semanas", "operaciones/decisiones", "operaciones/sesiones_clave", "operaciones/competiciones"].map((folder) => {
          const n = o.files.filter((f) => f.path.startsWith(`${folder}/`) && !f.path.slice(folder.length + 1).includes("/")).length;
          return n ? <ListRow key={folder} label={folder.replace("operaciones/", "")} value={String(n)} onPress={() => router.push({ pathname: "/coach/archivo", params: { folder } })} /> : null;
        })}
      </ListSection>
    </>
  );
}

/** El coach es Claude con la suscripción del atleta y el conector MCP de Trainiq. */
function WithClaude() {
  const c = useColors();
  return (
    <>
      <T muted small>
        El coach es Claude con tu propia suscripción: con el conector de Trainiq consulta tu calendario, carga, rendimiento,
        métricas de Garmin y tu cerebro. Cada tarea abre una conversación nueva con la pregunta escrita.
      </T>
      {COACH_PROMPTS.map((p) => (
        <Card key={p.title} onPress={() => void Linking.openURL(claudeUrl(p.text))}>
          <Row>
            <T bold style={{ flex: 1 }}>{p.title}</T>
            <T style={{ color: c.accent }}>Abrir ↗</T>
          </Row>
          <T muted small>{p.text}</T>
        </Card>
      ))}
      <T muted small>
        Si Claude no tiene el conector de Trainiq, añádelo desde la web de Claude: Ajustes → Conectores, con la URL {API_URL}/mcp.
      </T>
    </>
  );
}
