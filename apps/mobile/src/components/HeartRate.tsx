import type { Streams } from "@trainiq/client";
import { ZONE_TIME_COLORS, actualTimeInZones, formatDuration, hrSummary, hrZoneAt, hrZones, type AthleteThresholds, type ComputedZone, type Sport, type StrengthResult } from "@trainiq/core";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path, Rect, Text as SvgText } from "react-native-svg";
import type { HeartStatus, useHeartRate } from "../lib/heartRate";
import { useColors } from "../lib/theme";
import { Icon } from "./Icon";
import { Card, Row, T } from "./ui";

/** Pulsómetro en pantalla: corazón, pulso en directo con sus zonas y el pulso de una sesión hecha. */

type Hr = ReturnType<typeof useHeartRate>;

const zoneColor = (i: number) => ZONE_TIME_COLORS[i % ZONE_TIME_COLORS.length]!;
/** Texto sobre el color de una zona: los últimos (violetas) son oscuros. */
const onZone = (i: number) => (i >= 6 ? "#ffffff" : "#0b1424");
/** «Z2 Aeróbico» → «Z2» y «Aeróbico»; una zona a medida con otro nombre se numera. */
function zoneParts(name: string, i: number): [string, string] {
  const m = /^(Z\d+[a-z]?)\s*(.*)$/i.exec(name);
  return m ? [m[1]!, m[2]!] : [`Z${i + 1}`, name];
}

function useReduceMotion() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setOn);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setOn);
    return () => sub.remove();
  }, []);
  return on;
}

/** Contorno que parpadea mientras busca; rojo, relleno y latiendo con pulso; tachado si se cortó. */
export function Heart({ status, size = 22 }: { status: HeartStatus; size?: number }) {
  const c = useColors();
  const still = useReduceMotion();
  const v = useRef(new Animated.Value(0)).current;
  const moving = !still && (status === "find" || status === "on");
  useEffect(() => {
    v.setValue(0);
    if (!moving) return;
    const to = (toValue: number, duration: number) => Animated.timing(v, { toValue, duration, useNativeDriver: true });
    const loop = Animated.loop(status === "on" ? Animated.sequence([to(1, 140), to(0, 260), Animated.delay(500)]) : Animated.sequence([to(1, 650), to(0, 650)]));
    loop.start();
    return () => loop.stop();
  }, [v, moving, status]);
  const style =
    status === "on"
      ? { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.16] }) }] }
      : { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.25] }) };
  return (
    <Animated.View style={style}>
      {status === "on" ? (
        <Icon name="heart.fill" glyph="♥" color={c.heart} size={size} />
      ) : status === "lost" ? (
        <Icon name="heart.slash" glyph="♡" color={c.warn} size={size} />
      ) : (
        <Icon name="heart" glyph="♡" color={c.muted} size={size} />
      )}
    </Animated.View>
  );
}

const STATUS_TEXT: Record<HeartStatus, string> = {
  none: "Añadir un pulsómetro",
  idle: "Pulsómetro sin conectar",
  find: "Buscando el pulsómetro",
  on: "Pulsómetro conectado",
  lost: "Pulsómetro sin señal",
};
export const openDevices = () => router.push("/dispositivos");

/** Corazón de la cabecera, con el pulso al lado cuando lo hay. Tocarlo abre Dispositivos. */
export function HeartButton({ hr }: { hr: Hr }) {
  return (
    <Pressable onPress={openDevices} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${STATUS_TEXT[hr.status]}${hr.bpm ? `, ${hr.bpm} pulsaciones` : ""}`} style={styles.heartBtn}>
      <Heart status={hr.status} />
      {hr.bpm != null && <T style={styles.heartBpm}>{hr.bpm}</T>}
    </Pressable>
  );
}

/** Tarjeta de antes de empezar: qué pulsómetro y si ya está. */
export function DeviceCard({ hr }: { hr: Hr }) {
  const c = useColors();
  if (!hr.device) return null;
  const text = hr.error ?? { none: "", idle: "Sin conectar", find: "Buscando… ¿lo llevas puesto?", on: "Conectado", lost: "Sin señal. Reintentando…" }[hr.status];
  return (
    <Card onPress={openDevices}>
      <Row style={{ gap: 12 }}>
        <Heart status={hr.status} size={26} />
        <View style={{ flex: 1 }}>
          <T bold>{hr.device.name}</T>
          <T small style={{ color: hr.status === "on" ? c.ok : hr.error || hr.status === "lost" ? c.warn : c.muted }}>{text}</T>
        </View>
        {hr.bpm != null && <T style={styles.cardBpm}>{hr.bpm} <T muted small>ppm</T></T>}
      </Row>
    </Card>
  );
}

function ZoneChip({ zones, bpm, short }: { zones: ComputedZone[]; bpm: number; short?: boolean }) {
  const z = hrZoneAt(zones, bpm);
  if (!z) return null;
  const [code, name] = zoneParts(z.name, z.index);
  return (
    <View style={[styles.chip, { backgroundColor: zoneColor(z.index) }]}>
      <T small numberOfLines={1} style={{ color: onZone(z.index), fontWeight: "700" }}>{short || !name ? code : `${code} · ${name}`}</T>
    </View>
  );
}

/** Una pieza por zona, la actual encendida y el marcador donde cae el pulso. */
function ZoneBar({ zones, bpm }: { zones: ComputedZone[]; bpm: number | null }) {
  const c = useColors();
  const z = bpm != null ? hrZoneAt(zones, bpm) : null;
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", gap: 3 }}>
        {zones.map((_, i) => (
          <View key={i} style={{ flex: 1, height: 8, borderRadius: 3, backgroundColor: zoneColor(i), opacity: z?.index === i ? 1 : 0.3 }} />
        ))}
        {z && <View style={[styles.marker, { left: `${((z.index + Math.min(0.95, Math.max(0.05, z.fraction))) / zones.length) * 100}%`, backgroundColor: c.text, borderColor: c.panel }]} />}
      </View>
      <View style={{ flexDirection: "row", gap: 3 }}>
        {zones.map((x, i) => (
          <T key={i} numberOfLines={1} style={{ flex: 1, textAlign: "center", fontSize: 11, color: z?.index === i ? c.text : c.muted, fontWeight: z?.index === i ? "700" : "400" }}>
            {zoneParts(x.name, i)[0]}
          </T>
        ))}
      </View>
    </View>
  );
}

/** Pulso en la cabecera del entreno: cifra, zona y barra; o el aviso si se pierde la señal. */
export function HrPanel({ hr, zones }: { hr: Hr; zones: ComputedZone[] | null }) {
  const c = useColors();
  if (!hr.device || hr.status === "idle") return null;
  const lost = hr.status === "lost" || (hr.status === "find" && !!hr.error);
  return (
    <Pressable onPress={openDevices} style={[styles.panel, { borderTopColor: c.border }]}>
      {lost ? (
        <View style={[styles.lost, { backgroundColor: c.warnBg, borderColor: c.warnBorder }]}>
          <Heart status="lost" />
          <T small style={{ flex: 1, color: c.warnInk }}>
            {hr.error ?? `Sin señal del pulsómetro desde hace ${hr.lostS < 60 ? `${hr.lostS} s` : `${Math.floor(hr.lostS / 60)} min`}. Reintentando…`}
          </T>
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
            <Heart status={hr.status} size={25} />
            {hr.bpm != null ? (
              <>
                <T style={styles.bpm}>{hr.bpm}</T>
                <T small muted style={{ flex: 1 }}>ppm</T>
                {zones && <ZoneChip zones={zones} bpm={hr.bpm} />}
              </>
            ) : (
              <T muted style={{ flex: 1 }}>Buscando el pulsómetro…</T>
            )}
          </View>
          {zones ? <ZoneBar zones={zones} bpm={hr.bpm} /> : <T small muted>Pon tu FC umbral en Configuración › Zonas para ver en qué zona estás.</T>}
        </>
      )}
    </Pressable>
  );
}

/** Lo mismo en una línea, para la cabecera fina: corazón, pulso y zona. */
export function HrInline({ hr, zones }: { hr: Hr; zones: ComputedZone[] | null }) {
  if (!hr.device || hr.status === "idle") return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Heart status={hr.status} size={18} />
      {hr.bpm != null && <T style={{ fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{hr.bpm}</T>}
      {hr.bpm != null && zones && <ZoneChip zones={zones} bpm={hr.bpm} short />}
    </View>
  );
}

// ── Sesión hecha ────────────────────────────────────────────────────────────────────

const H = 120;
const LEFT = 30;

/** Pulso de una sesión de fuerza: media y máxima, gráfica sobre las zonas con cada serie marcada y tiempo en zonas. */
export function SessionHr({ streams, result, sport, athlete, avg, max }: {
  streams: Streams;
  result?: StrengthResult | null;
  sport: Sport;
  athlete?: AthleteThresholds;
  avg?: number | null;
  max?: number | null;
}) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const hr = streams.hr ?? [];
  const sum = hrSummary(hr);
  if (!sum) return null;
  const zones = athlete ? hrZones(sport, athlete) : null;
  const time = athlete ? actualTimeInZones("hr", streams.t, hr, sport, athlete) : null;
  const vals = hr.filter((v): v is number => !!v);
  const lo = Math.max(30, vals.reduce((a, b) => Math.min(a, b)) - 6);
  const hi = Math.max(lo + 20, max ?? 0, sum.max) + 6;
  const end = Math.max(1, streams.t[streams.t.length - 1] ?? 1);
  const w = Math.max(0, width - LEFT);
  const x = (t: number) => LEFT + (Math.min(t, end) / end) * w;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  let d = "";
  let pen = false;
  hr.forEach((v, i) => {
    if (!v) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(streams.t[i]!).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  const marks = (result?.sets ?? []).flatMap((s) => (s.done && s.atS != null ? [s.atS] : []));
  // Límites de zona que caben, sin pisarse.
  const ticks = (zones ?? []).flatMap((z) => (z.min != null && z.min > lo && y(z.min) >= 8 ? [z.min] : [])).filter((v, i, all) => !i || y(all[i - 1]!) - y(v) >= 12);
  const most = Math.max(1, ...(time?.zones.map((z) => z.seconds) ?? []));
  return (
    <>
      <Card title="Pulso">
        <Row style={{ gap: 24 }}>
          <T style={styles.kpi}>{Math.round(avg ?? sum.avg)} <T muted small>ppm de media</T></T>
          <T style={styles.kpi}>{Math.round(max ?? sum.max)} <T muted small>máxima</T></T>
        </Row>
        <View style={{ height: H + 12 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {w > 0 && (
            <Svg width={width} height={H + 12}>
              {(zones ?? []).map((z, i) => {
                const top = Math.min(hi, zones![i + 1]?.min ?? hi);
                const bottom = Math.max(lo, i ? (z.min ?? lo) : lo);
                return top > bottom ? <Rect key={i} x={LEFT} width={w} y={y(top)} height={y(bottom) - y(top)} fill={zoneColor(i)} opacity={0.14} /> : null;
              })}
              {ticks.map((v) => (
                <SvgText key={v} x={LEFT - 5} y={y(v) + 4} textAnchor="end" fontSize={11} fill={c.muted}>{v}</SvgText>
              ))}
              <Path d={d} stroke={c.heart} strokeWidth={1.6} fill="none" strokeLinejoin="round" />
              {marks.map((t, i) => <Rect key={i} x={x(t) - 2} width={4} y={H + 4} height={7} rx={2} fill={SETS} />)}
            </Svg>
          )}
        </View>
        <Row style={{ justifyContent: "space-between", paddingLeft: LEFT }}>
          <T muted small>0:00</T>
          {marks.length > 0 && (
            <Row style={{ gap: 6 }}>
              <View style={{ width: 4, height: 8, borderRadius: 2, backgroundColor: SETS }} />
              <T muted small>Fin de cada serie</T>
            </Row>
          )}
          <T muted small>{formatDuration(Math.round(end))}</T>
        </Row>
      </Card>
      {time && (
        <Card title="Tiempo en zonas">
          {time.zones.map((z, i) => (
            <Row key={i} style={{ gap: 9 }}>
              <T small style={{ width: 32 }}>{zoneParts(z.name, i)[0]}</T>
              <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: c.panel2, overflow: "hidden" }}>
                <View style={{ width: `${(z.seconds / most) * 100}%`, height: 10, borderRadius: 5, backgroundColor: zoneColor(i) }} />
              </View>
              <T small style={{ width: 52, textAlign: "right", fontVariant: ["tabular-nums"] }}>{formatDuration(Math.round(z.seconds))}</T>
            </Row>
          ))}
        </Card>
      )}
    </>
  );
}

/** Violeta de fuerza. */
const SETS = "#a855f7";

const styles = StyleSheet.create({
  heartBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 6, minHeight: 32 },
  heartBpm: { fontWeight: "700", fontVariant: ["tabular-nums"] },
  cardBpm: { fontSize: 22, fontWeight: "800", fontVariant: ["tabular-nums"] },
  chip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2, flexShrink: 1 },
  marker: { position: "absolute", top: -5, width: 6, height: 18, marginLeft: -3, borderRadius: 3, borderWidth: 1 },
  panel: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4, paddingTop: 10, gap: 10 },
  bpm: { fontSize: 27, fontWeight: "800", fontVariant: ["tabular-nums"] },
  lost: { flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9 },
  kpi: { fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
