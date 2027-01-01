import { useQuery } from "@tanstack/react-query";
import { COACH_TASKS, coachInstruction, startOfWeek } from "@trainiq/core";
import { Fragment, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { SettingsLink } from "../components/SettingsLink";
import { api } from "../api";
import { CoachPhrase } from "../components/AiCard";
import { LoadRidge } from "../components/WeekView";
import { PageCredit, PageTerrain } from "../components/home/Terrain";
import { PlanTab } from "../components/PlanTab";
import { ClaudeButton, ClaudeProjectCard } from "../components/ClaudeProject";
import { CerebroEditModal, CerebroHistoryModal, CerebroStart, downloadCerebro } from "../components/CerebroLocal";
import { Markdown } from "../components/Markdown";
import { ErrorText, Loading, Modal } from "../components/ui";
import { Icon } from "../components/Icon";

/** Coach: Seguimiento (el cerebro del atleta) y accesos a Claude con el conector de Trainiq. */
export function CoachPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("t") === "claude" ? "claude" : params.get("t") === "planificar" ? "planificar" : "seguimiento";
  return (
    <div className="scene-page">
      <PageTerrain />
      <div className="row">
        <h1>Coach</h1>
        <div className="spacer" />
        <div className="tabs">
          <button className={tab === "seguimiento" ? "active" : ""} onClick={() => setParams({})}>Seguimiento</button>
          <button className={tab === "planificar" ? "active" : ""} onClick={() => setParams({ t: "planificar" })}>Planificar</button>
          <button className={tab === "claude" ? "active" : ""} onClick={() => setParams({ t: "claude" })}>Con Claude</button>
        </div>
      </div>
      {tab === "seguimiento" ? <><CoachToday /><Tracking /></> : tab === "planificar" ? <PlanTab /> : <WithClaude />}
      <PageCredit />
    </div>
  );
}

// --- Seguimiento -----------------------------------------------------------------

const DOORS = [
  { to: "/coach?t=planificar", title: "Planificar la semana", text: "Atleta IA te la propone y tú eliges qué se aplica." },
  { to: "/semana", title: "Revisar la semana", text: "Lo hecho frente a lo previsto, día a día." },
  { to: "/coach?t=claude", title: "Preguntar a Claude", text: "Con tus datos de Trainiq ya conectados." },
];

/** Lo de hoy: la frase de Coach IA, qué se puede hacer y la carga de las últimas semanas. */
function CoachToday() {
  const season = useQuery({ queryKey: ["calendar", "season"], queryFn: () => api.season() });
  const at = season.data ? season.data.weeks.findIndex((w) => w.week === startOfWeek(season.data.today)) : -1;
  const weeks = season.data?.weeks.slice(Math.max(0, at - 3), at + 1) ?? [];
  return (
    <>
      <CoachPhrase big />
      <div className="co-doors">
        {DOORS.map((d) => <Link key={d.to} to={d.to} className="card"><strong>{d.title}</strong><span className="muted">{d.text}</span></Link>)}
      </div>
      {weeks.some((w) => w.completedTss + w.pendingTss > 0) && <LoadRidge weeks={weeks} />}
    </>
  );
}

function Tracking() {
  const status = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const connected = !!status.data?.connection;
  const overview = useQuery({ queryKey: ["cerebro-overview"], queryFn: api.cerebro.overview, enabled: connected, staleTime: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<string | null | undefined>(undefined);
  const [history, setHistory] = useState<string | null | undefined>(undefined);
  const local = status.data?.connection?.kind === "trainiq";

  if (status.isLoading) return <Loading />;
  if (!status.data?.available) return <p className="muted">El servidor no tiene configurada la conexión con el cerebro.</p>;
  if (!connected) return <CerebroStart creating={status.data.creating} />;
  if (overview.isLoading) return <Loading />;
  if (!overview.data) return <ErrorText error={overview.error} />;
  const o = overview.data;
  const files = o.files.filter((f) => f.path.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="coach">
      <aside className="card stack" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Tu cerebro</h2>
        <div className="small muted">{local ? "Guardado en Trainiq" : `${o.repo} · ${o.branch}`}</div>
        {local && (
          <div className="row" style={{ gap: 6 }}>
            <button className="small" onClick={() => setEdit(null)}>+ Nuevo</button>
            <button className="ghost small" onClick={() => setHistory(null)}>Historial</button>
            <button className="ghost small" title="Descargar todo en .zip" onClick={() => void downloadCerebro().catch((e) => alert(e.message))}>⬇︎ .zip</button>
          </div>
        )}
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
      {open && <FileModal path={open} onOpen={setOpen} onClose={() => setOpen(null)} local={local} onEdit={(p) => (setOpen(null), setEdit(p))} onHistory={(p) => (setOpen(null), setHistory(p))} />}
      {edit !== undefined && <CerebroEditModal path={edit ?? undefined} onClose={(saved) => (setEdit(undefined), saved && setOpen(saved))} />}
      {history !== undefined && <CerebroHistoryModal path={history ?? undefined} onClose={() => setHistory(undefined)} />}
    </div>
  );
}

function FileModal(props: { path: string; onOpen: (p: string) => void; onClose: () => void; local?: boolean; onEdit?: (p: string) => void; onHistory?: (p: string) => void }) {
  const { path, onOpen, onClose } = props;
  const file = useQuery({ queryKey: ["cerebro-file", path], queryFn: () => api.cerebro.file(path), staleTime: 60_000 });
  return (
    <Modal title={path} onClose={onClose}>
      {props.local && (
        <div className="row" style={{ gap: 6, marginBottom: 10 }}>
          <button className="small" onClick={() => props.onEdit?.(path)}>Editar</button>
          <button className="ghost small" onClick={() => props.onHistory?.(path)}>Historial</button>
        </div>
      )}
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
    <div className="stack">
      <div className="card stack">
        <p style={{ margin: 0 }}>
          Aquí el coach es <strong>Claude con tu propia suscripción</strong> y el conector de Trainiq: consulta tu calendario,
          carga, rendimiento, métricas de Garmin, notas, tu cerebro y los análisis de Atleta IA. No gasta de tu clave de API.
        </p>
        <p className="muted small" style={{ margin: 0 }}>
          <strong>En Claude Code</strong> (en el repo de tu cerebro, para que pueda guardar la revisión o las decisiones):
          «Copiar instrucción» y pégala en la sesión. <strong>En el chat de Claude</strong> (consultas rápidas; no escribe en el
          cerebro): «Abrir en Claude». En los dos hace falta el conector de Trainiq con la URL <code>{origin}/mcp</code> (ver{" "}
          <SettingsLink section="ia">Configuración → IA</SettingsLink>).
        </p>
      </div>
      <ClaudeProjectCard />
      <div className="stack" style={{ gap: 8 }}>
        {COACH_TASKS.map((t) => {
          const text = coachInstruction(t);
          return (
            <div key={t.name} className="card row">
              <div className="stack" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                <strong>{t.title}</strong>
                <span className="muted small">{t.description}</span>
              </div>
              <button className="primary" onClick={() => copy(t.name, text)}>{copied === t.name ? <><Icon name="check" /> Copiada</> : "Copiar instrucción"}</button>
              <ClaudeButton text={text} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
