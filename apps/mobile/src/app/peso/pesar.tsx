import type { WeighIn } from "@trainiq/client";
import { kg1, looksLikeSomeoneElse, signed1 } from "@trainiq/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { Icon } from "../../components/Icon";
import { Composition, weighedAt } from "../../components/Weight";
import { ListRow, ListSection } from "../../components/list";
import { Button, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { bleAvailable } from "../../lib/ble";
import { dropPendingWeighIn, saveWeighIn, useWeighing, weightChanged } from "../../lib/scale";
import { useColors } from "../../lib/theme";

type Result = { status: "saving" } | { status: "ask" } | { status: "saved"; w: WeighIn | null } | { status: "error"; error: unknown };

/** Pesarse: lectura en directo de la báscula, guardado solo y resultado. */
export default function Pesar() {
  const c = useColors();
  const qc = useQueryClient();
  const { weighing: s, error, restart } = useWeighing();
  // Lo de antes de pesarse: para comparar y saber si es otra persona.
  const report = useQuery({ queryKey: ["weight", "last"], queryFn: () => api.weight.report() });
  const before = useRef<WeighIn | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const measuredAt = useRef<string | null>(null);
  const last = report.data?.latest ?? null;

  const save = async () => {
    setResult({ status: "saving" });
    try {
      const w = await saveWeighIn(qc, { weightKg: s.weightKg!, impedance: s.impedance, measuredAt: measuredAt.current!, source: "scale" });
      setResult({ status: "saved", w });
    } catch (e) {
      setResult({ status: "error", error: e });
    }
  };

  // Se espera a saber el último pesaje (o a que falle: sin conexión).
  const ready = !report.isPending || report.fetchStatus === "paused";
  useEffect(() => {
    if (s.phase !== "done" || measuredAt.current || !ready) return;
    measuredAt.current = new Date().toISOString();
    before.current = last;
    if (looksLikeSomeoneElse(s.weightKg!, last?.weightKg)) setResult({ status: "ask" });
    else void save();
  }, [s.phase, ready]);

  const again = () => {
    measuredAt.current = null;
    setResult(null);
    restart();
  };
  const notMe = async (w: WeighIn | null) => {
    try {
      if (w) await api.weight.remove(w.id);
      else dropPendingWeighIn(measuredAt.current!);
      weightChanged(qc);
      router.back();
    } catch (e) {
      Alert.alert("No se ha borrado", e instanceof Error ? e.message : String(e));
    }
  };

  const header = (
    <Stack.Screen
      options={{
        title: result ? "Pesaje" : "Pesarme",
        headerLeft: () => (
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <T style={{ color: c.accent }}>Cerrar</T>
          </Pressable>
        ),
      }}
    />
  );

  if (!bleAvailable)
    return (
      <Screen>
        {header}
        <T muted>La báscula necesita la app instalada desde TestFlight, con Bluetooth.</T>
      </Screen>
    );
  if (result?.status === "saving") return <>{header}<Loading /></>;
  if (result) {
    const prev = before.current;
    return (
      <Screen>
        {header}
        {result.status === "saved" && (
          <Row style={{ justifyContent: "center" }}>
            <Icon name={result.w ? "checkmark.circle.fill" : "clock"} glyph={result.w ? "✓" : "◷"} color={result.w ? c.ok : c.warn} size={18} />
            <T bold>{result.w ? "Guardado" : "Sin conexión: se enviará solo"}</T>
          </Row>
        )}
        <View style={{ alignItems: "center", gap: 4, paddingVertical: 6 }}>
          <Row style={{ alignItems: "flex-end" }}>
            <T style={{ fontSize: 54, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{kg1(s.weightKg!)}</T>
            <T muted style={{ paddingBottom: 12 }}>kg</T>
          </Row>
          {prev && result.status !== "ask" && <T muted small>{signed1(s.weightKg! - prev.weightKg)} kg desde el pesaje anterior ({weighedAt(prev, report.data?.today ?? "")})</T>}
        </View>

        {result.status === "ask" && (
          <>
            <T style={{ fontSize: 20, fontWeight: "700", textAlign: "center" }}>¿Eres tú?</T>
            <T muted style={{ textAlign: "center" }}>
              Son {kg1(Math.abs(s.weightKg! - prev!.weightKg))} kg {s.weightKg! < prev!.weightKg ? "menos" : "más"} que tu último pesaje. Si se ha pesado otra persona, no se guarda nada.
            </T>
            <Button kind="brand" title="Sí, guardar" onPress={() => void save()} />
            <Button kind="plain" title="No, descartar" onPress={() => router.back()} />
          </>
        )}
        {result.status === "error" && (
          <>
            <ErrorText error={result.error} />
            <Button title="Reintentar" onPress={() => void save()} />
          </>
        )}
        {result.status === "saved" && (
          <>
            {s.impedance == null && <T muted small style={{ textAlign: "center" }}>Solo el peso: para estimar grasa y músculo, súbete descalzo y espera a que la báscula termine.</T>}
            {s.impedance != null && result.w && result.w.fatPct == null && (
              <ListSection footer="Faltan datos para estimar grasa, músculo y agua. Al ponerlos se calculan también en este pesaje.">
                <ListRow label={result.w.bmi == null ? "Poner tu altura" : "Completar nacimiento y sexo"} tone="accent" onPress={() => { router.back(); router.push(result.w!.bmi == null ? "/ajustes/metricas" : "/ajustes/cuenta"); }} />
              </ListSection>
            )}
            {result.w && <Composition e={result.w} ftp={report.data?.ftp ?? null} />}
            <Button kind="brand" title="Hecho" onPress={() => router.back()} />
            <ListSection>
              <ListRow label="Volver a pesarme" tone="accent" onPress={again} />
              <ListRow label="No soy yo, borrar" tone="danger" onPress={() => void notMe(result.w)} />
            </ListSection>
          </>
        )}
      </Screen>
    );
  }

  const measuring = s.phase === "measuring" || s.phase === "done";
  return (
    <Screen>
      {header}
      <View style={{ alignItems: "center", gap: 26, paddingVertical: 30 }}>
        <Ring share={s.phase === "wait" ? 0 : measuring ? 0.7 : 0.3}>
          {s.weightKg == null ? (
            <Icon name="scalemass" glyph="◫" color={c.accent} size={76} />
          ) : (
            <>
              <T style={{ fontSize: 60, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{kg1(s.weightKg)}</T>
              <T muted>kg</T>
            </>
          )}
        </Ring>
        <View style={{ gap: 8, paddingHorizontal: 12 }}>
          <T style={{ fontSize: 22, fontWeight: "700", textAlign: "center" }}>{s.phase === "wait" ? "Súbete a la báscula" : measuring ? "Midiendo la composición…" : "Pesando…"}</T>
          <T muted style={{ textAlign: "center" }}>
            {s.phase === "wait" ? "Descalzo, con un pie a cada lado y el iPhone cerca. Trainiq la detecta sin tocar nada." : "Quédate quieto unos segundos más."}
          </T>
        </View>
        {error && (
          <>
            <ErrorText error={error} />
            <Button kind="plain" title="Reintentar" onPress={restart} />
          </>
        )}
      </View>
    </Screen>
  );
}

function Ring({ share, children }: { share: number; children: React.ReactNode }) {
  const c = useColors();
  const R = 108;
  const len = 2 * Math.PI * R;
  return (
    <View style={{ width: 236, height: 236, alignItems: "center", justifyContent: "center" }}>
      <Svg width={236} height={236} style={{ position: "absolute" }}>
        <Circle cx={118} cy={118} r={R} fill="none" stroke={c.border} strokeWidth={9} />
        {share > 0 && <Circle cx={118} cy={118} r={R} fill="none" stroke={c.accent} strokeWidth={9} strokeLinecap="round" strokeDasharray={`${share * len} ${len}`} transform="rotate(-90 118 118)" />}
      </Svg>
      {children}
    </View>
  );
}
