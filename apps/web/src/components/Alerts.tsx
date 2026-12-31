import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ALERT_KINDS, ALERT_LABELS, type Alert, type AlertKind, type WeatherPlace } from "@trainiq/core";
import type { AlertsResponse, PlaceResult } from "@trainiq/client";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { api } from "../api";
import { Icon, type IconName } from "./Icon";
import { ListGroup, ListRow } from "./List";
import { ErrorText } from "./ui";

const ICONS: Record<AlertKind, IconName> = { fatigue: "alert", ramp: "alert", taper: "flag", missed: "calendar", weather: "rain", gear: "run", sync: "sync" };

export function useAlerts() {
  return useQuery({ queryKey: ["alerts"], queryFn: api.alerts.list, staleTime: 10 * 60_000 });
}

/** Ruta de la app → ruta de la web (Configuración va en ventana sobre la página). */
function webTarget(url: string): { to: string; settings: boolean } {
  const m = /^\/ajustes\/(\w+)/.exec(url);
  if (m) return { to: `/ajustes?s=${m[1] === "material" ? "material" : "garmin"}`, settings: true };
  return { to: url, settings: false };
}

function AlertCard({ a }: { a: Alert }) {
  const location = useLocation();
  const t = webTarget(a.url);
  const here = t.to === location.pathname;
  const body = (
    <>
      <Icon name={ICONS[a.kind]} size={18} />
      <div>
        <strong>{a.title}</strong>
        <span>{a.body}</span>
      </div>
    </>
  );
  const cls = `alert-card${a.level === "warn" ? " warn" : ""}`;
  return here ? <div className={cls}>{body}</div> : <Link className={cls} to={t.to} state={t.settings ? { background: location } : undefined}>{body}</Link>;
}

/** Tarjetas de avisos (arriba en Inicio). Nada si no hay. */
export function AlertCards() {
  const q = useAlerts();
  const list = q.data?.alerts ?? [];
  if (!list.length) return null;
  return (
    <div className="alerts" aria-label="Avisos">
      {list.map((a) => <AlertCard key={a.key} a={a} />)}
    </div>
  );
}

/** Ajustes de los avisos: un interruptor por regla y la hora del aviso del móvil. */
export function AlertSettingsForm() {
  const qc = useQueryClient();
  const q = useAlerts();
  const save = useMutation({
    mutationFn: api.alerts.setSettings,
    onSuccess: (settings) => {
      qc.setQueryData<AlertsResponse>(["alerts"], (old) => (old ? { ...old, settings } : old));
      void qc.invalidateQueries({ queryKey: ["alerts"] });
    },
  });
  const s = q.data?.settings;
  if (!s) return <ErrorText error={q.error} />;
  const toggle = (k: AlertKind, on: boolean) => save.mutate({ off: on ? s.off.filter((x) => x !== k) : [...s.off, k] });
  return (
    <>
      <ListGroup title="Avisos inteligentes" footer="Salen arriba en Inicio mientras sigan activos. Claude los ve con get_alerts.">
        {ALERT_KINDS.map((k) => (
          <label key={k} className="list-row">
            <span className="label">
              {ALERT_LABELS[k].title}
              <span className="muted small" style={{ display: "block" }}>{ALERT_LABELS[k].hint}</span>
            </span>
            <span className="value"><input type="checkbox" className="switch" checked={!s.off.includes(k)} disabled={save.isPending} onChange={(e) => toggle(k, e.target.checked)} /></span>
          </label>
        ))}
      </ListGroup>
      <ListGroup title="En el móvil" footer="Un aviso al día con los avisos nuevos (los que ya te llegaron no se repiten). Necesita las notificaciones activadas en la app.">
        <label className="list-row">
          <span className="label">Avisarme en el móvil</span>
          <span className="value"><input type="checkbox" className="switch" checked={s.push} disabled={save.isPending} onChange={(e) => save.mutate({ push: e.target.checked })} /></span>
        </label>
        {s.push && (
          <label className="list-row">
            <span className="label">Hora</span>
            <span className="value"><input type="time" value={s.pushTime} onChange={(e) => e.target.value && save.mutate({ pushTime: e.target.value })} /></span>
          </label>
        )}
      </ListGroup>
      <ErrorText error={save.error} />
    </>
  );
}

/** Localidad para el tiempo: buscador de Open-Meteo (solo la ciudad). */
export function WeatherPlaceField({ value, onChange }: { value: WeatherPlace | null | undefined; onChange: (p: WeatherPlace | null) => void }) {
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  const results = useQuery({ queryKey: ["places", debounced], queryFn: () => api.weather.places(debounced), enabled: debounced.length >= 2 });
  const pick = (p: PlaceResult) => {
    onChange({ name: p.name, lat: p.lat, lon: p.lon });
    setText("");
    setDebounced("");
  };
  return (
    <ListGroup title="Tiempo" footer="Para la previsión del entreno de hoy y los avisos (Open-Meteo). Solo la ciudad: no se guarda tu ubicación.">
      {value ? (
        <ListRow label="Localidad" value={<span className="row" style={{ gap: 8, justifyContent: "flex-end" }}>{value.name}<button type="button" className="ghost small" onClick={() => onChange(null)}>Quitar</button></span>} />
      ) : (
        <label className="list-row">
          <span className="label">Localidad</span>
          <span className="value"><input value={text} placeholder="Busca tu ciudad" onChange={(e) => setText(e.target.value)} /></span>
        </label>
      )}
      {!value &&
        (results.data ?? []).map((p) => (
          <ListRow key={`${p.lat},${p.lon}`} label={p.name} value={p.detail} onClick={() => pick(p)} />
        ))}
      {!value && debounced.length >= 2 && results.data?.length === 0 && <ListRow label={<span className="muted">Sin resultados</span>} />}
      <ErrorText error={results.error} />
    </ListGroup>
  );
}
