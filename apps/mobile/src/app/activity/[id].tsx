import type { Streams } from "@trainiq/client";
import { SPORT_LABELS } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Card, ErrorText, Loading, Row, Screen, SportLabel, Stat, T } from "../../components/ui";
import { api } from "../../lib/api";
import { capitalize, fmt, speedLabel } from "../../lib/format";
import { useColors } from "../../lib/theme";

const TSS_METHOD: Record<string, string> = {
  power: "potencia",
  pace: "ritmo",
  swim: "natación",
  heart_rate: "pulso",
  rpe: "RPE",
  estimated: "estimado",
};

export default function ActivityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["activity", id], queryFn: () => api.activities.get(id) });
  const streams = useQuery({ queryKey: ["streams", id], queryFn: () => api.activities.streams(id, 150) });

  if (q.isPending) return <Loading />;
  if (q.error) return <Screen><ErrorText error={q.error} /></Screen>;
  const a = q.data;
  const title = a.title ?? SPORT_LABELS[a.sport];

  return (
    <Screen onRefresh={q.refetch} refreshing={q.isRefetching}>
      <Stack.Screen options={{ title: SPORT_LABELS[a.sport] }} />
      <View style={{ gap: 4 }}>
        <SportLabel sport={a.sport} />
        <T style={{ fontSize: 26, fontWeight: "700" }}>{title}</T>
        <T muted>
          {capitalize(fmt.dayLong(a.date))} · {fmt.time(a.startTime)}
        </T>
      </View>

      <Card>
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label="Duración" value={fmt.dur(a.durationS)} />
          <Stat label="Distancia" value={fmt.dist(a.distanceM)} />
          <Stat label="TSS" value={fmt.tss(a.tss)} hint={a.tssMethod ? TSS_METHOD[a.tssMethod] ?? a.tssMethod : undefined} />
        </Row>
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label={a.sport === "bike" || a.sport === "mtb" ? "Velocidad" : "Ritmo"} value={speedLabel(a.sport, a.avgSpeed)} />
          <Stat label="FC media" value={a.avgHr ? Math.round(a.avgHr) : "—"} hint={a.maxHr ? `máx ${Math.round(a.maxHr)}` : undefined} />
          <Stat label="IF" value={a.intensityFactor ? a.intensityFactor.toFixed(2) : "—"} />
        </Row>
        {(a.avgPower || a.elevationGainM) && (
          <Row style={{ alignItems: "flex-start" }}>
            <Stat label="Potencia" value={a.avgPower ? `${Math.round(a.avgPower)} W` : "—"} hint={a.normalizedPower ? `NP ${Math.round(a.normalizedPower)}` : undefined} />
            <Stat label="Desnivel" value={a.elevationGainM ? `${Math.round(a.elevationGainM)} m` : "—"} />
            <Stat label="Calorías" value={a.calories ? Math.round(a.calories) : "—"} />
          </Row>
        )}
      </Card>

      {streams.data && <Profile streams={streams.data} />}

      {a.laps && a.laps.length > 1 && (
        <Card title="Vueltas">
          {a.laps.map((l, i) => (
            <Row key={i} style={{ justifyContent: "space-between" }}>
              <T muted small style={{ width: 22 }}>{i + 1}</T>
              <T small style={{ flex: 1 }}>{fmt.dur(l.durationS)}</T>
              <T small style={{ flex: 1 }}>{l.distanceM ? fmt.dist(l.distanceM) : ""}</T>
              <T small style={{ flex: 1.3 }}>{l.avgPower ? `${Math.round(l.avgPower)} W` : speedLabel(a.sport, l.avgSpeed)}</T>
              <T small style={{ width: 44, textAlign: "right" }}>{l.avgHr ? Math.round(l.avgHr) : ""}</T>
            </Row>
          ))}
        </Card>
      )}

      {(a.notes || a.rpe) && (
        <Card title="Notas">
          {a.rpe ? <T>RPE {a.rpe}</T> : null}
          {a.notes ? <T>{a.notes}</T> : null}
        </Card>
      )}
    </Screen>
  );
}

const SERIES = [
  { key: "power", label: "Potencia", color: "#a855f7" },
  { key: "hr", label: "Pulso", color: "#ef4444" },
  { key: "speed", label: "Velocidad", color: "#0ea5e9" },
  { key: "altitude", label: "Altitud", color: "#64748b" },
] as const;

/** Perfil de la actividad en barras (sin librería de gráficos nativa). */
function Profile({ streams }: { streams: Streams }) {
  const c = useColors();
  const available = SERIES.filter((s) => streams[s.key]?.some((v) => v != null));
  const [key, setKey] = useState(available[0]?.key);
  const serie = available.find((s) => s.key === key) ?? available[0];
  if (!serie) return null;
  const values = streams[serie.key]!;
  const nums = values.filter((v): v is number => v != null);
  const max = Math.max(...nums);
  const min = serie.key === "altitude" ? Math.min(...nums) : 0;
  const span = max - min || 1;

  return (
    <Card>
      <Row style={{ gap: 14 }}>
        {available.map((s) => (
          <Pressable key={s.key} onPress={() => setKey(s.key)} hitSlop={6}>
            <T small style={{ fontWeight: "600", color: s.key === serie.key ? s.color : c.muted }}>{s.label}</T>
          </Pressable>
        ))}
      </Row>
      <View style={{ height: 110, flexDirection: "row", alignItems: "flex-end", gap: 1 }}>
        {values.map((v, i) => (
          <View key={i} style={{ flex: 1, height: v == null ? 0 : `${Math.max(2, ((v - min) / span) * 100)}%`, backgroundColor: serie.color, opacity: 0.85, borderTopLeftRadius: 1, borderTopRightRadius: 1 }} />
        ))}
      </View>
      <Row style={{ justifyContent: "space-between" }}>
        <T muted small>0:00</T>
        <T muted small>
          máx {serie.key === "speed" ? `${(max * 3.6).toFixed(1)} km/h` : Math.round(max)}
        </T>
        <T muted small>{fmt.dur(streams.t[streams.t.length - 1] ?? 0)}</T>
      </Row>
    </Card>
  );
}
