import {
  BUCKET_COLORS,
  DISTRIBUTION_LABELS,
  SPORT_LABELS,
  ZONE_KINDS,
  ZONE_TIME_COLORS,
  distributionLabel,
  intensityBuckets,
  pickZones,
  zoneMinutes,
  zoneSports,
  type Sport,
  type ZoneKind,
  type ZoneTimeEntry,
} from "@trainiq/core";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useColors } from "../lib/theme";
import { Segmented } from "./Segmented";
import { Card, Row, SportDot, T } from "./ui";

const SHORT: Record<ZoneKind, string> = { hr: "FC", power: "W", pace: "Ritmo" };
const total = (z: { seconds: number }[]) => z.reduce((s, x) => s + x.seconds, 0);
const pctOf = (x: number, t: number) => (t > 0 ? Math.round((x / t) * 100) : 0);

/** Tarjeta «Tiempo en zonas» de la semana: tres bloques y cada zona, hecho frente a planificado. */
export function ZoneWeekCard({ entries }: { entries: ZoneTimeEntry[] }) {
  const c = useColors();
  const kinds = ZONE_KINDS.filter((k) => entries.some((e) => e.kind === k && total(e.zones) > 0));
  const [kindSel, setKind] = useState<ZoneKind>("hr");
  const [sport, setSport] = useState<Sport | null>(null);
  const kind = kinds.includes(kindSel) ? kindSel : kinds[0];
  if (!kind) return null;
  const sports = zoneSports(entries, kind);
  const filter = sport && sports.includes(sport) ? [sport] : null;
  const actual = pickZones(entries, kind, "actual", filter);
  const planned = pickZones(entries, kind, "planned", filter);
  const n = Math.max(actual.length, planned.length);
  const max = Math.max(1, ...Array.from({ length: n }, (_, i) => Math.max(actual[i]?.seconds ?? 0, planned[i]?.seconds ?? 0)));
  const ta = total(actual);
  const tp = total(planned);
  const ba = intensityBuckets(actual);
  const bp = intensityBuckets(planned);
  const label = distributionLabel(ba);
  const midUp = ta && tp && pctOf(ba.mid, ta) - pctOf(bp.mid, tp) >= 5;
  const chip = (on: boolean) => ({ flexDirection: "row" as const, alignItems: "center" as const, gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? `${c.accent}22` : "transparent" });

  return (
    <Card>
      <Row>
        <T bold style={{ flex: 1 }}>Tiempo en zonas</T>
        {kinds.length > 1 && (
          <View style={{ width: kinds.length * 70 }}>
            <Segmented value={kind} onChange={setKind} options={kinds.map((k) => [k, SHORT[k]])} />
          </View>
        )}
      </Row>
      {ta > 0 && (
        <>
          <View style={{ flexDirection: "row", height: 18, borderRadius: 6, overflow: "hidden", marginTop: 10, backgroundColor: c.panel2 }}>
            {(["low", "mid", "high"] as const).map((b) => <View key={b} style={{ width: `${pctOf(ba[b], ta)}%`, backgroundColor: BUCKET_COLORS[b] }} />)}
          </View>
          <Row style={{ marginTop: 4 }}>
            <T small style={{ flex: 1 }}>Baja <T small bold>{pctOf(ba.low, ta)} %</T></T>
            <T small style={{ flex: 1, textAlign: "center", color: midUp ? c.warn : undefined }}>Media <T small bold style={{ color: midUp ? c.warn : undefined }}>{pctOf(ba.mid, ta)} %</T></T>
            <T small style={{ flex: 1, textAlign: "right" }}>Alta <T small bold>{pctOf(ba.high, ta)} %</T></T>
          </Row>
        </>
      )}
      <View style={{ marginTop: 8, gap: 7 }}>
        {Array.from({ length: n }, (_, i) => {
          const z = ZONE_TIME_COLORS[i % ZONE_TIME_COLORS.length]!;
          return (
            <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: z }} />
              <T small style={{ width: 26 }}>{`Z${i + 1}`}</T>
              <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: c.panel2, overflow: "hidden" }}>
                {tp > 0 && <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${((planned[i]?.seconds ?? 0) / max) * 100}%`, backgroundColor: z, opacity: 0.3, borderRadius: 5 }} />}
                <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${((actual[i]?.seconds ?? 0) / max) * 100}%`, backgroundColor: z, borderRadius: 5 }} />
              </View>
              <T small style={{ width: 44, textAlign: "right", fontVariant: ["tabular-nums"] }}>{zoneMinutes(actual[i]?.seconds ?? 0)}</T>
            </View>
          );
        })}
      </View>
      <T muted small style={{ marginTop: 8 }}>
        {label ? `${DISTRIBUTION_LABELS[label]}. ` : ""}
        {midUp ? "Más Z3 de lo planificado. " : ""}
        Hecho {zoneMinutes(ta)}{tp > 0 ? ` · planificado ${zoneMinutes(tp)} (barra clara)` : ""}
      </T>
      {sports.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 10 }}>
          <Pressable onPress={() => setSport(null)} style={chip(!filter)}><T small bold={!filter}>Todos</T></Pressable>
          {sports.map((s) => (
            <Pressable key={s} onPress={() => setSport(s)} style={chip(filter?.[0] === s)}><SportDot sport={s} size={8} /><T small bold={filter?.[0] === s}>{SPORT_LABELS[s]}</T></Pressable>
          ))}
        </ScrollView>
      )}
    </Card>
  );
}
