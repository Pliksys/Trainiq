import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  SPORT_LABELS,
  THRESHOLD_FORMULAS,
  ZONE_ADDABLE,
  ZONE_COLORS,
  formatPace,
  isAutoZoneSet,
  newZoneSet,
  thresholdFamily,
  withZoneMethod,
  zoneDraft,
  zoneDraftPatch,
  zoneModelsFor,
  zoneSetView,
  type AnyZoneSet,
  type ComputedZone,
  type Sport,
  type ThresholdFormula,
  type ZoneBand,
  type ZoneDraft,
  type ZoneKind,
  type ZoneSport,
} from "@trainiq/core";
import type { User } from "@trainiq/client";
import { useState, type CSSProperties, type ReactNode } from "react";
import { api } from "../api";
import { DurationInput, NumberInput, PaceInput } from "./inputs";
import { ListGroup, ListRow } from "./List";
import { ErrorText, Field, SportDot } from "./ui";
import { Icon } from "./Icon";

type Base = Pick<User, "ftp" | "lthr" | "maxHr" | "restHr" | "thresholdPace" | "css" | "weightKg">;
type Draft = ZoneDraft<Base>;

/** Tipos de zona con el color y el icono de la app (y de TrainingPeaks). */
const KINDS: { kind: ZoneKind; label: string; color: string; icon: ReactNode; hint: string }[] = [
  {
    kind: "hr",
    label: "Frecuencia cardíaca",
    color: "#db2777",
    icon: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
    hint: "«Por defecto» vale para todos los deportes; añade una disciplina si tu FC umbral cambia (en bici suele ser 5-10 lpm más baja que corriendo).",
  },
  {
    kind: "power",
    label: "Potencia",
    color: "#9333ea",
    icon: <path d="M13 3 5 14h6l-1 7 8-11h-6z" />,
    hint: "«Por defecto» es el FTP de ciclismo. Para correr con potencia (Stryd) añade Carrera con tu CP: el TSS y los entrenos de carrera en vatios usan ese valor.",
  },
  {
    kind: "pace",
    label: "Velocidad/ritmo",
    color: "#2563eb",
    icon: <><circle cx="12" cy="13" r="8" /><path d="M12 13l4-3" /></>,
    hint: "«Por defecto» es el ritmo umbral de carrera (/km). La natación usa la CSS (/100 m).",
  },
];

const draftFrom = (u: User): Draft =>
  zoneDraft({ ftp: u.ftp, lthr: u.lthr, maxHr: u.maxHr, restHr: u.restHr, thresholdPace: u.thresholdPace, css: u.css, weightKg: u.weightKg }, u.zones);
const toPatch = (d: Draft) => zoneDraftPatch(d);
const setTitle = (sport: string) => (sport === "default" ? "Por defecto" : SPORT_LABELS[sport as Sport]);

function KindIcon({ kind }: { kind: ZoneKind }) {
  const k = KINDS.find((x) => x.kind === kind)!;
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={k.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {k.icon}
    </svg>
  );
}

/** Zonas por tipo y disciplina con su umbral, como en la app; cada fila abre el editor. */
export function ZonesOverview({ user, onOpen }: { user: User; onOpen: (kind: ZoneKind, sport: string) => void }) {
  const draft = draftFrom(user);
  return (
    <>
      {KINDS.map((k) => {
        const sets = draft.zones[k.kind] as AnyZoneSet[];
        const addable = ZONE_ADDABLE[k.kind].filter((sp) => !sets.some((s) => s.sport === sp));
        return (
          <ListGroup
            key={k.kind}
            title={<h3 className="list-title kind tinted" style={{ "--k": k.color } as CSSProperties}><KindIcon kind={k.kind} />{k.label}</h3>}
            footer={k.hint}
          >
            {sets.map((s) => (
              <ListRow
                key={s.sport}
                left={s.sport !== "default" ? <SportDot sport={s.sport as Sport} /> : undefined}
                label={setTitle(s.sport)}
                value={
                  <>
                    {isAutoZoneSet(k.kind, s.sport, user.zones, user.autoThresholds) && <span className="tag" title="Se actualiza solo en Rendimiento">auto</span>}{" "}
                    {thresholdText(k.kind, s, draft)}
                  </>
                }
                onClick={() => onOpen(k.kind, s.sport)}
              />
            ))}
            {addable.length > 0 && (
              <label className="list-row accent">
                <span className="label">Añadir disciplina</span>
                <span className="value">
                  <select value="" onChange={(e) => e.target.value && onOpen(k.kind, e.target.value)} aria-label={`Añadir disciplina a ${k.label}`} style={{ color: "var(--accent-text)" }}>
                    <option value="">Elegir…</option>
                    {addable.map((sp) => <option key={sp} value={sp}>{SPORT_LABELS[sp]}</option>)}
                  </select>
                </span>
              </label>
            )}
          </ListGroup>
        );
      })}
    </>
  );
}

/** Umbral que define las zonas de la disciplina (heredado de «por defecto» si no tiene). */
function thresholdText(kind: ZoneKind, set: AnyZoneSet, draft: Draft): string {
  const v = zoneSetView(kind, set, draft);
  if (kind === "hr") return v.lthr ? `${Math.round(v.lthr)} ppm` : v.maxHr ? `máx. ${Math.round(v.maxHr)} ppm` : "—";
  if (kind === "power") return v.threshold ? `${Math.round(v.threshold)} W` : "—";
  return v.threshold ? `${formatPace(v.threshold)} ${set.sport === "swim" ? "/100 m" : "/km"}` : "—";
}

/** Editor de una disciplina (o «por defecto»): umbral, modelo, calculadora y zonas. */
export function ZoneSetEditor({ user, kind, sport, onClose }: { user: User; kind: ZoneKind; sport: string; onClose: () => void }) {
  const qc = useQueryClient();
  const initial = () => {
    const d = draftFrom(user);
    const sets = d.zones[kind] as AnyZoneSet[];
    if (!sets.some((s) => s.sport === sport)) (d.zones[kind] as AnyZoneSet[]) = [...sets, newZoneSet(kind, sport as Sport, d)];
    return d;
  };
  const [draft, setDraft] = useState(initial);
  const [recompute, setRecompute] = useState(true);

  const isNew = !(draftFrom(user).zones[kind] as AnyZoneSet[]).some((s) => s.sport === sport);
  const sets = draft.zones[kind] as AnyZoneSet[];
  const set = sets.find((s) => s.sport === sport);
  const meta = KINDS.find((k) => k.kind === kind);
  const dirty = isNew || JSON.stringify(toPatch(draft)) !== JSON.stringify(toPatch(draftFrom(user)));

  // Un límite al revés dejaría la zona sin pulsaciones (o vatios, o ritmo) posibles.
  const upside = set?.method === "custom" ? (set.custom ?? []).find((b) => b.low != null && b.high != null && b.high <= b.low) : undefined;
  const hr = kind === "hr" && set ? zoneSetView("hr", set, draft) : null;
  const overMax = !!hr && "lthr" in hr && hr.lthr != null && hr.maxHr != null && hr.lthr >= hr.maxHr;
  const bands = set?.method === "custom" ? (set.custom ?? []) : [];
  const g = bands.findIndex((b, i) => i > 0 && b.low != null && bands[i - 1]!.high != null && b.low - bands[i - 1]!.high! > 0.0001);
  const gap = g > 0 ? [bands[g - 1]!.name, bands[g]!.name] : null;

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      const u = await api.me.update(toPatch(d));
      const r = recompute ? await api.me.recomputeTss() : null;
      return { u, r };
    },
    onSuccess: ({ u }) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "activities", "activity", "workout"]) void qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
  });
  if (!set || !meta) return <ErrorText error={new Error("Disciplina desconocida")} />;

  const put = (next: AnyZoneSet) => setDraft((d) => ({ ...d, zones: { ...d.zones, [kind]: (d.zones[kind] as AnyZoneSet[]).map((x) => (x.sport === sport ? next : x)) } }));
  const remove = () => {
    if (confirm(`¿Quitar ${setTitle(sport)}? Usará los valores por defecto.`)) save.mutate({ ...draft, zones: { ...draft.zones, [kind]: sets.filter((x) => x.sport !== sport) } });
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row">
        <button className="ghost" onClick={onClose}><Icon name="left" /> Zonas</button>
        <h2 className="row tinted" style={{ margin: 0, gap: 8, "--k": meta.color } as CSSProperties}><KindIcon kind={kind} />{meta.label}</h2>
      </div>
      <ZoneSetCard kind={kind} set={set} draft={draft} onChange={put} onBase={(b) => setDraft((d) => ({ ...d, base: { ...d.base, ...b } }))} />
      <div className="row">
        <label className="row small"><input type="checkbox" checked={recompute} onChange={(e) => setRecompute(e.target.checked)} /> Recalcular el TSS de las actividades</label>
        <div className="spacer" />
        {sport !== "default" && !isNew && <button className="ghost danger" onClick={remove} disabled={save.isPending}>Quitar disciplina</button>}
        <button className="primary" disabled={save.isPending || !dirty || !!upside || overMax} onClick={() => save.mutate(draft)}>{isNew ? "Añadir disciplina" : "Guardar"}</button>
      </div>
      {overMax && <span className="error" role="alert">La FC umbral tiene que ser menor que la FC máxima.</span>}
      {!upside && gap && <span className="muted small" role="status">Entre «{gap[0]}» y «{gap[1]}» queda un hueco sin zona: haz que una empiece donde acaba la otra.</span>}
      {upside && <span className="error" role="alert">En «{upside.name}», «Hasta» tiene que ser mayor que «Desde».</span>}
      <ErrorText error={save.error} />
    </div>
  );
}

function ZoneSetCard({
  kind,
  set,
  draft,
  onChange,
  onBase,
  onRemove,
}: {
  kind: ZoneKind;
  set: AnyZoneSet;
  draft: Draft;
  onChange: (s: AnyZoneSet) => void;
  onBase: (b: Partial<Base>) => void;
  onRemove?: () => void;
}) {
  const [calc, setCalc] = useState(false);
  const isDefault = set.sport === "default";
  const sport = set.sport as ZoneSport;
  const swim = sport === "swim";
  const s = set as AnyZoneSet & { threshold?: number | null; lthr?: number | null; maxHr?: number | null; restHr?: number | null };

  const { model, basis, zones, threshold } = zoneSetView(kind, set, draft);
  const models = zoneModelsFor(kind, sport);
  const setMethod = (method: string) => onChange(withZoneMethod(kind, set, method));

  const useFormula = (f: ThresholdFormula, v: number) => {
    const rounded = f.target === "pace" || f.target === "css" ? Math.round(v) : Math.round(v);
    if (f.target === "lthr") isDefault ? onBase({ lthr: rounded }) : onChange({ ...set, lthr: rounded } as AnyZoneSet);
    else if (f.target === "maxHr") isDefault ? onBase({ maxHr: rounded }) : onChange({ ...set, maxHr: rounded } as AnyZoneSet);
    else if (isDefault) onBase(kind === "power" ? { ftp: rounded } : { thresholdPace: rounded });
    else onChange({ ...set, threshold: rounded } as AnyZoneSet);
    setCalc(false);
  };

  const title = isDefault ? "Por defecto" : SPORT_LABELS[sport as Sport];
  const subtitle = isDefault
    ? kind === "power"
      ? "FTP de ciclismo (bici y BTT)"
      : kind === "pace"
        ? "Carrera (/km)"
        : "Todos los deportes sin disciplina propia"
    : null;

  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row">
        {!isDefault && <SportDot sport={sport as Sport} />}
        <h3 style={{ margin: 0 }}>{title}</h3>
        {subtitle && <span className="muted small">{subtitle}</span>}
        <div className="spacer" />
        <button className="ghost" onClick={() => setCalc((c) => !c)}>{calc ? "Cerrar calculadora" : "Calcular umbral"}</button>
        {onRemove && <button className="ghost danger" onClick={onRemove}>Quitar</button>}
      </div>

      <div className="row" style={{ alignItems: "flex-end" }}>
        {kind === "hr" && (
          <>
            <Field label="FC umbral (LTHR)">
              <NumberInput value={isDefault ? draft.base.lthr : s.lthr} placeholder={isDefault ? undefined : fmtOpt(draft.base.lthr)} onChange={(v) => (isDefault ? onBase({ lthr: v }) : onChange({ ...set, lthr: v } as AnyZoneSet))} />
            </Field>
            <Field label="FC máxima">
              <NumberInput value={isDefault ? draft.base.maxHr : s.maxHr} placeholder={isDefault ? undefined : fmtOpt(draft.base.maxHr)} onChange={(v) => (isDefault ? onBase({ maxHr: v }) : onChange({ ...set, maxHr: v } as AnyZoneSet))} />
            </Field>
            <Field label="FC reposo">
              <NumberInput value={isDefault ? draft.base.restHr : s.restHr} placeholder={isDefault ? undefined : fmtOpt(draft.base.restHr)} onChange={(v) => (isDefault ? onBase({ restHr: v }) : onChange({ ...set, restHr: v } as AnyZoneSet))} />
            </Field>
          </>
        )}
        {kind === "power" && (
          <Field label={sport === "run" ? "Potencia crítica (CP), W" : "FTP (W)"}>
            <NumberInput value={isDefault ? draft.base.ftp : s.threshold} onChange={(v) => (isDefault ? onBase({ ftp: v }) : onChange({ ...set, threshold: v } as AnyZoneSet))} />
          </Field>
        )}
        {kind === "pace" && (
          <Field label={swim ? "CSS (/100 m)" : "Ritmo umbral (/km)"}>
            <PaceInput value={isDefault ? draft.base.thresholdPace : s.threshold} onChange={(v) => (isDefault ? onBase({ thresholdPace: v }) : onChange({ ...set, threshold: v } as AnyZoneSet))} />
          </Field>
        )}
        <Field label="Modelo de zonas">
          <select value={set.method} onChange={(e) => setMethod(e.target.value)}>
            {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            <option value="custom">Personalizado</option>
          </select>
        </Field>
        {kind === "power" && threshold && draft.base.weightKg ? <span className="muted small">{(threshold / draft.base.weightKg).toFixed(2)} W/kg</span> : null}
      </div>
      <span className="muted small">{model ? model.description : `Zonas propias como % de ${basisLabel(basis, swim)}.`}</span>

      {calc && <ThresholdCalculator kind={kind} sport={sport} onUse={useFormula} />}

      {set.method === "custom" ? (
        <CustomZonesEditor bands={set.custom ?? []} basis={basis} zones={zones} kind={kind} swim={swim} onChange={(custom) => onChange({ ...set, custom })} />
      ) : (
        <ZonesTable zones={zones} kind={kind} swim={swim} missing={missingLabel(kind, basis, swim)} />
      )}
    </div>
  );
}

const fmtOpt = (n: number | null | undefined) => (n ? String(Math.round(n)) : undefined);

function basisLabel(basis: string, swim: boolean) {
  return basis === "lthr" ? "la FC umbral" : basis === "threshold" ? "el umbral de potencia" : swim ? "la CSS (tiempo)" : "el ritmo umbral (tiempo)";
}

function missingLabel(kind: ZoneKind, basis: string, swim: boolean) {
  if (basis === "max_hr") return "Indica la FC máxima para ver las zonas.";
  if (basis === "hrr") return "Indica la FC máxima y la de reposo para ver las zonas.";
  if (kind === "hr") return "Indica la FC umbral para ver las zonas.";
  if (kind === "power") return "Indica el umbral de potencia para ver las zonas.";
  return swim ? "Indica la CSS para ver las zonas." : "Indica el ritmo umbral para ver las zonas.";
}

function fmtValue(kind: ZoneKind, v: number, swim: boolean) {
  if (kind === "hr") return `${v}`;
  if (kind === "power") return `${v}`;
  return formatPace(v);
}

function unitLabel(kind: ZoneKind, swim: boolean) {
  return kind === "hr" ? "lpm" : kind === "power" ? "W" : swim ? "/100 m" : "/km";
}

function rangeText(kind: ZoneKind, z: ComputedZone, swim: boolean) {
  const f = (v: number) => fmtValue(kind, v, swim);
  if (z.min == null && z.max == null) return "—";
  if (z.min == null) return `< ${f(z.max!)}`;
  if (z.max == null) return `> ${f(z.min)}`;
  return `${f(z.min)} – ${f(z.max)}`;
}

function ZonesTable({ zones, kind, swim, missing }: { zones: ComputedZone[] | null; kind: ZoneKind; swim: boolean; missing: string }) {
  if (!zones) return <p className="muted small" style={{ margin: 0 }}>{missing}</p>;
  return (
    <table className="zones">
      <thead><tr><th>Zona</th><th>Rango ({unitLabel(kind, swim)})</th></tr></thead>
      <tbody>
        {zones.map((z, i) => (
          <tr key={z.name}>
            <td><span className="zone-chip" style={{ background: ZONE_COLORS[i % ZONE_COLORS.length] }} />{z.name}</td>
            <td>{rangeText(kind, z, swim)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CustomZonesEditor({
  bands,
  zones,
  kind,
  swim,
  onChange,
}: {
  bands: ZoneBand[];
  basis: string;
  zones: ComputedZone[] | null;
  kind: ZoneKind;
  swim: boolean;
  onChange: (b: ZoneBand[]) => void;
}) {
  const set = (i: number, p: Partial<ZoneBand>) => onChange(bands.map((b, j) => (j === i ? { ...b, ...p } : b)));
  const pct = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 10);
  return (
    <table className="zones zones-edit">
      <thead>
        <tr><th>Zona</th><th>Desde %</th><th>Hasta %</th><th>Rango ({unitLabel(kind, swim)})</th><th /></tr>
      </thead>
      <tbody>
        {bands.map((b, i) => (
          <tr key={i}>
            <td>
              <span className="zone-chip" style={{ background: ZONE_COLORS[i % ZONE_COLORS.length] }} />
              <input value={b.name} style={{ width: 170 }} onChange={(e) => set(i, { name: e.target.value })} aria-label="Nombre de la zona" />
            </td>
            <td><NumberInput width={84} step={0.5} value={pct(b.low)} placeholder="abierto" onChange={(v) => set(i, { low: v == null ? null : v / 100 })} /></td>
            <td><NumberInput width={84} step={0.5} value={pct(b.high)} placeholder="abierto" onChange={(v) => set(i, { high: v == null ? null : v / 100 })} /></td>
            <td className="muted zones-range">{zones?.[i] ? rangeText(kind, zones[i]!, swim) : "—"}</td>
            <td><button className="ghost danger" disabled={bands.length <= 1} onClick={() => onChange(bands.filter((_, j) => j !== i))} title="Quitar zona"><Icon name="x" /></button></td>
          </tr>
        ))}
        {bands.length < 10 && (
          <tr>
            <td colSpan={5}>
              <button className="ghost" onClick={() => onChange([...bands, { name: `Z${bands.length + 1}`, low: bands.at(-1)?.high ?? null, high: null }])}>+ Añadir zona</button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function ThresholdCalculator({ kind, sport, onUse }: { kind: ZoneKind; sport: ZoneSport; onUse: (f: ThresholdFormula, v: number) => void }) {
  const runLike = sport !== "default" && thresholdFamily(sport) === "run";
  const formulas = THRESHOLD_FORMULAS.filter((f) => {
    if (f.kind !== kind) return false;
    if (kind === "pace") return sport === "swim" ? f.target === "css" : f.target === "pace";
    return true;
  }).sort((a, b) => (runLike && kind === "power" ? Number(b.id.startsWith("stryd")) - Number(a.id.startsWith("stryd")) : 0));
  const [id, setId] = useState(formulas[0]?.id ?? "");
  const [values, setValues] = useState<Record<string, number | null>>({});
  const f = formulas.find((x) => x.id === id);
  if (!f) return null;
  const complete = f.inputs.every((i) => values[i.key] != null);
  const result = complete ? f.compute(values as Record<string, number>) : null;
  const shown =
    result == null ? "—" : f.target === "pace" ? `${formatPace(result)} /km` : f.target === "css" ? `${formatPace(result)} /100 m` : f.target === "power" ? `${Math.round(result)} W` : `${Math.round(result)} lpm`;

  return (
    <div className="calc stack" style={{ gap: 8 }}>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <Field label="Fórmula">
          <select value={id} onChange={(e) => { setId(e.target.value); setValues({}); }}>
            {formulas.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </Field>
        {f.inputs.map((i) => (
          <Field key={`${f.id}-${i.key}`} label={`${i.label}${i.unit === "s" ? " (mm:ss)" : i.unit === "s/km" ? " (/km)" : ` (${i.unit === "bpm" ? "lpm" : i.unit})`}`}>
            {i.unit === "s" ? (
              <DurationInput value={values[i.key]} onChange={(v) => setValues((x) => ({ ...x, [i.key]: v }))} />
            ) : i.unit === "s/km" ? (
              <PaceInput value={values[i.key]} onChange={(v) => setValues((x) => ({ ...x, [i.key]: v }))} />
            ) : (
              <NumberInput value={values[i.key]} onChange={(v) => setValues((x) => ({ ...x, [i.key]: v }))} />
            )}
          </Field>
        ))}
        <div className="stack" style={{ gap: 2 }}>
          <span className="muted small">Resultado</span>
          <strong>{shown}</strong>
        </div>
        <button className="primary" disabled={result == null} onClick={() => result != null && onUse(f, result)}>Usar</button>
      </div>
      <span className="muted small">{f.description}</span>
    </div>
  );
}
