import { WEIGHT_RANGES, addDays, kg1, today as todayIn, type WeightRange } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";
import { Segmented } from "../../components/Segmented";
import { Composition, WeightChart, WeightLegend, weighedAt } from "../../components/Weight";
import { ListRow, ListSection } from "../../components/list";
import { Button, Card, ErrorText, Loading, Row, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

const PAGE = 14;

/** Peso: evolución del peso y la composición, y los pesajes (tocar uno lo corrige o lo borra). */
export default function Peso() {
  const c = useColors();
  const [range, setRange] = useState<WeightRange>("90");
  const [shown, setShown] = useState(PAGE);
  const days = WEIGHT_RANGES.find(([k]) => k === range)![2];
  const from = days == null ? undefined : addDays(todayIn(), -(days - 1));
  const q = useQuery({ queryKey: ["weight", range, from], queryFn: () => api.weight.report(from), placeholderData: keepPreviousData });
  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable onPress={() => router.push("/peso/pesar")} hitSlop={8}>
            <T style={{ color: c.accent }}>Pesarme</T>
          </Pressable>
        ),
      }}
    />
  );
  if (q.isPending) return <>{header}<Loading /></>;
  const r = q.data;
  if (!r) return <SceneScreen onRefresh={() => void q.refetch()}>{header}<ErrorText error={q.error} /></SceneScreen>;
  const e = r.latest;
  const manual = <ListRow label="Añadir peso a mano" tone="accent" onPress={() => router.push("/peso/edit")} />;

  if (!e)
    return (
      <SceneScreen>
        {header}
        <Card>
          <T bold>Aún no hay pesajes</T>
          <T muted>Pésate con tu báscula Xiaomi (Mi Body Composition Scale) y el peso se guarda solo.</T>
        </Card>
        <Button kind="brand" title="Pesarme" onPress={() => router.push("/peso/pesar")} />
        <ListSection>{manual}</ListSection>
      </SceneScreen>
    );

  const chart = (label: string, unit: string, key: "weightKg" | "fatPct" | "muscleKg", height: number) => {
    const points = r.entries.flatMap((x) => (x[key] != null && x.avg7[key] != null ? [{ date: x.date, value: x[key], avg: x.avg7[key] }] : []));
    if (!points.length) return null;
    return (
      <Card>
        <Row>
          <T bold style={{ flex: 1 }}>{label}</T>
          {e[key] != null && <T bold style={{ fontVariant: ["tabular-nums"] }}>{kg1(e[key])} {unit}</T>}
        </Row>
        {key === "weightKg" && <WeightLegend />}
        <WeightChart points={points} height={height} />
      </Card>
    );
  };
  const list = [...r.entries].reverse();
  const accountMissing = r.missing.some((m) => m !== "heightCm");
  return (
    <SceneScreen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      {header}
      <Segmented
        value={range}
        onChange={(v) => {
          setRange(v);
          setShown(PAGE);
        }}
        options={WEIGHT_RANGES.map(([k, l]) => [k, l])}
      />
      {r.missing.length > 0 && (
        <ListSection footer="Hacen falta para estimar grasa, músculo y agua.">
          {r.missing.includes("heightCm") && <ListRow label="Poner tu altura" onPress={() => router.push("/ajustes/metricas")} />}
          {accountMissing && <ListRow label="Completar nacimiento y sexo" onPress={() => router.push("/ajustes/cuenta")} />}
        </ListSection>
      )}
      {!list.length && <Card><T muted>Sin pesajes en este periodo. El último: {kg1(e.weightKg)} kg, {weighedAt(e, r.today)}.</T></Card>}
      {chart("Peso", "kg", "weightKg", 150)}
      {chart("Grasa (estimada)", "%", "fatPct", 116)}
      {chart("Músculo (estimado)", "kg", "muscleKg", 116)}

      <Composition e={e} ftp={r.ftp} title={`Último pesaje · ${weighedAt(e, r.today)}`} />

      <ListSection title="Pesajes">
        {list.slice(0, shown).map((x) => (
          <ListRow
            key={x.id}
            label={weighedAt(x, r.today)}
            value={`${kg1(x.weightKg)} kg${x.fatPct != null ? ` · ${kg1(x.fatPct)} %` : ""}`}
            onPress={() => router.push({ pathname: "/peso/edit", params: { id: x.id, kg: String(x.weightKg), at: x.measuredAt } })}
          />
        ))}
        {list.length > shown && <ListRow label="Ver más" tone="accent" onPress={() => setShown(shown + 50)} />}
        {manual}
      </ListSection>
    </SceneScreen>
  );
}
