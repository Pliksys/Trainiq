import { LOAD_BALANCE_LABELS, LOAD_STATUS_LABELS, TRAINING_STATUS_LABELS, vo2Trend, type GarminFitness, type GarminHome } from "@trainiq/core";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";
import { sportColor, useColors } from "../lib/theme";
import { Card, KV, Row, Stat, T } from "./ui";

const n0 = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const n1 = (v: number) => v.toFixed(1).replace(".", ",");

/** Barra de tramos de colores; lo que falta hasta `max` queda del color del fondo. */
function Bar({ parts, max }: { parts: { value: number; color: string; faded?: boolean }[]; max: number }) {
  const c = useColors();
  return (
    <View style={{ height: 10, borderRadius: 5, backgroundColor: c.border, overflow: "hidden", flexDirection: "row" }}>
      {parts.map((p, i) => (
        <View key={i} style={{ width: `${Math.min(100, (p.value / Math.max(1, max)) * 100)}%`, backgroundColor: p.color, opacity: p.faded ? 0.45 : 1 }} />
      ))}
    </View>
  );
}

function Key({ color, faded, children }: { color: string; faded?: boolean; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: color, opacity: faded ? 0.45 : 1 }} />
      <T muted small>{children}</T>
    </View>
  );
}

const Keys = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 3 }}>{children}</View>;

/** Tarjeta «Tu día»: kcal y su previsión, pasos y minutos de intensidad de Garmin. */
export function GarminDayCard({ day }: { day: NonNullable<GarminHome["day"]> }) {
  const c = useColors();
  const { kcal: k, steps: s, intensity: i } = day;
  const at = new Date(day.updatedAt);
  const time = day.dataUntil ?? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  const left = (k?.restLeft ?? 0) + (k?.movingLeft ?? 0);
  const active = sportColor("run");
  const rest = sportColor("other");
  return (
    <Card onPress={() => router.push(`/metrics/${day.date}`)}>
      <Row>
        <T style={{ fontSize: 13, fontWeight: "600", color: c.muted, textTransform: "uppercase" }}>Tu día</T>
        <T muted small style={{ flex: 1 }}>Garmin, hasta las {time}</T>
        <T style={{ color: c.faint, fontSize: 20 }}>›</T>
      </Row>
      {day.behind && <T small style={{ color: c.warnInk, fontWeight: "600" }}>El reloj lleva rato sin enviar datos. Abre Garmin Connect para sincronizarlo.</T>}
      {k && (
        <>
          <Row style={{ alignItems: "flex-start" }}>
            <Stat label="Kcal quemadas" value={n0(k.total)} />
            {k.forecast != null && <Stat label="Previstas hoy" value={n0(k.forecast)} color={c.accent} />}
          </Row>
          <Bar max={k.forecast ?? k.total} parts={[{ value: k.resting, color: rest }, { value: k.active, color: active }, { value: k.workoutsLeft ?? 0, color: active, faded: true }]} />
          <Keys>
            <Key color={rest}>Reposo {n0(k.resting)}</Key>
            <Key color={active}>Activas {n0(k.active)}</Key>
            {!!k.workoutsLeft && <Key color={active} faded>Entrenos por hacer ~{n0(k.workoutsLeft)}</Key>}
            {left > 0 && <Key color={c.border}>Reposo y movimiento que faltan ~{n0(left)}</Key>}
          </Keys>
        </>
      )}
      <Row style={{ alignItems: "flex-start", marginTop: k ? 6 : 0 }}>
        {s && <Stat label="Pasos" value={n0(s.today)} hint={s.goal ? `de ${n0(s.goal)}` : undefined} />}
        <Stat label="Min. de intensidad" value={n0(i.week)} hint={i.goal ? `de ${i.goal} esta semana` : "esta semana"} />
      </Row>
    </Card>
  );
}

/** «Tu día» mientras el reloj no ha enviado nada de hoy: lo dice y enseña ayer. */
export function GarminWaitingCard({ y }: { y: NonNullable<GarminHome["yesterday"]> }) {
  const c = useColors();
  return (
    <Card onPress={() => router.push(`/metrics/${y.date}`)}>
      <Row>
        <T style={{ fontSize: 13, fontWeight: "600", color: c.muted, textTransform: "uppercase" }}>Tu día</T>
        <T muted small style={{ flex: 1 }}>Garmin, aún sin datos de hoy</T>
        <T style={{ color: c.faint, fontSize: 20 }}>›</T>
      </Row>
      <T muted small>Sincroniza el reloj con Garmin Connect para ver tus calorías y pasos de hoy.</T>
      <Row style={{ alignItems: "flex-start" }}>
        {y.totalKcal != null && <Stat label="Kcal ayer" value={n0(y.totalKcal)} />}
        {y.steps != null && <Stat label="Pasos ayer" value={n0(y.steps)} />}
      </Row>
    </Card>
  );
}

/** Tarjeta «Condición»: VO₂máx, estado de entrenamiento y carga según Garmin. */
export function ConditionCard({ f }: { f: GarminFitness }) {
  const c = useColors();
  const { vo2max: v, load, balance: b } = f;
  const parts = [
    { label: "Aeróbica baja", value: b?.aerobicLow ?? 0, color: sportColor("swim") },
    { label: "Aeróbica alta", value: b?.aerobicHigh ?? 0, color: sportColor("run") },
    { label: "Anaeróbica", value: b?.anaerobic ?? 0, color: sportColor("strength") },
  ];
  const total = parts.reduce((s, p) => s + p.value, 0);
  const status = f.status ? TRAINING_STATUS_LABELS[f.status] : undefined;
  const loadLabel = load?.status ? LOAD_STATUS_LABELS[load.status] : undefined;
  const balanceLabel = b?.feedback ? LOAD_BALANCE_LABELS[b.feedback] : undefined;
  return (
    <Card title="Condición">
      {(v?.run != null || v?.bike != null) && (
        <Row style={{ alignItems: "flex-start" }}>
          {v.run != null && <Stat label="VO₂máx carrera" value={n1(v.run)} hint={v.runPrev != null ? vo2Trend(v.run, v.runPrev) : undefined} />}
          {v.bike != null && <Stat label="VO₂máx bici" value={n1(v.bike)} hint={v.bikePrev != null ? vo2Trend(v.bike, v.bikePrev) : undefined} />}
        </Row>
      )}
      {status && <KV label="Estado" value={status} />}
      {load?.acute != null && load.chronic != null && (
        <KV
          label="Carga 7 d / 28 d"
          value={<>{n0(load.acute)} / {n0(load.chronic)}{loadLabel ? <T style={{ color: load.status === "OPTIMAL" ? c.ok : c.warn }}> {loadLabel}</T> : null}</>}
        />
      )}
      {total > 0 && (
        <>
          <KV label="Reparto (4 semanas)" value={<T style={{ color: b?.feedback === "BALANCED" ? c.ok : c.warn }}>{balanceLabel ?? ""}</T>} />
          <Bar parts={parts} max={total} />
          <Keys>{parts.map((p) => <Key key={p.label} color={p.color}>{p.label} {Math.round((p.value / total) * 100)} %</Key>)}</Keys>
        </>
      )}
    </Card>
  );
}
