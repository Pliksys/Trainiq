import type { AiKind } from "@trainiq/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { api } from "../lib/api";
import { Markdown } from "./Markdown";
import { T } from "./ui";

const VIOLET = "#6d28d9";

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
    <View style={{ backgroundColor: "#f3f0ff", borderRadius: 14, padding: 14, gap: 8, borderWidth: 1, borderColor: "#e0e7ff" }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <T style={{ fontSize: 13, fontWeight: "700", color: VIOLET, textTransform: "uppercase", flex: 1 }}>✦ {title}</T>
        {busy ? (
          <ActivityIndicator size="small" color={VIOLET} />
        ) : a ? (
          <Pressable onPress={() => gen.mutate(true)} hitSlop={10}>
            <T style={{ color: VIOLET, fontSize: 17 }}>↻</T>
          </Pressable>
        ) : null}
      </View>
      {busy && !a && <T style={{ color: "#7c3aed" }}>Atleta IA está analizando tus datos…</T>}
      {a && (
        <View style={{ opacity: busy ? 0.5 : 1 }}>
          <Markdown text={a.body} color="#1e1b4b" />
        </View>
      )}
      {!!a?.coachNote && (
        <T small style={{ color: "#4c1d95" }}>
          <T small bold style={{ color: "#4c1d95" }}>Para la entrenadora: </T>
          {a.coachNote}
        </T>
      )}
      {gen.error && <T small style={{ color: "#dc2626" }}>{gen.error instanceof Error ? gen.error.message : String(gen.error)}</T>}
      {a && <T style={{ fontSize: 11, color: "#8b5cf6" }}>{busy ? "Actualizando…" : `${ago(a.createdAt)}${q.data?.stale ? " · los datos han cambiado" : ""}`}</T>}
    </View>
  );
}
