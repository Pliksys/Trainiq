import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiKind } from "@trainiq/client";
import { discussAnalysisInstruction } from "@trainiq/core";
import { useEffect, useRef } from "react";
import { SettingsLink } from "./SettingsLink";
import { api } from "../api";
import { ClaudeButton } from "./ClaudeProject";
import { Markdown } from "./Markdown";
import { Icon } from "./Icon";

/** «hace 5 min», «hace 2 h», «ayer»… */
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
 * Análisis de Atleta IA (forma, semana o actividad). Muestra el guardado y, si no hay o los
 * datos han cambiado, lo pide una vez; «Actualizar» lo rehace.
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
      <p className="muted small">
        <Icon name="spark" /> Atleta IA está desactivado. <SettingsLink section="ia">Actívalo en Configuración</SettingsLink>.
      </p>
    );
  const a = q.data?.analysis;
  const busy = gen.isPending || q.isLoading;
  return (
    <div className="card ai-card stack" style={{ gap: 8 }}>
      <div className="row">
        <h3 className="ai-title"><Icon name="spark" /> {title}</h3>
        <div className="spacer" />
        {a && !busy && (
          <button className="ghost small" onClick={() => gen.mutate(true)} title="Volver a analizar"><Icon name="sync" /> Actualizar</button>
        )}
      </div>
      {busy && !a && <p className="ai-thinking">Atleta IA está analizando tus datos…</p>}
      {a && (
        <div className={`md ai-body${busy ? " ai-dim" : ""}`}>
          <Markdown text={a.body} />
        </div>
      )}
      {a?.coachNote && <p className="small ai-note"><strong>Para la entrenadora:</strong> {a.coachNote}</p>}
      {gen.error && <p className="error small">{gen.error instanceof Error ? gen.error.message : String(gen.error)}</p>}
      {a && (
        <div className="row">
          <span className="ai-meta">{busy ? "Actualizando…" : `${ago(a.createdAt)}${q.data?.stale ? " · los datos han cambiado" : ""}`}</span>
          <div className="spacer" />
          {!busy && <ClaudeButton text={discussAnalysisInstruction(a)} label="Comentar con Claude" className="ghost small" />}
        </div>
      )}
    </div>
  );
}
