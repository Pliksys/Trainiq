import type { AiKind } from "@trainiq/client";
import { discussAnalysisInstruction } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { api } from "../lib/api";
import { openClaude, useClaudeProject } from "./ClaudeProject";
import { Markdown } from "./Markdown";
import { useColors } from "../lib/theme";
import { Card, T } from "./ui";
import { Icon } from "./Icon";

export function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "ahora";
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

/** El análisis guardado; si no hay (o, con `fresh`, si los datos han cambiado), lo pide una vez. */
function useAnalysis(kind: AiKind, refId: string | undefined, fresh: boolean) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status, staleTime: 60_000 });
  const ready = !!status.data?.available && !!status.data.enabled;
  const key = ["ai", kind, refId ?? null];
  const q = useQuery({ queryKey: key, queryFn: () => api.ai.get(kind, refId), enabled: ready });
  const gen = useMutation({
    mutationFn: (force: boolean) => api.ai.generate(kind, refId, force),
    onSuccess: (analysis) => {
      qc.setQueryData(key, { analysis, stale: false });
      void qc.invalidateQueries({ queryKey: ["ai-status"] });
    },
  });
  const asked = useRef(false);
  useEffect(() => {
    if (!q.data || asked.current || gen.isPending) return;
    if (!q.data.analysis || (fresh && q.data.stale)) {
      asked.current = true;
      gen.mutate(false);
    }
  }, [q.data, gen, fresh]);
  return { status: status.data, a: q.data?.analysis, stale: !!q.data?.stale, busy: ready && (gen.isPending || q.isLoading), error: gen.error, redo: () => gen.mutate(true) };
}

const Spark = ({ size = 16 }: { size?: number }) => <Icon name="sparkle" glyph="✦" size={size} color={useColors().ai} />;

/**
 * Lo que dice hoy Coach IA, en una frase (Inicio y Coach): el resumen del análisis de Forma. Se pide una vez
 * al día; si los datos cambian, se rehace al abrir Forma, no aquí.
 */
export function CoachPhrase({ big }: { big?: boolean }) {
  const { a, busy, error } = useAnalysis("form", undefined, false);
  const c = useColors();
  if (!a && (!busy || error)) return null;
  const body = (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <View style={{ paddingTop: big ? 5 : 3 }}><Spark size={big ? 20 : 16} /></View>
      <View style={{ flex: 1, gap: 4 }}>
        {a ? <T style={big ? { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 } : { fontSize: 16, lineHeight: 22, fontWeight: "600" }}>{a.summary}</T> : <T muted>Coach IA está mirando cómo estás…</T>}
        {a && <T small>Coach IA · {ago(a.createdAt)} · <T small style={{ color: c.accent }}>Ver el análisis</T></T>}
      </View>
    </View>
  );
  const props = { accessibilityRole: "link", accessibilityHint: "Abre el análisis en Forma", onPress: () => router.push("/forma") } as const;
  return big ? <Pressable {...props}>{body}</Pressable> : <Card onPress={props.onPress}>{body}</Card>;
}

/**
 * Análisis de Atleta IA (forma, semana o actividad): el guardado y, si no hay o los datos
 * han cambiado, lo pide una vez; «Actualizar» lo rehace.
 */
export function AiCard({ kind, refId, title }: { kind: AiKind; refId?: string; title: string }) {
  const c = useColors();
  const project = useClaudeProject();
  const { status, a, stale, busy, error, redo } = useAnalysis(kind, refId, true);
  if (!status?.available) return null;
  if (!status.enabled)
    return (
      <Pressable onPress={() => router.push("/ajustes/ia")}>
        <T small>Atleta IA está desactivado. Actívalo en Configuración › IA.</T>
      </Pressable>
    );
  const comment = () =>
    void openClaude(discussAnalysisInstruction(a!), project).then(() => {
      if (project) Alert.alert("Claude", "Análisis copiado: pégalo en un chat nuevo de tu proyecto y escribe al final lo que quieras comentar.");
    });
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Spark />
        <T bold style={{ flex: 1 }}>{title}</T>
        {busy && <ActivityIndicator size="small" color={c.ai} />}
      </View>
      {busy && !a && <T muted>Atleta IA está analizando tus datos…</T>}
      {a && (
        <View style={{ opacity: busy ? 0.5 : 1, gap: 8 }}>
          <T style={{ fontSize: 17, lineHeight: 23, fontWeight: "600" }}>{a.summary}</T>
          <Markdown text={a.body} />
        </View>
      )}
      {!!a?.coachNote && <T small><T small bold>Para la entrenadora: </T>{a.coachNote}</T>}
      {error && <T small style={{ color: c.danger }}>{error instanceof Error ? error.message : String(error)}</T>}
      {a && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16, rowGap: 6 }}>
          <T muted small style={{ flexGrow: 1 }}>{busy ? "Actualizando…" : `${ago(a.createdAt)}${stale ? " · los datos han cambiado" : ""}`}</T>
          {!busy && <Pressable accessibilityRole="button" hitSlop={12} onPress={redo}><T small style={{ color: c.accent, fontWeight: "600" }}>Actualizar</T></Pressable>}
          {!busy && <Pressable accessibilityRole="button" hitSlop={12} onPress={comment}><T small style={{ color: c.accent, fontWeight: "600" }}>Comentar con Claude</T></Pressable>}
        </View>
      )}
    </Card>
  );
}
