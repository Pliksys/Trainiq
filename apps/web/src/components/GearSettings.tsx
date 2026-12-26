import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Activity, Gear } from "@trainiq/client";
import { GEAR_BRANDS, GEAR_DEFAULT_MAX_KM, GEAR_KIND_LABELS, GEAR_SPORTS, SPORT_LABELS, gearKindFor, isVirtualRide, thresholdFamily, type GearInput, type GearKind } from "@trainiq/core";
import { useState } from "react";
import { api } from "../api";
import { useInvalidateDone } from "./CompletedData";
import { NumberInput } from "./inputs";
import { ErrorText, Loading, Modal, fmt } from "./ui";

const km = (n: number) => `${Math.round(n).toLocaleString("es-ES")} km`;

/** Barra de km hacia el máximo: se llena y el contador sigue (750 / 700 km). */
export function GearBar({ g }: { g: Pick<Gear, "totalKm" | "maxKm" | "progress" | "alert"> }) {
  const over = g.progress?.over;
  const color = over ? "var(--danger)" : g.alert ? "#ea580c" : "var(--accent)";
  return (
    <div className="stack" style={{ gap: 3 }}>
      {g.progress && (
        <div style={{ height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}>
          <div style={{ width: `${Math.round(g.progress.pct * 100)}%`, height: "100%", background: color }} />
        </div>
      )}
      <span className="small" style={{ color: over || g.alert ? color : undefined }}>
        {km(g.totalKm)}
        {g.maxKm ? ` / ${km(g.maxKm)}` : ""}
        {over ? " · máximo superado" : g.alert ? " · aviso" : ""}
      </span>
    </div>
  );
}

/** Configuración › Material: zapatillas y neumáticos, con sus km; retirado aparte. */
export function GearSettings() {
  const list = useQuery({ queryKey: ["gear"], queryFn: api.gear.list });
  const [edit, setEdit] = useState<Gear | { kind: GearKind } | null>(null);
  if (list.isLoading) return <Loading />;
  if (!list.data) return <ErrorText error={list.error} />;
  const active = list.data.filter((g) => !g.retiredAt);
  const retired = list.data.filter((g) => g.retiredAt);
  return (
    <div className="stack" style={{ gap: 18 }}>
      {(["shoes", "tyres"] as const).map((kind) => (
        <section key={kind} className="stack" style={{ gap: 8 }}>
          <div className="row">
            <h3 className="list-title" style={{ margin: 0 }}>{GEAR_KIND_LABELS[kind]}</h3>
            <div className="spacer" />
            <button className="small" onClick={() => setEdit({ kind })}>+ Añadir</button>
          </div>
          {active.filter((g) => g.kind === kind).length === 0 && (
            <span className="muted small">
              {kind === "shoes" ? "Sin zapatillas: añade las tuyas para llevar sus km." : "Sin neumáticos: añade los de tu bici (delantero y trasero) para llevar sus km."}
            </span>
          )}
          {active
            .filter((g) => g.kind === kind)
            .map((g) => (
              <GearItem key={g.id} g={g} onOpen={() => setEdit(g)} />
            ))}
        </section>
      ))}
      {retired.length > 0 && (
        <section className="stack" style={{ gap: 8 }}>
          <h3 className="list-title" style={{ margin: 0 }}>Retirado</h3>
          {retired.map((g) => (
            <GearItem key={g.id} g={g} onOpen={() => setEdit(g)} />
          ))}
        </section>
      )}
      <p className="muted small" style={{ margin: 0 }}>
        Las actividades nuevas de carrera, caminar y senderismo llevan las zapatillas de su deporte predeterminado, y las de bici
        y BTT, sus neumáticos; en cada actividad se puede cambiar. Los km suman las actividades más la distancia de inicio.
      </p>
      {edit && <GearForm gear={"id" in edit ? edit : null} kind={edit.kind} onClose={() => setEdit(null)} />}
    </div>
  );
}

function GearItem({ g, onOpen }: { g: Gear; onOpen: () => void }) {
  return (
    <button className="card stack" style={{ gap: 6, textAlign: "left", alignItems: "stretch", opacity: g.retiredAt ? 0.7 : 1 }} onClick={onOpen}>
      <div className="row" style={{ gap: 8 }}>
        <strong>{g.label}</strong>
        {g.defaultSport && <span className="tag">Por defecto · {SPORT_LABELS[g.defaultSport]}</span>}
        <div className="spacer" />
        {g.retiredAt && <span className="muted small">retirado {fmt.date(g.retiredAt.slice(0, 10), { day: "numeric", month: "short", year: "numeric" })}</span>}
      </div>
      {(g.brand || g.model) && g.name && <span className="muted small">{[g.brand, g.model].filter(Boolean).join(" ")}</span>}
      <GearBar g={g} />
      <span className="muted small">
        {g.activityCount} actividad{g.activityCount === 1 ? "" : "es"}
        {g.lastUsed ? ` · última el ${fmt.date(g.lastUsed, { day: "numeric", month: "short" })}` : ""}
      </span>
    </button>
  );
}

function GearForm({ gear, kind, onClose }: { gear: Gear | null; kind: GearKind; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Omit<GearInput, "kind">>({
    defaultSport: gear?.defaultSport ?? null,
    brand: gear?.brand ?? "",
    model: gear?.model ?? "",
    name: gear?.name ?? "",
    purchasedOn: gear?.purchasedOn ?? null,
    startKm: gear?.startKm ?? 0,
    maxKm: gear ? gear.maxKm : GEAR_DEFAULT_MAX_KM[kind],
    notifyKm: gear?.notifyKm ?? null,
  });
  const [notify, setNotify] = useState(gear ? gear.notifyKm != null : false);
  // Marca que no está en la lista: «Otra» y se escribe.
  const [otherBrand, setOtherBrand] = useState(!!gear?.brand && !GEAR_BRANDS[kind].includes(gear.brand));
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["gear"] });
    void qc.invalidateQueries({ queryKey: ["activity-gear"] });
    onClose();
  };
  const body = { ...f, notifyKm: notify ? (f.notifyKm ?? f.maxKm ?? null) : null };
  const save = useMutation({ mutationFn: () => (gear ? api.gear.update(gear.id, body) : api.gear.create({ kind, ...body })), onSuccess: done });
  const retire = useMutation({ mutationFn: (retired: boolean) => api.gear.update(gear!.id, { retired }), onSuccess: done });
  const remove = useMutation({ mutationFn: () => api.gear.remove(gear!.id), onSuccess: done });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const label = kind === "shoes" ? "zapatillas" : "neumático";
  return (
    <Modal title={gear ? gear.label : kind === "shoes" ? "Nuevas zapatillas" : "Nuevo neumático"} onClose={onClose} narrow>
      <form
        className="stack"
        style={{ gap: 10 }}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <label className="field">
          Deporte predeterminado
          <select value={f.defaultSport ?? ""} onChange={(e) => set("defaultSport", (e.target.value || null) as GearInput["defaultSport"])} disabled={!!gear?.retiredAt}>
            <option value="">Ninguno</option>
            {GEAR_SPORTS[kind].map((s) => (
              <option key={s} value={s}>{SPORT_LABELS[s]}</option>
            ))}
          </select>
        </label>
        <div className="row" style={{ gap: 10 }}>
          <label className="field" style={{ flex: 1 }}>
            Marca
            <select
              value={otherBrand ? "Otra" : (f.brand ?? "")}
              onChange={(e) => {
                const v = e.target.value;
                setOtherBrand(v === "Otra");
                set("brand", v === "Otra" ? "" : v);
              }}
            >
              <option value="">—</option>
              {GEAR_BRANDS[kind].map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
            {otherBrand && <input value={f.brand ?? ""} onChange={(e) => set("brand", e.target.value)} placeholder="Escribe la marca" autoFocus />}
          </label>
          <label className="field" style={{ flex: 1 }}>
            Modelo
            <input value={f.model ?? ""} onChange={(e) => set("model", e.target.value)} placeholder={kind === "shoes" ? "Pegasus 41" : "GP5000 28 mm"} />
          </label>
        </div>
        <label className="field">
          Nombre
          <input value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} placeholder={kind === "shoes" ? "P. ej. las de competir" : "P. ej. Delantero"} />
        </label>
        <label className="field">
          Fecha de compra
          <input type="date" value={f.purchasedOn ?? ""} onChange={(e) => set("purchasedOn", e.target.value || null)} />
        </label>
        <div className="row" style={{ gap: 10 }}>
          <label className="field" style={{ flex: 1 }}>
            Distancia de inicio (km)
            <NumberInput value={f.startKm} onChange={(v) => set("startKm", v ?? 0)} width={120} />
          </label>
          <label className="field" style={{ flex: 1 }}>
            Distancia máxima (km)
            <NumberInput value={f.maxKm} onChange={(v) => set("maxKm", v)} width={120} placeholder="Sin máximo" />
          </label>
        </div>
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          Recibir notificación cuando llegue a:
        </label>
        {notify && (
          <label className="row small" style={{ gap: 8 }}>
            <NumberInput value={f.notifyKm ?? f.maxKm} onChange={(v) => set("notifyKm", v)} width={120} /> km
          </label>
        )}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <button className="primary" disabled={save.isPending}>{gear ? "Guardar" : "Añadir"}</button>
          {gear && (
            <button type="button" disabled={retire.isPending} onClick={() => retire.mutate(!gear.retiredAt)}>
              {gear.retiredAt ? "Volver a usar" : `Retirar ${label}`}
            </button>
          )}
          {gear && (
            <button
              type="button"
              className="danger"
              disabled={remove.isPending}
              onClick={() => confirm(`¿Eliminar ${gear.label}? Se quita de sus ${gear.activityCount} actividades. Para conservarlo, mejor retíralo.`) && remove.mutate()}
            >
              Eliminar
            </button>
          )}
        </div>
        <ErrorText error={save.error ?? retire.error ?? remove.error} />
      </form>
      {gear && !gear.retiredAt && <Backfill gear={gear} />}
    </Modal>
  );
}

/** Poner la pieza en actividades ya hechas de su deporte desde una fecha (primero se cuentan). */
function Backfill({ gear }: { gear: Gear }) {
  const qc = useQueryClient();
  const [from, setFrom] = useState(gear.purchasedOn ?? new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10));
  const preview = useMutation({ mutationFn: () => api.gear.backfill(gear.id, { from, dryRun: true }) });
  const apply = useMutation({
    mutationFn: () => api.gear.backfill(gear.id, { from }),
    onSuccess: () => {
      preview.reset();
      void qc.invalidateQueries({ queryKey: ["gear"] });
      void qc.invalidateQueries({ queryKey: ["activity-gear"] });
    },
  });
  const sports = gear.defaultSport ? SPORT_LABELS[gear.defaultSport].toLowerCase() : GEAR_SPORTS[gear.kind].map((s) => SPORT_LABELS[s].toLowerCase()).join(", ");
  return (
    <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--border)", marginTop: 14, paddingTop: 12 }}>
      <strong>Añadir a actividades anteriores</strong>
      <span className="muted small">
        Se pone en las actividades de {sports} desde esa fecha que aún no llevan {gear.kind === "shoes" ? "zapatillas" : "dos neumáticos"}, y suma sus km.
      </span>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <input type="date" value={from} onChange={(e) => (setFrom(e.target.value), preview.reset(), apply.reset())} />
        <button type="button" disabled={!from || preview.isPending} onClick={() => preview.mutate()}>Ver cuántas</button>
        {preview.data && preview.data.activities > 0 && (
          <button type="button" className="primary" disabled={apply.isPending} onClick={() => apply.mutate()}>
            Añadir a {preview.data.activities} ({preview.data.km.toLocaleString("es-ES")} km)
          </button>
        )}
      </div>
      {preview.data && preview.data.activities === 0 && <span className="muted small">No hay actividades sin {gear.kind === "shoes" ? "zapatillas" : "neumáticos"} desde esa fecha.</span>}
      {apply.data && (
        <span className="small" style={{ color: "var(--ok)" }}>
          Añadida a {apply.data.activities} actividades: ahora lleva {Math.round(apply.data.gear.totalKm).toLocaleString("es-ES")} km.
        </span>
      )}
      <ErrorText error={preview.error ?? apply.error} />
    </div>
  );
}

/** Material de una actividad (carrera/caminar/senderismo: zapatillas; bici/BTT: neumáticos). */
export function ActivityGearCard({ activity: a }: { activity: Activity }) {
  const activityId = a.id;
  const qc = useQueryClient();
  const bike = thresholdFamily(a.sport) === "bike";
  const kind = isVirtualRide(a) ? null : gearKindFor(a.sport);
  const all = useQuery({ queryKey: ["gear"], queryFn: api.gear.list, enabled: !!kind });
  const mine = useQuery({ queryKey: ["activity-gear", activityId], queryFn: () => api.activities.gear(activityId), enabled: !!kind });
  const set = useMutation({
    mutationFn: (ids: string[]) => api.activities.setGear(activityId, ids),
    onSuccess: (r) => (qc.setQueryData(["activity-gear", activityId], r), void qc.invalidateQueries({ queryKey: ["gear"] })),
  });
  const invalidate = useInvalidateDone();
  const where = useMutation({
    mutationFn: (virtual: boolean) => api.activities.update(activityId, { virtual }),
    onSuccess: () => {
      invalidate();
      // Los neumáticos se ponen o se quitan solos.
      for (const k of ["activity-gear", "gear"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const whereTabs = bike && (
    <>
      <div className="tabs" role="group" aria-label="Tipo de ciclismo" style={{ alignSelf: "flex-start" }}>
        {([[false, "Calle"], [true, "Virtual"]] as const).map(([v, label]) => (
          <button key={label} type="button" aria-pressed={!!a.virtual === v} className={!!a.virtual === v ? "active" : ""} disabled={where.isPending} onClick={() => !!a.virtual !== v && where.mutate(v)}>
            {label}
          </button>
        ))}
      </div>
      <ErrorText error={where.error} />
    </>
  );
  if (bike && !kind) {
    return (
      <div className="card stack" style={{ gap: 8 }}>
        <strong>Ciclismo</strong>
        {whereTabs}
        <span className="muted small">En rodillo: no suma km a los neumáticos.</span>
      </div>
    );
  }
  if (!kind || !all.data || !mine.data) return null;
  const chosen = mine.data.map((g) => g.id);
  // Lo que se puede elegir: lo de su tipo en uso, más lo ya puesto aunque esté retirado.
  const options = all.data.filter((g) => g.kind === kind && (!g.retiredAt || chosen.includes(g.id)));
  return (
    <div className="card stack" style={{ gap: 8 }}>
      {bike && <strong>Ciclismo</strong>}
      {whereTabs}
      {bike ? <span className="muted small">Neumáticos</span> : <strong>Zapatillas</strong>}
      {options.length === 0 ? (
        <span className="muted small">
          No tienes {kind === "shoes" ? "zapatillas" : "neumáticos"} dados de alta: añádelos en Configuración › Material.
        </span>
      ) : kind === "shoes" ? (
        <select value={chosen[0] ?? ""} disabled={set.isPending} onChange={(e) => set.mutate(e.target.value ? [e.target.value] : [])}>
          <option value="">Sin zapatillas</option>
          {options.map((g) => (
            <option key={g.id} value={g.id}>{g.label} · {Math.round(g.totalKm)} km</option>
          ))}
        </select>
      ) : (
        options.map((g) => (
          <label key={g.id} className="row small" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={chosen.includes(g.id)}
              disabled={set.isPending || (!chosen.includes(g.id) && chosen.length >= 2)}
              onChange={(e) => set.mutate(e.target.checked ? [...chosen, g.id] : chosen.filter((x) => x !== g.id))}
            />
            {g.label} · {Math.round(g.totalKm)} km
          </label>
        ))
      )}
      {mine.data.map((g) => (
        <div key={g.id} className="stack" style={{ gap: 2 }}>
          {mine.data.length > 1 && <span className="small">{g.label}</span>}
          <GearBar g={g} />
        </div>
      ))}
      <ErrorText error={set.error} />
    </div>
  );
}
