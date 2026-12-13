import { useQuery } from "@tanstack/react-query";
import { claudeUrl } from "@trainiq/client";
import { COACH_TASKS, coachInstruction } from "@trainiq/core";
import { Fragment, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../api";
import { PlanTab } from "../components/PlanTab";
import { Markdown } from "../components/Markdown";
import { ErrorText, Loading, Modal } from "../components/ui";

/** Coach: Seguimiento (el cerebro del atleta) y accesos a Claude con el conector de Trainiq. */
export function CoachPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("t") === "claude" ? "claude" : params.get("t") === "planificar" ? "planificar" : "seguimiento";
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row">
        <h1 style={{ margin: 0 }}>Coach</h1>
        <div className="tabs">
          <button className={tab === "seguimiento" ? "active" : ""} onClick={() => setParams({})}>Seguimiento</button>
          <button className={tab === "planificar" ? "active" : ""} onClick={() => setParams({ t: "planificar" })}>Planificar</button>
          <button className={tab === "claude" ? "active" : ""} onClick={() => setParams({ t: "claude" })}>Con Claude</button>
        </div>
      </div>
      {tab === "seguimiento" ? <Tracking /> : tab === "planificar" ? <PlanTab /> : <WithClaude />}
    </div>
  );
}

// --- Seguimiento -----------------------------------------------------------------

function Tracking() {
  const status = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const connected = !!status.data?.connection;
  const overview = useQuery({ queryKey: ["cerebro-overview"], queryFn: api.cerebro.overview, enabled: connected, staleTime: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  if (status.isLoading) return <Loading />;
  if (!status.data?.available) return <p className="muted">El servidor no tiene configurada la conexión con el cerebro.</p>;
  if (!connected) {
    return (
      <div className="card stack">
        <p style={{ margin: 0 }}>
          Conecta tu «cerebro» (un repositorio de GitHub con tu wiki y tus operaciones en Markdown) para ver aquí tu bloque
          actual, las decisiones vigentes y la última revisión semanal, y para que Claude lo tenga en cuenta con el conector de Trainiq.
        </p>
        <div>
          <Link to="/ajustes?s=garmin" className="btn">Conectar en Ajustes</Link>
        </div>
      </div>
    );
  }
  if (overview.isLoading) return <Loading />;
  if (!overview.data) return <ErrorText error={overview.error} />;
  const o = overview.data;
  const files = o.files.filter((f) => f.path.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="coach">
      <aside className="card stack" style={{ gap: 8 }}>
        <div className="small muted">
          {o.repo} · {o.branch}
        </div>
        <input placeholder="Buscar archivo…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="cerebro-files">
          {files.map((f, i) => {
            const slash = f.path.lastIndexOf("/");
            const folder = slash < 0 ? "" : f.path.slice(0, slash);
            const prev = files[i - 1];
            const prevFolder = prev ? prev.path.slice(0, Math.max(0, prev.path.lastIndexOf("/"))) : null;
            return (
              <Fragment key={f.path}>
                {folder !== prevFolder && folder && <div className="folder">{folder}/</div>}
                <button onClick={() => setOpen(f.path)} title={f.path}>
                  {f.path.slice(slash + 1).replace(/\.md$/, "")}
                </button>
              </Fragment>
            );
          })}
        </div>
      </aside>
      <div className="stack">
        {o.sections.length === 0 && <p className="muted">No se han encontrado el bloque actual ni las revisiones semanales en el repo.</p>}
        {o.sections.map((s) => (
          <details key={s.key} className="card" open={s.key === "block" || s.key === "week"}>
            <summary className="row" style={{ cursor: "pointer" }}>
              <strong>{s.title}</strong>
              <span className="muted small">{s.path}</span>
            </summary>
            <div style={{ marginTop: 12 }}>
              <Markdown text={s.content} path={s.path} onOpen={setOpen} />
            </div>
          </details>
        ))}
      </div>
      {open && <FileModal path={open} onOpen={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FileModal({ path, onOpen, onClose }: { path: string; onOpen: (p: string) => void; onClose: () => void }) {
  const file = useQuery({ queryKey: ["cerebro-file", path], queryFn: () => api.cerebro.file(path), staleTime: 60_000 });
  return (
    <Modal title={path} onClose={onClose}>
      {file.isLoading ? <Loading /> : file.data ? <Markdown text={file.data.content} path={path} onOpen={onOpen} /> : <ErrorText error={file.error} />}
    </Modal>
  );
}

// --- Con Claude ------------------------------------------------------------------

/**
 * El coach es Claude con la suscripción del atleta y el conector MCP de Trainiq: aquí solo
 * se abren conversaciones con la pregunta escrita.
 */
function WithClaude() {
  const origin = window.location.origin;
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (name: string, text: string) =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(name);
      setTimeout(() => setCopied((c) => (c === name ? null : c)), 2000);
    });
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div className="card stack">
        <p style={{ margin: 0 }}>
          El coach es <strong>Claude con tu propia suscripción</strong> y el conector de Trainiq: consulta tu calendario,
          carga, rendimiento, métricas de Garmin, notas y tu cerebro. Trainiq no usa ninguna clave de IA ni paga por uso.
        </p>
        <p className="muted small" style={{ margin: 0 }}>
          <strong>En Claude Code</strong> (en el repo de tu cerebro, para que pueda guardar la revisión o las decisiones):
          «Copiar instrucción» y pégala en la sesión. <strong>En el chat de Claude</strong> (consultas rápidas; no escribe en el
          cerebro): «Abrir en Claude». En los dos hace falta el conector de Trainiq con la URL <code>{origin}/mcp</code> (ver{" "}
          <Link to="/ajustes?s=ia">Configuración → IA</Link>).
        </p>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        {COACH_TASKS.map((t) => {
          const text = coachInstruction(t);
          return (
            <div key={t.name} className="card row">
              <div className="stack" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                <strong>{t.title}</strong>
                <span className="muted small">{t.description}</span>
              </div>
              <button className="primary" onClick={() => copy(t.name, text)}>{copied === t.name ? "Copiada ✓" : "Copiar instrucción"}</button>
              <a className="btn" href={claudeUrl(text)} target="_blank" rel="noreferrer">Abrir en Claude ↗</a>
            </div>
          );
        })}
      </div>
    </div>
  );
}
