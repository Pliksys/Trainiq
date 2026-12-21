import type { GarminStatus } from "@trainiq/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { NumberInput } from "./inputs";
import { ErrorText, Field } from "./ui";
import { Icon } from "./Icon";

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" }) : "nunca";

/** Conexión con Garmin Connect: inicio de sesión (con código si Garmin lo pide) y sincronización. */
export function GarminCard() {
  const qc = useQueryClient();
  // Mientras se importa un histórico en segundo plano, se pregunta por el progreso.
  const status = useQuery({
    queryKey: ["garmin"],
    queryFn: api.garmin.status,
    refetchInterval: (q) => (q.state.data?.backfill?.running ? 4000 : false),
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaSession, setMfaSession] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [days, setDays] = useState<number | null>(null);

  const refresh = () => {
    for (const k of ["garmin", "activities", "calendar", "dashboard"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const connect = useMutation({
    mutationFn: () => (mfaSession ? api.garmin.mfa(mfaSession, code) : api.garmin.connect(email, password)),
    onSuccess: (r) => {
      if (r.status === "mfa_required") {
        setMfaSession(r.mfaSession);
        return;
      }
      setMfaSession(null);
      setPassword("");
      setCode("");
      refresh();
      sync.mutate(undefined);
    },
  });
  const sync = useMutation({ mutationFn: (d?: number) => api.garmin.sync(d), onSettled: refresh });
  const backfill = useMutation({ mutationFn: (d: number) => api.garmin.backfill(d), onSettled: refresh });
  const disconnect = useMutation({ mutationFn: api.garmin.disconnect, onSuccess: refresh });

  const s = status.data;
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Garmin Connect</h2>
      {s && !s.available && <p className="muted">La sincronización con Garmin no está configurada en este servidor.</p>}
      {s?.available && s.connected && s.status !== "reauth" && (
        <>
          <div className="row">
            <span><Icon name="check" /> Conectado{ s.displayName ? ` como ${s.displayName}` : ""}</span>
            <span className="muted small">Última sincronización: {when(s.lastSyncAt)} · {s.importedCount ?? 0} actividades importadas</span>
          </div>
          {s.lastError && <span className="small error">Último error: {s.lastError}</span>}
          <p className="muted small" style={{ margin: 0 }}>Las actividades nuevas se importan solas (cada 10 minutos, al abrir Trainiq y, con Strava, al momento) y se vinculan con lo planificado.</p>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button className="primary" disabled={sync.isPending} onClick={() => sync.mutate(undefined)}>
              {sync.isPending ? "Sincronizando…" : "Sincronizar ahora"}
            </button>
            <Field label="Importar histórico (días)">
              <NumberInput value={days} min={1} onChange={setDays} placeholder="90" />
            </Field>
            <button disabled={!days || !!s.backfill?.running || backfill.isPending} onClick={() => days && backfill.mutate(days)}>Importar</button>
            <div className="spacer" />
            <button className="danger" onClick={() => confirm("¿Desconectar Garmin? Las actividades ya importadas se conservan.") && disconnect.mutate()}>
              Desconectar
            </button>
          </div>
          {sync.data && (
            <span className="small">
              {sync.data.imported} importadas · {sync.data.skipped} ya estaban{sync.data.failed ? ` · ${sync.data.failed} con error` : ""} ({sync.data.from} → {sync.data.to})
            </span>
          )}
          {s.backfill && <BackfillProgress b={s.backfill} />}
          <WorkoutsToWatch s={s} />
          <SessionsToGarmin s={s} />
          <ErrorText error={sync.error ?? backfill.error ?? disconnect.error} />
        </>
      )}
      {s?.available && (!s.connected || s.status === "reauth") && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            connect.mutate();
          }}
        >
          {s.status === "reauth" && <span className="error small">La sesión de Garmin caducó: vuelve a conectar la cuenta.</span>}
          <p className="muted small" style={{ margin: 0 }}>
            Se usa tu usuario de Garmin Connect una sola vez para obtener la sesión. La contraseña no se guarda; la sesión se
            guarda cifrada. Es una conexión no oficial (la misma que usa MapRide).
          </p>
          {!mfaSession ? (
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Field label="Email de Garmin"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" /></Field>
              <Field label="Contraseña"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="off" /></Field>
              <button className="primary" disabled={connect.isPending}>{connect.isPending ? "Conectando…" : "Conectar"}</button>
            </div>
          ) : (
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Field label="Código de verificación (email o app de Garmin)">
                <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoFocus required />
              </Field>
              <button className="primary" disabled={connect.isPending}>Verificar</button>
              <button type="button" onClick={() => setMfaSession(null)}>Cancelar</button>
            </div>
          )}
          <ErrorText error={connect.error} />
        </form>
      )}
    </div>
  );
}

/** Progreso de la importación de histórico (se hace en segundo plano en el servidor). */
function BackfillProgress({ b }: { b: NonNullable<GarminStatus["backfill"]> }) {
  const pct = b.total ? Math.round((b.done / b.total) * 100) : null;
  if (b.running)
    return (
      <span className="small">
        Importando el histórico de {b.days} días en segundo plano{b.total != null ? `: ${b.done} de ${b.total} revisadas (${pct} %)` : "…"} · {b.imported} nuevas{b.refreshed ? ` · ${b.refreshed} releídas` : ""}
        {b.failed ? ` · ${b.failed} con error` : ""}. Puedes cerrar la página.
      </span>
    );
  return (
    <span className={`small${b.error ? " error" : ""}`}>
      {b.error ? `La importación de ${b.days} días se cortó: ${b.error}. Vuelve a lanzarla: sigue donde iba.` : `Histórico de ${b.days} días importado: ${b.imported} nuevas${b.refreshed ? `, ${b.refreshed} releídas (potencia de Stryd, temperatura…)` : ""}${b.failed ? `, ${b.failed} con error` : ""}.`}
    </span>
  );
}

/** Entrenos de Trainiq al calendario de Garmin, para que lleguen al reloj. */
function WorkoutsToWatch({ s }: { s: GarminStatus }) {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: ["garmin"] });
  const toggle = useMutation({ mutationFn: (on: boolean) => api.garmin.setPushWorkouts(on), onSettled: done });
  const push = useMutation({ mutationFn: api.garmin.pushWorkouts, onSettled: done });
  const r = toggle.data ?? push.data;
  return (
    <div className="stack" style={{ gap: 6, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={!!s.pushWorkouts} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
        <strong>Enviar los entrenos al reloj</strong>
      </label>
      <p className="muted small" style={{ margin: 0 }}>
        Los entrenos estructurados de carrera, bici y natación de los próximos 14 días se crean en el calendario de Garmin
        Connect con los objetivos en tus vatios, pulsaciones y ritmos, y el reloj los recibe al sincronizar. Los de fuerza y
        movilidad van como entreno de Fuerza: ejercicio a ejercicio, con repeticiones o tiempo, peso y descansos. Va todo lo del
        calendario, también lo importado de tu entrenador/a (si usas TrainerPlan, desactiva allí el envío de entrenos a Garmin
        para que no se dupliquen). Se envía al cambiar algo y una vez al día. Si los cambias o borras en Trainiq (o cambian tus
        umbrales), se actualizan solos. Solo se tocan los entrenos creados por Trainiq; al desactivarlo, se quitan los que
        queden por hacer.
      </p>
      {s.pushWorkouts && (
        <div className="row">
          <span className="small muted">
            {s.pushedWorkouts ?? 0} entrenos en Garmin · último envío: {when(s.workoutsPushedAt)}
          </span>
          <button className="ghost small" disabled={push.isPending} onClick={() => push.mutate()}>
            {push.isPending ? "Enviando…" : "Enviar ahora"}
          </button>
        </div>
      )}
      {s.workoutsError && <span className="small error">{s.workoutsError}</span>}
      {r && (r.pushed > 0 || r.deleted > 0 || r.failed > 0) && (
        <span className="small">
          {r.pushed} enviados · {r.deleted} quitados{r.failed ? ` · ${r.failed} con error` : ""}
        </span>
      )}
      <ErrorText error={toggle.error ?? push.error} />
    </div>
  );
}

/** Fuerza y movilidad completadas en Trainiq, a Garmin como actividad. */
function SessionsToGarmin({ s }: { s: GarminStatus }) {
  const qc = useQueryClient();
  const toggle = useMutation({ mutationFn: (on: boolean) => api.garmin.setPushActivities(on), onSettled: () => void qc.invalidateQueries({ queryKey: ["garmin"] }) });
  return (
    <div className="stack" style={{ gap: 6, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={!!s.pushActivities} disabled={toggle.isPending} onChange={(e) => toggle.mutate(e.target.checked)} />
        <strong>Subir a Garmin la fuerza hecha en Trainiq</strong>
      </label>
      <p className="muted small" style={{ margin: 0 }}>
        La fuerza y la movilidad que completes en Trainiq sin grabarlas con el reloj se suben a Garmin Connect como actividad de
        Fuerza, con ejercicios, repeticiones y peso (sin pulso ni calorías). Se espera una hora por si llega la del reloj; si
        llega más tarde, se queda la del reloj y se quita la subida. Cuenta lo que hagas desde que lo actives.
      </p>
      {s.pushActivities && <span className="small muted">{s.uploadedActivities ?? 0} sesiones subidas</span>}
      {s.pushActivities && s.activitiesError && <span className="small error">{s.activitiesError}</span>}
      <ErrorText error={toggle.error} />
    </div>
  );
}
