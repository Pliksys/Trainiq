import { SPORT_LABELS, ZONE_ADDABLE, formatPace, isAutoZoneSet, zoneSetView, type AnyZoneSet, type ZoneKind } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { router } from "expo-router";
import { Icon } from "../../components/Icon";
import { pickFrom } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, Row, T } from "../../components/ui";
import { useProfile } from "../../lib/profile";
import { ZONE_KINDS, draftOf, zoneSetTitle } from "../../lib/zones";

/** Zonas por tipo (FC, potencia, ritmo) y disciplina, como TrainingPeaks; el umbral a la derecha. */
export default function Zonas() {
  const { me } = useProfile();
  if (me.isPending) return <Loading />;
  const u = me.data;
  if (!u) return <SceneScreen><ErrorText error={me.error} /></SceneScreen>;
  const draft = draftOf(u);
  const open = (kind: ZoneKind, sport: string) => router.push({ pathname: "/ajustes/zona", params: { kind, sport } });

  return (
    <SceneScreen>
      {ZONE_KINDS.map((k) => {
        const sets = draft.zones[k.kind] as AnyZoneSet[];
        const addable = ZONE_ADDABLE[k.kind].filter((sp) => !sets.some((s) => s.sport === sp));
        return (
          <ListSection
            key={k.kind}
            title={
              <Row style={{ paddingHorizontal: 16, gap: 8, paddingTop: 6 }}>
                <Icon name={k.symbol} color={k.color} glyph={k.glyph} />
                <T style={{ color: k.color, fontSize: 20, fontWeight: "600" }}>{k.label}</T>
              </Row>
            }
          >
            {sets.map((s) => (
              <ListRow key={s.sport} label={zoneSetTitle(s.sport)} value={thresholdText(k.kind, s, draft) + (isAutoZoneSet(k.kind, s.sport, u.zones, u.autoThresholds) ? " · auto" : "")} onPress={() => open(k.kind, s.sport)} />
            ))}
            {addable.length > 0 && (
              <ListRow
                label="Añadir disciplina"
                tone="accent"
                onPress={() => pickFrom("Añadir disciplina", addable.map((sp) => SPORT_LABELS[sp]), (i) => open(k.kind, addable[i]!))}
              />
            )}
          </ListSection>
        );
      })}
    </SceneScreen>
  );
}

/** Umbral que define las zonas de la disciplina (lo hereda de «por defecto» si no tiene). */
function thresholdText(kind: ZoneKind, set: AnyZoneSet, draft: ReturnType<typeof draftOf>): string {
  const v = zoneSetView(kind, set, draft);
  if (kind === "hr") return v.lthr ? `${Math.round(v.lthr)} ppm` : v.maxHr ? `máx. ${Math.round(v.maxHr)} ppm` : "—";
  if (kind === "power") return v.threshold ? `${Math.round(v.threshold)} W` : "—";
  return v.threshold ? `${formatPace(v.threshold)} ${set.sport === "swim" ? "/100 m" : "/km"}` : "—";
}
