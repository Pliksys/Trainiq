import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { COACH_TASKS, coachInstruction, startOfWeek } from "@trainiq/core";
import * as Clipboard from "expo-clipboard";
import { ActivityIndicator, Alert, Pressable, View, useWindowDimensions } from "react-native";
import { CoachPhrase } from "../../../components/AiCard";
import { SceneScreen } from "../../../components/home/Terrain";
import { LoadRidge } from "../../../components/Week";
import { ListRow, ListSection } from "../../../components/list";
import { Markdown } from "../../../components/Markdown";
import { ClaudeProjectCard, openClaude, useClaudeProject } from "../../../components/ClaudeProject";
import { PlanTab } from "../../../components/PlanTab";
import { Segmented } from "../../../components/Segmented";
import { Button, Card, ErrorText, Loading, Row, T } from "../../../components/ui";
import { API_URL, api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";
import { Icon } from "../../../components/Icon";

/** Coach: Seguimiento (el cerebro del atleta) y tareas para Claude con el conector de Trainiq. */
export default function Coach() {
  // `?t=planificar` (p. ej. desde el aviso de que la propuesta está lista) abre Planificar.
  const { t } = useLocalSearchParams<{ t?: string }>();
  const [tab, setTab] = useState<"seguimiento" | "planificar" | "claude">(t === "planificar" ? "planificar" : "seguimiento");
  useEffect(() => {
    if (t === "planificar") setTab("planificar");
  }, [t]);
  const cerebro = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const overview = useQuery({
    queryKey: ["cerebro-overview"],
    queryFn: api.cerebro.overview,
    enabled: !!cerebro.data?.connection,
    staleTime: 60_000,
  });
  const refresh = () => void Promise.all([cerebro.refetch(), overview.refetch()]);
  return (
    <SceneScreen onRefresh={refresh} refreshing={overview.isRefetching}>
      <Segmented value={tab} onChange={setTab} options={[["seguimiento", "Seguimiento"], ["planificar", "Planificar"], ["claude", "Con Claude"]]} />
      {tab === "seguimiento" && <CoachToday onTab={setTab} />}
      {tab === "seguimiento" ? (
        <Tracking
          connected={!!cerebro.data?.connection}
          local={cerebro.data?.connection?.kind === "trainiq"}
          creating={cerebro.data?.creating ?? null}
          refresh={() => void cerebro.refetch()}
          available={!!cerebro.data?.available}
          loading={cerebro.isPending || overview.isLoading}
          overview={overview}
        />
      ) : tab === "planificar" ? (
        <PlanTab />
      ) : (
        <WithClaude />
      )}
    </SceneScreen>
  );
}


/** Lo de hoy: la frase de Coach IA, qué se puede hacer y la carga de las últimas semanas. */
function CoachToday({ onTab }: { onTab: (tab: "planificar" | "claude") => void }) {
  const { width } = useWindowDimensions();
  const season = useQuery({ queryKey: ["calendar", "season"], queryFn: () => api.season() });
  const at = season.data ? season.data.weeks.findIndex((w) => w.week === startOfWeek(season.data.today)) : -1;
  const weeks = season.data?.weeks.slice(Math.max(0, at - 3), at + 1) ?? [];
  const doors: [string, string, () => void][] = [
    ["Planificar la semana", "Atleta IA te la propone y tú eliges qué se aplica.", () => onTab("planificar")],
    ["Revisar la semana", "Lo hecho frente a lo previsto, día a día.", () => router.push("/semana")],
    ["Preguntar a Claude", "Con tus datos de Trainiq ya conectados.", () => onTab("claude")],
  ];
  return (
    <>
      <CoachPhrase big />
      <View style={{ gap: 8 }}>
        {doors.map(([title, text, go]) => <Card key={title} onPress={go} style={{ gap: 2 }}><T bold>{title}</T><T muted small>{text}</T></Card>)}
      </View>
      {weeks.some((w) => w.completedTss + w.pendingTss > 0) && (
        <View style={{ marginHorizontal: -16 }}>
          <T bold style={{ marginHorizontal: 16 }}>Últimas {weeks.length} semanas</T>
          <LoadRidge weeks={weeks} width={width} onWeek={(week) => router.push({ pathname: "/semana", params: { d: week } })} />
        </View>
      )}
    </>
  );
}

function Tracking(props: {
  connected: boolean;
  local: boolean;
  creating: { running: boolean; error: string | null } | null;
  refresh: () => void;
  available: boolean;
  loading: boolean;
  overview: ReturnType<typeof useQuery<Awaited<ReturnType<typeof api.cerebro.overview>>>>;
}) {
  const c = useColors();
  const [open, setOpen] = useState<string | null>("block");
  const running = !!props.creating?.running;
  const { refresh } = props;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [running, refresh]);
  if (props.loading) return <Loading />;
  if (!props.available) return <T muted>El servidor no tiene configurada la conexión con el cerebro.</T>;
  if (running)
    return (
      <Card style={{ backgroundColor: c.aiSoft, alignItems: "center" }}>
        <ActivityIndicator color={c.ai} />
        <T style={{ color: c.aiText, textAlign: "center" }}>Atleta IA está escribiendo tu cerebro con tus respuestas y tus datos de Trainiq… (~1 min)</T>
      </Card>
    );
  if (!props.connected) {
    return (
      <>
        {props.creating?.error && <T small style={{ color: c.danger }}>No se pudo crear el cerebro: {props.creating.error}</T>}
        <Card>
          <T bold>Tu cerebro</T>
          <T small>
            Tu conocimiento de entrenamiento en unos pocos archivos: objetivos, perfil, salud, reglas de planificación, decisiones y el bloque actual. Atleta IA y
            Claude lo leen antes de analizar y planificar, y el planificador guarda en él cada semana.
          </T>
          <Button title="Crear mi cerebro" onPress={() => router.push("/coach/crear")} />
          <T muted small>Se guarda en Trainiq, sin GitHub. Si prefieres un repositorio de GitHub, conéctalo desde la web (Configuración › Conexiones) o créalo con Claude Code («Con Claude»).</T>
        </Card>
      </>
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
              <Icon name={open === s.key ? "chevron.down" : "chevron.right"} color={c.faint} size={14} glyph={open === s.key ? "▾" : "▸"} />
            </Row>
          </Pressable>
          {open === s.key && <Markdown text={s.content} path={s.path} onOpen={openFile} />}
        </Card>
      ))}
      {props.local && (
        <Row>
          <T muted small style={{ flex: 1 }}>Guardado en Trainiq</T>
          <Pressable onPress={() => router.push("/coach/editar")} hitSlop={8}><T style={{ color: c.accent }}>+ Nuevo archivo</T></Pressable>
        </Row>
      )}
      <ListSection title={props.local ? "Archivos" : `Archivos · ${o.repo}`}>
        {o.files.filter((f) => !f.path.includes("/")).map((f) => <ListRow key={f.path} label={f.path.replace(/\.md$/, "")} onPress={() => openFile(f.path)} />)}
        {["wiki", "operaciones/bloques", "operaciones/semanas", "operaciones/decisiones", "operaciones/sesiones_clave", "operaciones/competiciones"].map((folder) => {
          const n = o.files.filter((f) => f.path.startsWith(`${folder}/`) && !f.path.slice(folder.length + 1).includes("/")).length;
          return n ? <ListRow key={folder} label={folder.replace("operaciones/", "")} value={String(n)} onPress={() => router.push({ pathname: "/coach/archivo", params: { folder } })} /> : null;
        })}
      </ListSection>
      {!props.local && <ImportFromGithub repo={o.repo} />}
    </>
  );
}

/** Copia el cerebro de GitHub a Trainiq (el repo no se toca) y deja de usar GitHub. */
function ImportFromGithub({ repo }: { repo: string }) {
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: api.cerebro.importFromGithub,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["cerebro"] });
      void qc.invalidateQueries({ queryKey: ["cerebro-overview"] });
      Alert.alert(
        "Cerebro importado",
        `${r.imported} archivos copiados a Trainiq.` + (r.skipped.length ? `\n\nSin copiar: ${r.skipped.map((s) => `${s.path} (${s.reason})`).join(", ")}` : ""),
      );
    },
  });
  return (
    <Card>
      <T bold>Pasar el cerebro a Trainiq</T>
      <T muted small>
        Copia los archivos Markdown de {repo} (salvo raw/) a Trainiq y deja de usar GitHub: así lo editas aquí, lo actualiza el planificador y Claude lo cambia con el conector. El repositorio no se toca.
      </T>
      <Button
        title={run.isPending ? "Importando…" : "Importar a Trainiq"}
        disabled={run.isPending}
        onPress={() =>
          Alert.alert("¿Importar a Trainiq?", "Se copian los .md del repo y se desconecta GitHub. El repositorio queda intacto.", [
            { text: "Cancelar", style: "cancel" },
            { text: "Importar", onPress: () => run.mutate() },
          ])
        }
      />
      <ErrorText error={run.error} />
    </Card>
  );
}

/** El coach es Claude con la suscripción del atleta y el conector MCP de Trainiq. */
function WithClaude() {
  const c = useColors();
  const project = useClaudeProject();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (name: string, text: string) =>
    void Clipboard.setStringAsync(text).then(() => {
      setCopied(name);
      setTimeout(() => setCopied((x) => (x === name ? null : x)), 2000);
    });
  return (
    <>
      <T muted small>
        Aquí el coach es Claude con tu propia suscripción y el conector de Trainiq (no gasta de tu clave de API). En Claude Code (en el repo de tu cerebro, para que
        guarde la revisión o las decisiones), «Copiar instrucción» y pégala en la sesión. En el chat de Claude (consultas rápidas; no
        escribe en el cerebro), «Abrir en Claude».
      </T>
      <ClaudeProjectCard />
      {COACH_TASKS.map((t) => {
        const text = coachInstruction(t);
        return (
          <Card key={t.name}>
            <T bold>{t.title}</T>
            <T muted small>{t.description}</T>
            <Row>
              <Pressable onPress={() => copy(t.name, text)} hitSlop={6} style={{ flex: 1 }}>
                <T style={{ color: c.accent, fontWeight: "600" }}>{copied === t.name ? "Copiada" : "Copiar instrucción"}</T>
              </Pressable>
              <Pressable
                onPress={() =>
                  void openClaude(text, project).then(() => {
                    if (project) setCopied(t.name);
                  })
                }
                hitSlop={6}
              >
                <T style={{ color: c.accent }}>Abrir en Claude</T>
              </Pressable>
            </Row>
          </Card>
        );
      })}
      <T muted small>Si Claude no tiene el conector de Trainiq, añádelo con la URL {API_URL}/mcp.</T>
    </>
  );
}
