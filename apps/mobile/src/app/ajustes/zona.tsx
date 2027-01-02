import type { User } from "@trainiq/client";
import { SceneScreen } from "../../components/home/Terrain";
import {
  ZONE_COLORS,
  formatPace,
  newZoneSet,
  parsePace,
  withZoneMethod,
  zoneDraftPatch,
  zoneModelsFor,
  zoneSetView,
  type AnyZoneSet,
  type ComputedZone,
  type EditableZoneSet,
  type Sport,
  type ZoneKind,
  type ZoneSport,
} from "@trainiq/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, View } from "react-native";
import { pickFrom } from "../../components/fields";
import { ListInput, ListRow, ListSection, ListSwitch } from "../../components/list";
import { Button, ErrorText, Loading, T } from "../../components/ui";
import { api } from "../../lib/api";
import { parseNum, useProfile } from "../../lib/profile";
import { ZONE_KINDS, draftOf, zoneSetTitle, type ProfileBase } from "../../lib/zones";

/** Umbral, modelo y zonas de una disciplina (o «por defecto») de un tipo de zona. */
export default function Zona() {
  const { kind, sport } = useLocalSearchParams<{ kind: ZoneKind; sport: string }>();
  const { me } = useProfile();
  if (me.isPending) return <Loading />;
  if (!me.data) return <SceneScreen><ErrorText error={me.error} /></SceneScreen>;
  return <Editor user={me.data} kind={kind} sport={sport} />;
}

function Editor({ user, kind, sport }: { user: User; kind: ZoneKind; sport: string }) {
  const qc = useQueryClient();
  const initial = () => {
    const d = draftOf(user);
    const sets = d.zones[kind] as AnyZoneSet[];
    if (!sets.some((s) => s.sport === sport)) (d.zones[kind] as AnyZoneSet[]) = [...sets, newZoneSet(kind, sport as Sport, d)];
    return d;
  };
  const [draft, setDraft] = useState(initial);
  const [recompute, setRecompute] = useState(true);
  useEffect(() => setDraft(initial()), [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const isNew = !(draftOf(user).zones[kind] as AnyZoneSet[]).some((s) => s.sport === sport);
  const isDefault = sport === "default";
  const sets = draft.zones[kind] as AnyZoneSet[];
  const set = sets.find((s) => s.sport === sport)!;
  const s = set as EditableZoneSet;
  const view = zoneSetView(kind, set, draft);
  const meta = ZONE_KINDS.find((k) => k.kind === kind)!;
  const swim = sport === "swim";

  const put = (next: AnyZoneSet) => setDraft((d) => ({ ...d, zones: { ...d.zones, [kind]: (d.zones[kind] as AnyZoneSet[]).map((x) => (x.sport === sport ? next : x)) } }));
  const putBase = (b: Partial<ProfileBase>) => setDraft((d) => ({ ...d, base: { ...d.base, ...b } }));
  const dirty = isNew || JSON.stringify(zoneDraftPatch(draft)) !== JSON.stringify(zoneDraftPatch(draftOf(user)));

  const save = useMutation({
    mutationFn: async (d: typeof draft) => {
      const u = await api.me.update(zoneDraftPatch(d));
      const r = recompute ? await api.me.recomputeTss() : null;
      return { u, r };
    },
    onSuccess: ({ u, r }) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "activities", "activity", "workout"]) void qc.invalidateQueries({ queryKey: [k] });
      if (r) Alert.alert("Zonas guardadas", `${r.updated} actividades recalculadas.`);
      router.back();
    },
  });

  const remove = () =>
    Alert.alert("Quitar disciplina", `¿Quitar ${zoneSetTitle(sport)}? Usará los valores por defecto.`, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Quitar",
        style: "destructive",
        onPress: () => save.mutate({ ...draft, zones: { ...draft.zones, [kind]: sets.filter((x) => x.sport !== sport) } }),
      },
    ]);

  /** Pulsos: en «por defecto» son los del perfil; en una disciplina, propios (heredan si se dejan vacíos). */
  const hrField = (key: "lthr" | "maxHr" | "restHr", label: string) => (
    <ListInput
      label={label}
      suffix="ppm"
      keyboardType="number-pad"
      value={(isDefault ? draft.base[key] : s[key]) != null ? String(Math.round((isDefault ? draft.base[key] : s[key])!)) : ""}
      placeholder={!isDefault && draft.base[key] ? String(Math.round(draft.base[key]!)) : "—"}
      onCommit={(t) => {
        const v = parseNum(t);
        if (v === undefined) return;
        const n = v == null ? null : Math.round(v);
        if (isDefault) putBase({ [key]: n });
        else put({ ...set, [key]: n } as AnyZoneSet);
      }}
    />
  );

  const methodLabel = set.method === "custom" ? "Personalizado" : (view.model?.label ?? set.method);
  const models = zoneModelsFor(kind, sport as ZoneSport);

  return (
    <SceneScreen>
      <Stack.Screen options={{ title: `${zoneSetTitle(sport)} · ${meta.label}` }} />

      <ListSection
        title="Umbral"
        footer={
          kind === "power" && view.threshold && draft.base.weightKg
            ? `${(view.threshold / draft.base.weightKg).toFixed(2)} W/kg`
            : !isDefault
              ? "Si lo dejas vacío usa el de «Por defecto»."
              : undefined
        }
      >
        {kind === "hr" && [hrField("lthr", "FC umbral"), hrField("maxHr", "FC máxima"), hrField("restHr", "FC en reposo")]}
        {kind === "power" && (
          <ListInput
            label={sport === "run" ? "Potencia crítica (CP)" : "FTP"}
            suffix="W"
            keyboardType="number-pad"
            value={(isDefault ? draft.base.ftp : s.threshold) != null ? String(Math.round((isDefault ? draft.base.ftp : s.threshold)!)) : ""}
            placeholder={!isDefault && draft.base.ftp ? String(draft.base.ftp) : "—"}
            onCommit={(t) => {
              const v = parseNum(t);
              if (v === undefined) return;
              const n = v == null ? null : Math.round(v);
              if (isDefault) putBase({ ftp: n });
              else put({ ...set, threshold: n } as AnyZoneSet);
            }}
          />
        )}
        {kind === "pace" && (
          <ListInput
            label={swim ? "CSS" : "Ritmo umbral"}
            suffix={swim ? "/100 m" : "/km"}
            keyboardType="numbers-and-punctuation"
            value={(isDefault ? draft.base.thresholdPace : s.threshold) ? formatPace((isDefault ? draft.base.thresholdPace : s.threshold)!) : ""}
            placeholder="m:ss"
            onCommit={(t) => {
              const v = t ? parsePace(t) : null;
              if (t && v == null) return;
              if (isDefault) putBase({ thresholdPace: v });
              else put({ ...set, threshold: v } as AnyZoneSet);
            }}
          />
        )}
      </ListSection>

      <ListSection
        title="Modelo de zonas"
        footer={view.model ? view.model.description : "Zonas personalizadas: sus porcentajes se editan en la web."}
      >
        <ListRow
          label={methodLabel}
          value="Cambiar"
          onPress={() => {
            const ids = [...models.map((m) => m.id), ...(set.method === "custom" ? ["custom"] : [])];
            const labels = [...models.map((m) => m.label), ...(set.method === "custom" ? ["Personalizado"] : [])];
            pickFrom("Modelo de zonas", labels, (i) => put(withZoneMethod(kind, set, ids[i]!)));
          }}
        />
      </ListSection>

      <ListSection title="Zonas">
        {view.zones ? (
          view.zones.map((z, i) => (
            <ListRow
              key={z.name}
              left={<View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: ZONE_COLORS[i % ZONE_COLORS.length] }} />}
              label={<T style={{ fontSize: 15, flexShrink: 1 }} numberOfLines={1}>{z.name}</T>}
              value={<T muted numberOfLines={1} style={{ fontSize: 15, fontVariant: ["tabular-nums"] }}>{rangeText(kind, z, swim)}</T>}
            />
          ))
        ) : (
          <ListRow label={<T muted>{kind === "hr" ? "Indica los pulsos que pide el modelo." : "Indica el umbral para ver las zonas."}</T>} />
        )}
      </ListSection>

      <ListSection>
        <ListSwitch label="Recalcular el TSS de las actividades" value={recompute} onChange={setRecompute} />
      </ListSection>

      <ErrorText error={save.error} />
      <Button title={isNew ? "Añadir disciplina" : "Guardar"} onPress={() => save.mutate(draft)} disabled={!dirty} loading={save.isPending} />
      {!isDefault && !isNew && (
        <ListSection>
          <ListRow label="Quitar disciplina" tone="danger" onPress={remove} />
        </ListSection>
      )}
    </SceneScreen>
  );
}

function rangeText(kind: ZoneKind, z: ComputedZone, swim: boolean) {
  const f = (v: number) => (kind === "pace" ? formatPace(v) : String(v));
  const unit = kind === "hr" ? " ppm" : kind === "power" ? " W" : swim ? " /100 m" : " /km";
  if (z.min == null && z.max == null) return "—";
  if (z.min == null) return `< ${f(z.max!)}${unit}`;
  if (z.max == null) return `> ${f(z.min)}${unit}`;
  return `${f(z.min)} – ${f(z.max)}${unit}`;
}
