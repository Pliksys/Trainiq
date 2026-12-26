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
import { T } from "./ui";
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

/**
 * Análisis de Atleta IA (forma, semana o actividad): el guardado y, si no hay o los datos
 * han cambiado, lo pide una vez. ↻ lo rehace.
 */
export function AiCard({ kind, refId, title }: { kind: AiKind; refId?: string; title: string }) {
  const c = useColors();
  const VIOLET = c.ai;
  const qc = useQueryClient();
  const project = useClaudeProject();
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
    if (!q.data.analysis || q.data.stale) {
      asked.current = true;
      gen.mutate(false);
    }
  }, [q.data, gen]);

  if (!status.data?.available) return null;
  if (!status.data.enabled)
    return (
      <Pressable onPress={() => router.push("/ajustes/ia")}>
        <T muted small>✦ Atleta IA está desactivado. Actívalo en Configuración › IA.</T>
      </Pressable>
    );
  const a = q.data?.analysis;
  const busy = gen.isPending || q.isLoading;
  return (
    <View style={{ backgroundColor: c.aiSoft, borderRadius: 14, padding: 14, gap: 8, borderWidth: 1, borderColor: c.aiBorder }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <T style={{ fontSize: 13, fontWeight: "700", color: VIOLET, textTransform: "uppercase", flex: 1 }}>✦ {title}</T>
        {busy ? (
          <ActivityIndicator size="small" color={VIOLET} />
        ) : a ? (
          <Pressable onPress={() => gen.mutate(true)} hitSlop={10}>
            <Icon name="arrow.clockwise" color={VIOLET} size={17} glyph="↻" />
          </Pressable>
        ) : null}
      </View>
      {busy && !a && <T style={{ color: c.aiText }}>Atleta IA está analizando tus datos…</T>}
      {a && (
        <View style={{ opacity: busy ? 0.5 : 1 }}>
          <Markdown text={a.body} color={c.aiInk} />
        </View>
      )}
      {!!a?.coachNote && (
        <T small style={{ color: c.aiInk }}>
          <T small bold style={{ color: c.aiInk }}>Para la entrenadora: </T>
          {a.coachNote}
        </T>
      )}
      {gen.error && <T small style={{ color: c.danger }}>{gen.error instanceof Error ? gen.error.message : String(gen.error)}</T>}
      {a && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <T style={{ fontSize: 11, color: c.aiText, flex: 1 }}>{busy ? "Actualizando…" : `${ago(a.createdAt)}${q.data?.stale ? " · los datos han cambiado" : ""}`}</T>
          {!busy && (
            <Pressable
              accessibilityRole="button"
              hitSlop={12}
              onPress={() =>
                void openClaude(discussAnalysisInstruction(a), project).then(() => {
                  if (project) Alert.alert("Claude", "Análisis copiado: pégalo en un chat nuevo de tu proyecto y escribe al final lo que quieras comentar.");
                })
              }
            >
              <T small style={{ color: VIOLET, fontWeight: "600" }}>Comentar con Claude ↗</T>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
