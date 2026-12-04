import type { User } from "@trainiq/client";
import {
  SPORT_LABELS,
  ZONE_ADDABLE,
  ZONE_COLORS,
  formatPace,
  newZoneSet,
  parsePace,
  withZoneMethod,
  zoneDraft,
  zoneDraftPatch,
  zoneModelsFor,
  zoneSetView,
  type AnyZoneSet,
  type ComputedZone,
  type EditableZoneSet,
  type Sport,
  type ZoneDraft,
  type ZoneKind,
  type ZoneSport,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActionSheetIOS, Alert, Platform, Pressable, StyleSheet, Switch, TextInput, View } from "react-native";
import { Button, Card, ErrorText, Loading, Row, Screen, SportDot, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

type Base = Pick<User, "ftp" | "lthr" | "maxHr" | "restHr" | "thresholdPace" | "css" | "weightKg">;
type Draft = ZoneDraft<Base>;

const KINDS: { kind: ZoneKind; label: string }[] = [
  { kind: "hr", label: "FC" },
  { kind: "power", label: "Potencia" },
  { kind: "pace", label: "Ritmo" },
];

const HINTS: Record<ZoneKind, string> = {
  hr: "«Por defecto» vale para todos los deportes; añade una disciplina si tu FC umbral cambia (en bici suele ser 5-10 lpm más baja que corriendo).",
  power: "«Por defecto» es el FTP de ciclismo. Para correr con potencia añade Carrera con tu CP: el TSS y los entrenos de carrera en vatios usan ese valor.",
  pace: "«Por defecto» es el ritmo umbral de carrera (/km). La natación usa la CSS (/100 m).",
};

const draftFrom = (u: User): Draft =>
  zoneDraft({ ftp: u.ftp, lthr: u.lthr, maxHr: u.maxHr, restHr: u.restHr, thresholdPace: u.thresholdPace, css: u.css, weightKg: u.weightKg }, u.zones);

/** Elegir de una lista con la hoja de acciones de iOS. */
function pickFrom(title: string, options: string[], onPick: (i: number) => void) {
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions({ title, options: [...options, "Cancelar"], cancelButtonIndex: options.length }, (i) => {
      if (i < options.length) onPick(i);
    });
  } else {
    Alert.alert(title, undefined, [...options.slice(0, 2).map((o, i) => ({ text: o, onPress: () => onPick(i) })), { text: "Cancelar", style: "cancel" }]);
  }
}

/** Umbrales y zonas por disciplina, como en la web (sin la calculadora ni las zonas a medida). */
export default function Zonas() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  if (me.isPending) return <Loading />;
  if (!me.data) return <Screen><ErrorText error={me.error} /></Screen>;
  return <Editor user={me.data} />;
}

function Editor({ user }: { user: User }) {
  const qc = useQueryClient();
  const c = useColors();
  const [kind, setKind] = useState<ZoneKind>("power");
  const [draft, setDraft] = useState(() => draftFrom(user));
  const [recompute, setRecompute] = useState(true);
  useEffect(() => setDraft(draftFrom(user)), [user]);

  const save = useMutation({
    mutationFn: async () => {
      const u = await api.me.update(zoneDraftPatch(draft));
      const r = recompute ? await api.me.recomputeTss() : null;
      return { u, r };
    },
    onSuccess: ({ u, r }) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "activities", "activity", "workout"]) void qc.invalidateQueries({ queryKey: [k] });
      Alert.alert("Zonas guardadas", r ? `${r.updated} actividades recalculadas.` : undefined);
    },
  });

  const sets = draft.zones[kind] as AnyZoneSet[];
  const setSets = (next: AnyZoneSet[]) => setDraft((d) => ({ ...d, zones: { ...d.zones, [kind]: next } }));
  const available = ZONE_ADDABLE[kind].filter((sp) => !sets.some((s) => s.sport === sp));
  const dirty = JSON.stringify(zoneDraftPatch(draft)) !== JSON.stringify(zoneDraftPatch(draftFrom(user)));

  return (
    <Screen>
      <View style={{ flexDirection: "row", backgroundColor: c.border, borderRadius: 10, padding: 2 }}>
        {KINDS.map((k) => (
          <Pressable
            key={k.kind}
            onPress={() => setKind(k.kind)}
            style={{ flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: "center", backgroundColor: kind === k.kind ? c.panel : "transparent" }}
          >
            <T small style={{ fontWeight: kind === k.kind ? "700" : "500" }}>{k.label}</T>
          </Pressable>
        ))}
      </View>
      <T muted small>{HINTS[kind]}</T>

      {sets.map((s, i) => (
        <SetCard
          key={`${kind}-${s.sport}`}
          kind={kind}
          set={s}
          draft={draft}
          onChange={(n) => setSets(sets.map((x, j) => (j === i ? n : x)))}
          onBase={(b) => setDraft((d) => ({ ...d, base: { ...d.base, ...b } }))}
          onRemove={
            s.sport === "default"
              ? undefined
              : () =>
                  Alert.alert("Quitar disciplina", `¿Quitar ${SPORT_LABELS[s.sport as Sport]}? Usará los valores por defecto.`, [
                    { text: "Cancelar", style: "cancel" },
                    { text: "Quitar", style: "destructive", onPress: () => setSets(sets.filter((_, j) => j !== i)) },
                  ])
          }
        />
      ))}

      {available.length > 0 && (
        <Button
          title="+ Añadir disciplina"
          kind="plain"
          onPress={() => pickFrom("Añadir disciplina", available.map((sp) => SPORT_LABELS[sp]), (i) => setSets([...sets, newZoneSet(kind, available[i]!, draft)]))}
        />
      )}

      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <T style={{ flex: 1 }}>Recalcular el TSS de las actividades</T>
          <Switch value={recompute} onValueChange={setRecompute} />
        </Row>
        <ErrorText error={save.error} />
        <Button title="Guardar" onPress={() => save.mutate()} disabled={!dirty} loading={save.isPending} />
      </Card>
    </Screen>
  );
}

function SetCard(props: {
  kind: ZoneKind;
  set: AnyZoneSet;
  draft: Draft;
  onChange: (s: AnyZoneSet) => void;
  onBase: (b: Partial<Base>) => void;
  onRemove?: () => void;
}) {
  const { kind, set, draft, onChange, onBase } = props;
  const c = useColors();
  const isDefault = set.sport === "default";
  const sport = set.sport as ZoneSport;
  const swim = sport === "swim";
  const s = set as EditableZoneSet;
  const view = zoneSetView(kind, set, draft);
  const models = zoneModelsFor(kind, sport);
  const field = (key: "lthr" | "maxHr" | "restHr") => ({
    value: isDefault ? draft.base[key] : s[key],
    placeholder: isDefault ? undefined : draft.base[key] ? String(Math.round(draft.base[key]!)) : undefined,
    onChange: (v: number | null) => (isDefault ? onBase({ [key]: v }) : onChange({ ...set, [key]: v } as AnyZoneSet)),
  });

  const title = isDefault ? "Por defecto" : SPORT_LABELS[sport as Sport];
  const subtitle = isDefault ? (kind === "power" ? "FTP de ciclismo (bici y BTT)" : kind === "pace" ? "Carrera (/km)" : "Todos los deportes") : null;
  const methodLabel = set.method === "custom" ? "Personalizado" : (view.model?.label ?? set.method);

  return (
    <Card>
      <Row>
        {!isDefault && <SportDot sport={sport as Sport} />}
        <T bold style={{ fontSize: 18 }}>{title}</T>
        {subtitle && <T muted small style={{ flex: 1 }}>{subtitle}</T>}
        <View style={{ flex: subtitle ? 0 : 1 }} />
        {props.onRemove && (
          <Pressable onPress={props.onRemove} hitSlop={8}>
            <T style={{ color: c.danger }}>Quitar</T>
          </Pressable>
        )}
      </Row>

      {kind === "hr" && (
        <Row style={{ gap: 10 }}>
          <NumField label="FC umbral" {...field("lthr")} />
          <NumField label="FC máx." {...field("maxHr")} />
          <NumField label="Reposo" {...field("restHr")} />
        </Row>
      )}
      {kind === "power" && (
        <Row style={{ gap: 10, alignItems: "flex-end" }}>
          <NumField
            label={sport === "run" ? "Potencia crítica (CP), W" : "FTP (W)"}
            value={isDefault ? draft.base.ftp : s.threshold}
            onChange={(v) => (isDefault ? onBase({ ftp: v }) : onChange({ ...set, threshold: v } as AnyZoneSet))}
          />
          {view.threshold && draft.base.weightKg ? (
            <T muted style={{ flex: 1, paddingBottom: 10 }}>{(view.threshold / draft.base.weightKg).toFixed(2)} W/kg</T>
          ) : (
            <View style={{ flex: 1 }} />
          )}
        </Row>
      )}
      {kind === "pace" && (
        <Row style={{ gap: 10 }}>
          <NumField
            pace
            label={swim ? "CSS (/100 m)" : "Ritmo umbral (/km)"}
            value={isDefault ? draft.base.thresholdPace : s.threshold}
            onChange={(v) => (isDefault ? onBase({ thresholdPace: v }) : onChange({ ...set, threshold: v } as AnyZoneSet))}
          />
          <View style={{ flex: 1 }} />
        </Row>
      )}

      <Pressable
        onPress={() => {
          const ids = [...models.map((m) => m.id), ...(set.method === "custom" ? ["custom"] : [])];
          const labels = [...models.map((m) => m.label), ...(set.method === "custom" ? ["Personalizado"] : [])];
          pickFrom("Modelo de zonas", labels, (i) => onChange(withZoneMethod(kind, set, ids[i]!)));
        }}
        style={[styles.select, { borderColor: c.border }]}
      >
        <T muted small>Modelo de zonas</T>
        <Row style={{ justifyContent: "space-between" }}>
          <T style={{ flex: 1 }}>{methodLabel}</T>
          <T style={{ color: c.accent }}>Cambiar</T>
        </Row>
      </Pressable>
      <T muted small>{view.model ? view.model.description : "Zonas personalizadas: sus porcentajes se editan en la web."}</T>

      <ZonesTable kind={kind} swim={swim} zones={view.zones} />
    </Card>
  );
}

function rangeText(kind: ZoneKind, z: ComputedZone) {
  const f = (v: number) => (kind === "pace" ? formatPace(v) : String(v));
  if (z.min == null && z.max == null) return "—";
  if (z.min == null) return `< ${f(z.max!)}`;
  if (z.max == null) return `> ${f(z.min)}`;
  return `${f(z.min)} – ${f(z.max)}`;
}

function ZonesTable({ kind, swim, zones }: { kind: ZoneKind; swim: boolean; zones: ComputedZone[] | null }) {
  const c = useColors();
  if (!zones) return <T muted small>{kind === "hr" ? "Indica los pulsos que pide el modelo para ver las zonas." : "Indica el umbral para ver las zonas."}</T>;
  const unit = kind === "hr" ? "ppm" : kind === "power" ? "W" : swim ? "/100 m" : "/km";
  return (
    <View>
      {zones.map((z, i) => (
        <Row key={z.name} style={{ paddingVertical: 7, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
          <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: ZONE_COLORS[i % ZONE_COLORS.length] }} />
          <T small style={{ flex: 1 }}>{z.name}</T>
          <T small style={{ fontVariant: ["tabular-nums"] }}>
            {rangeText(kind, z)} <T muted small>{unit}</T>
          </T>
        </Row>
      ))}
    </View>
  );
}

/** Campo numérico (o de ritmo mm:ss) que aplica el valor al terminar de editar. */
function NumField(props: { label: string; value: number | null | undefined; placeholder?: string; pace?: boolean; onChange: (v: number | null) => void }) {
  const c = useColors();
  const show = (v: number | null | undefined) => (v == null ? "" : props.pace ? formatPace(v) : String(Math.round(v)));
  const [text, setText] = useState(show(props.value));
  useEffect(() => setText(show(props.value)), [props.value]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    const t = text.trim();
    if (!t) return props.onChange(null);
    const v = props.pace ? parsePace(t) : Number(t.replace(",", "."));
    if (v != null && Number.isFinite(v) && v > 0) props.onChange(props.pace ? v : Math.round(v));
    else setText(show(props.value));
  };
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <T muted small numberOfLines={1}>{props.label}</T>
      <TextInput
        value={text}
        onChangeText={setText}
        onEndEditing={commit}
        onBlur={commit}
        placeholder={props.placeholder ?? (props.pace ? "m:ss" : "—")}
        placeholderTextColor={c.muted}
        keyboardType={props.pace ? "numbers-and-punctuation" : "number-pad"}
        returnKeyType="done"
        style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.bg }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 17 },
  select: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
});
