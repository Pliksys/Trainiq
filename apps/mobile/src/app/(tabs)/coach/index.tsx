import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { claudeUrl } from "@trainiq/client";
import { COACH_TASKS, coachInstruction } from "@trainiq/core";
import * as Clipboard from "expo-clipboard";
import { Linking, Pressable, View } from "react-native";
import { ListRow, ListSection } from "../../../components/list";
import { Markdown } from "../../../components/Markdown";
import { PlanTab } from "../../../components/PlanTab";
import { Segmented } from "../../../components/Segmented";
import { Card, ErrorText, Loading, Row, Screen, T } from "../../../components/ui";
import { API_URL, api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

/** Coach: Seguimiento (el cerebro del atleta) y tareas para Claude con el conector de Trainiq. */
export default function Coach() {
  const [tab, setTab] = useState<"seguimiento" | "planificar" | "claude">("seguimiento");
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
      <Segmented value={tab} onChange={setTab} options={[["seguimiento", "Seguimiento"], ["planificar", "Planificar"], ["claude", "Con Claude"]]} />
      {tab === "seguimiento" ? (
        <Tracking connected={!!cerebro.data?.connection} available={!!cerebro.data?.available} loading={cerebro.isPending || overview.isLoading} overview={overview} />
      ) : tab === "planificar" ? (
        <PlanTab />
      ) : (
        <WithClaude />
      )}
    </Screen>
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
        <T>Conecta tu «cerebro» (un repositorio de GitHub con tu wiki y tus operaciones en Markdown) desde la web: Configuración → Conexiones → Cerebro.</T>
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
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (name: string, text: string) =>
    void Clipboard.setStringAsync(text).then(() => {
      setCopied(name);
      setTimeout(() => setCopied((x) => (x === name ? null : x)), 2000);
    });
  return (
    <>
      <T muted small>
        El coach es Claude con tu propia suscripción y el conector de Trainiq. En Claude Code (en el repo de tu cerebro, para que
        guarde la revisión o las decisiones), «Copiar instrucción» y pégala en la sesión. En el chat de Claude (consultas rápidas; no
        escribe en el cerebro), «Abrir en Claude».
      </T>
      {COACH_TASKS.map((t) => {
        const text = coachInstruction(t);
        return (
          <Card key={t.name}>
            <T bold>{t.title}</T>
            <T muted small>{t.description}</T>
            <Row>
              <Pressable onPress={() => copy(t.name, text)} hitSlop={6} style={{ flex: 1 }}>
                <T style={{ color: c.accent, fontWeight: "600" }}>{copied === t.name ? "Copiada ✓" : "Copiar instrucción"}</T>
              </Pressable>
              <Pressable onPress={() => void Linking.openURL(claudeUrl(text))} hitSlop={6}>
                <T style={{ color: c.accent }}>Abrir en Claude ↗</T>
              </Pressable>
            </Row>
          </Card>
        );
      })}
      <T muted small>Si Claude no tiene el conector de Trainiq, añádelo con la URL {API_URL}/mcp.</T>
    </>
  );
}
