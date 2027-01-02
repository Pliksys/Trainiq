import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiKind } from "@trainiq/client";
import { discussAnalysisInstruction } from "@trainiq/core";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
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

const spark = <i className="ai-spark" aria-hidden />;

/**
 * Lo que dice hoy Coach IA, en una frase (Inicio y Coach): el resumen del análisis de Forma. Se pide una vez
 * al día; si los datos cambian, se rehace al abrir Forma, no aquí.
 */
export function CoachPhrase({ big }: { big?: boolean }) {
  const { a, busy, error } = useAnalysis("form", undefined, false);
  if (!a && (!busy || error)) return null;
  return (
    <div className={`ai-say${big ? " big" : ""}`}>
      <Icon name="spark" className="ai-ico" />
      {a ? (
        <p>
          {a.summary}
          <small>Coach IA · {ago(a.createdAt)} · <Link to="/forma">Ver el análisis</Link></small>
        </p>
      ) : (
        <p className="ai-thinking">Coach IA está mirando cómo estás…</p>
      )}
    </div>
  );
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

/**
 * Análisis de Atleta IA (forma, semana o actividad). Muestra el guardado y, si no hay o los
 * datos han cambiado, lo pide una vez; «Actualizar» lo rehace.
 */
export function AiCard({ kind, refId, title }: { kind: AiKind; refId?: string; title: string }) {
  const { status, a, stale, busy, error, redo } = useAnalysis(kind, refId, true);
  if (!status?.available) return null;
  if (!status.enabled)
    return (
      <p className="muted small">
        <Icon name="spark" /> Atleta IA está desactivado. <SettingsLink section="ia">Actívalo en Configuración</SettingsLink>.
      </p>
    );
  return (
    <div className="card ai-card stack" style={{ gap: 8 }}>
      <h2 className="ai-title">{spark} {title}</h2>
      {busy && !a && <p className="ai-thinking">Atleta IA está analizando tus datos…</p>}
      {a && (
        <div className={busy ? "ai-dim" : undefined}>
          <p className="ai-lead">{a.summary}</p>
          <div className="md ai-body"><Markdown text={a.body} /></div>
        </div>
      )}
      {a?.coachNote && <p className="small ai-note"><strong>Para la entrenadora:</strong> {a.coachNote}</p>}
      {error && <p className="error small">{error instanceof Error ? error.message : String(error)}</p>}
      {a && (
        <div className="row" style={{ gap: 6 }}>
          <span className="ai-meta">{busy ? "Actualizando…" : `${ago(a.createdAt)}${stale ? " · los datos han cambiado" : ""}`}</span>
          <div className="spacer" />
          {!busy && <button className="ghost small" onClick={redo} title="Volver a analizar"><Icon name="sync" /> Actualizar</button>}
          {!busy && <ClaudeButton text={discussAnalysisInstruction(a)} label="Comentar con Claude" className="ghost small" />}
        </div>
      )}
    </div>
  );
}
