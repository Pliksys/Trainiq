import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CEREBRO_QUESTIONS, CEREBRO_STRUCTURE } from "@trainiq/core";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { SettingsLink } from "./SettingsLink";
import { api } from "../api";
import { ago } from "./AiCard";
import { Markdown } from "./Markdown";
import { ErrorText, Loading, Modal } from "./ui";
import { Icon } from "./Icon";

const AUTHOR: Record<string, string> = { atleta: "Tú", "atleta-ia": "Atleta IA", claude: "Claude" };

/** Sin cerebro: crearlo en Trainiq (asistente), conectar uno de GitHub o crearlo con Claude Code. */
export function CerebroStart({ creating }: { creating: { running: boolean; error: string | null } | null }) {
  const qc = useQueryClient();
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [wizard, setWizard] = useState(false);
  const create = useMutation({
    mutationFn: (useAi: boolean) => api.cerebro.create(answers, useAi),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["cerebro"] }),
  });
  // Mientras la IA lo escribe, se consulta cada 3 s.
  useEffect(() => {
    if (!creating?.running) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ["cerebro"] }), 3000);
    return () => clearInterval(t);
  }, [creating?.running, qc]);

  if (creating?.running)
    return (
      <div className="card ai-card stack">
        <h3 className="ai-title"><Icon name="spark" /> Creando tu cerebro</h3>
        <p className="ai-thinking">Atleta IA está escribiendo tu cerebro con tus respuestas y tus datos de Trainiq… (~1 min)</p>
      </div>
    );
  if (!wizard)
    return (
      <div className="stack">
        {creating?.error && <p className="error">No se pudo crear el cerebro: {creating.error}</p>}
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Tu cerebro</h2>
          <p style={{ margin: 0 }}>
            El cerebro es tu conocimiento de entrenamiento en unos pocos archivos: objetivos, perfil, salud y molestias, reglas de
            planificación, decisiones y el bloque actual. Atleta IA y Claude lo leen antes de analizar y planificar, y el
            planificador guarda en él el cierre y el plan de cada semana.
          </p>
        </div>
        <div className="grid grid-2">
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Crearlo en Trainiq</h3>
            <p className="muted small" style={{ margin: 0 }}>Se guarda en Trainiq, con historial de cambios. Sin GitHub ni conectores: lo editas aquí y la IA lo va actualizando.</p>
            <div><button className="primary" onClick={() => setWizard(true)}>Crear mi cerebro</button></div>
          </div>
          <div className="card stack">
            <h3 style={{ margin: 0 }}>En un repositorio de GitHub</h3>
            <p className="muted small" style={{ margin: 0 }}>
              Si ya lo tienes, conéctalo en <SettingsLink section="garmin">Configuración › Conexiones</SettingsLink>. Si no, créalo con Claude Code: en{" "}
              <Link to="/coach?t=claude">Con Claude</Link>, «Crear mi cerebro en GitHub».
            </p>
          </div>
        </div>
      </div>
    );
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <h2 style={{ margin: 0 }}>Crear mi cerebro</h2>
      <p className="muted small" style={{ margin: 0 }}>Contesta lo que quieras (lo que dejes en blanco quedará «pendiente de completar»). Lo podrás editar después.</p>
      {CEREBRO_QUESTIONS.map((q) => (
        <label key={q.key} className="stack small" style={{ gap: 4 }}>
          <strong>{q.label}</strong>
          <textarea rows={3} placeholder={q.placeholder} value={answers[q.key] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })} />
        </label>
      ))}
      <div className="row">
        <button className="primary ai" disabled={create.isPending || !ai.data?.available || !ai.data.enabled} onClick={() => create.mutate(true)}>
          <Icon name="spark" /> Crear con Atleta IA
        </button>
        <button disabled={create.isPending} onClick={() => create.mutate(false)}>Crear con la plantilla</button>
        <button className="ghost" onClick={() => setWizard(false)}>Cancelar</button>
      </div>
      <span className="muted small">
        {ai.data?.available && ai.data.enabled
          ? "Con Atleta IA: usa tus respuestas y tus datos de Trainiq (umbrales, carreras, últimas semanas). Tarda ~1 min."
          : "Para crearlo con IA, activa Atleta IA en Configuración › IA. Con la plantilla se guardan tus respuestas tal cual."}
      </span>
      <ErrorText error={create.error} />
    </div>
  );
}

/** Editar (o crear) un archivo del cerebro de Trainiq. */
export function CerebroEditModal({ path: initialPath, onClose }: { path?: string; onClose: (saved?: string) => void }) {
  const qc = useQueryClient();
  const isNew = !initialPath;
  const file = useQuery({ queryKey: ["cerebro-file", initialPath], queryFn: () => api.cerebro.file(initialPath!), enabled: !isNew });
  const [path, setPath] = useState(initialPath ?? "wiki/");
  const [content, setContent] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(false);
  const text = content ?? file.data?.content ?? (isNew ? "# \n" : "");
  const save = useMutation({
    mutationFn: () => api.cerebro.save(path.endsWith(".md") ? path : `${path}.md`, text, message.trim() || undefined),
    onSuccess: (r) => {
      for (const k of ["cerebro-overview", "cerebro-file", "cerebro-history"]) void qc.invalidateQueries({ queryKey: [k] });
      onClose(r.path);
    },
  });
  return (
    <Modal title={isNew ? "Nuevo archivo del cerebro" : `Editar ${initialPath}`} onClose={() => onClose()}>
      {!isNew && file.isLoading ? (
        <Loading />
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {isNew && (
            <label className="stack small" style={{ gap: 4 }}>
              <strong>Ruta</strong>
              <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="wiki/mi_archivo.md" />
              <span className="muted">Carpetas habituales: {[...new Set(CEREBRO_STRUCTURE.map((f) => f.path.split("/").slice(0, -1).join("/")).filter(Boolean))].join(", ")}, operaciones/semanas</span>
            </label>
          )}
          <div className="tabs">
            <button className={!preview ? "active" : ""} onClick={() => setPreview(false)}>Editar</button>
            <button className={preview ? "active" : ""} onClick={() => setPreview(true)}>Vista previa</button>
          </div>
          {preview ? (
            <div className="md card"><Markdown text={text} /></div>
          ) : (
            <textarea rows={18} style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace", fontSize: 13 }} value={text} onChange={(e) => setContent(e.target.value)} />
          )}
          <input placeholder="Qué cambias (queda en el historial)" value={message} onChange={(e) => setMessage(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={save.isPending} onClick={() => save.mutate()}>Guardar</button>
            <button className="ghost" onClick={() => onClose()}>Cancelar</button>
          </div>
          <ErrorText error={save.error} />
        </div>
      )}
    </Modal>
  );
}

/** Historial del cerebro de Trainiq (todo o un archivo), con ver y restaurar. */
export function CerebroHistoryModal({ path, onClose }: { path?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const h = useQuery({ queryKey: ["cerebro-history", path ?? null], queryFn: () => api.cerebro.history(path) });
  const [view, setView] = useState<string | null>(null);
  const v = useQuery({ queryKey: ["cerebro-version", view], queryFn: () => api.cerebro.version(view!), enabled: !!view });
  const restore = useMutation({
    mutationFn: api.cerebro.restore,
    onSuccess: () => {
      for (const k of ["cerebro-overview", "cerebro-file", "cerebro-history"]) void qc.invalidateQueries({ queryKey: [k] });
      setView(null);
    },
  });
  const del = useMutation({ mutationFn: api.cerebro.deleteAll, onSuccess: () => (void qc.invalidateQueries({ queryKey: ["cerebro"] }), onClose()) });
  return (
    <Modal title={path ? `Historial de ${path}` : "Historial del cerebro"} onClose={onClose}>
      {view && v.data ? (
        <div className="stack">
          <div className="row">
            <button className="ghost" onClick={() => setView(null)}><Icon name="left" /> Volver</button>
            <span className="muted small">{v.data.path} · {AUTHOR[v.data.author] ?? v.data.author} · {new Date(v.data.createdAt).toLocaleString("es-ES")}</span>
          </div>
          {v.data.content == null ? <p className="muted">En esta versión el archivo se borró.</p> : <div className="md card"><Markdown text={v.data.content} /></div>}
          <div><button onClick={() => restore.mutate(v.data.id)} disabled={restore.isPending}>Restaurar esta versión</button></div>
          <ErrorText error={restore.error} />
        </div>
      ) : h.isLoading ? (
        <Loading />
      ) : (
        <div className="stack" style={{ gap: 0 }}>
          {(h.data ?? []).map((x) => (
            <button key={x.id} className="ghost row" style={{ justifyContent: "space-between", textAlign: "left", padding: "8px 0", borderBottom: "1px solid var(--border)", borderRadius: 0 }} onClick={() => setView(x.id)}>
              <span>
                <strong>{x.message}</strong>
                <br />
                <span className="muted small">{x.path}{x.deleted ? " · borrado" : ""}</span>
              </span>
              <span className="muted small">{AUTHOR[x.author] ?? x.author} · {ago(x.createdAt)}</span>
            </button>
          ))}
          {!path && (
            <div style={{ marginTop: 16 }}>
              <button className="ghost danger small" onClick={() => confirm("¿Borrar tu cerebro de Trainiq entero, con su historial? No se puede deshacer.") && del.mutate()}>
                Borrar el cerebro de Trainiq
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Descarga todo el cerebro (GitHub o Trainiq) en un .zip. */
export async function downloadCerebro() {
  const blob = await api.cerebro.download();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `cerebro-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
