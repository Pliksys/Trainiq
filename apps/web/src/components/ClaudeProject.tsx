import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CLAUDE_PROJECT_INSTRUCTIONS, CLAUDE_PROJECT_NAME } from "@trainiq/core";
import { claudeOpen } from "@trainiq/client";
import { useState } from "react";
import { api } from "../api";
import { ErrorText } from "./ui";
import { Icon } from "./Icon";

/** Proyecto de Claude del atleta (si lo ha puesto en Coach › Con Claude). */
export function useClaudeProject(): string | null {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  return me.data?.claudeProjectUrl ?? null;
}

/**
 * Abre Claude con una tarea: en el proyecto (copiando la tarea para pegarla) o, sin proyecto,
 * en un chat nuevo con la tarea escrita.
 */
export function ClaudeButton({ text, label = "Abrir en Claude", className = "btn" }: { text: string; label?: string; className?: string }) {
  const project = useClaudeProject();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      title={project ? "Copia la tarea y abre tu proyecto de Claude: pégala en un chat nuevo" : "Abre un chat nuevo de Claude con la tarea escrita"}
      onClick={() => {
        const o = claudeOpen(text, project);
        if (o.copy) {
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 4000);
          });
        }
        window.open(o.url, "_blank", "noreferrer");
      }}
    >
      {copied ? <><Icon name="check" /> Copiada: pégala en el proyecto</> : <>{label} <Icon name="external" /></>}
    </button>
  );
}

/** Enlace del proyecto de Claude y sus instrucciones. */
export function ClaudeProjectCard() {
  const qc = useQueryClient();
  const project = useClaudeProject();
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const save = useMutation({
    mutationFn: (claudeProjectUrl: string | null) => api.me.update({ claudeProjectUrl }),
    onSuccess: (u) => (qc.setQueryData(["me"], u), setUrl("")),
  });
  const copy = () =>
    void navigator.clipboard.writeText(CLAUDE_PROJECT_INSTRUCTIONS).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <strong>Proyecto de Claude</strong>
      <span className="muted small">
        Lleva todas las conversaciones del coach en un proyecto («{CLAUDE_PROJECT_NAME}») con el conector de Trainiq y estas
        instrucciones. Créalo una vez en Claude (Proyectos › Nuevo), pega las instrucciones y su enlace aquí: los botones
        «Abrir en Claude» y «Afinar con Claude» abrirán el proyecto y copiarán la tarea para que la pegues.
      </span>
      {project ? (
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <a href={project} target="_blank" rel="noreferrer" className="small" style={{ wordBreak: "break-all" }}>{project}</a>
          <div className="spacer" />
          <button className="ghost small" disabled={save.isPending} onClick={() => save.mutate(null)}>Quitar</button>
        </div>
      ) : (
        <form
          className="row"
          style={{ gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(url.trim());
          }}
        >
          <input style={{ flex: 1 }} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://claude.ai/project/…" />
          <button className="primary" disabled={!url.trim() || save.isPending}>Guardar</button>
        </form>
      )}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button onClick={copy}>{copied ? <><Icon name="check" /> Copiadas</> : "Copiar instrucciones del proyecto"}</button>
        <a className="btn" href="https://claude.ai/projects" target="_blank" rel="noreferrer">Ir a mis proyectos <Icon name="external" /></a>
      </div>
      <details className="small">
        <summary className="muted">Ver las instrucciones</summary>
        <pre style={{ whiteSpace: "pre-wrap", margin: "6px 0 0" }}>{CLAUDE_PROJECT_INSTRUCTIONS}</pre>
      </details>
      <ErrorText error={save.error} />
    </div>
  );
}
