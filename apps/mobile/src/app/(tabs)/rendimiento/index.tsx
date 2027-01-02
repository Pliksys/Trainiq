import type { CpEstimate, Performance } from "@trainiq/client";
import { SceneScreen } from "../../../components/home/Terrain";
import { formatDuration, formatPace, parsePace, vo2Trend, type RunPaceSource } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { View } from "react-native";
import { pickFrom } from "../../../components/fields";
import { ListInput, ListRow, ListSection, ListSwitch } from "../../../components/list";
import { HoursCard } from "../../../components/home/Panels";
import { WeightSection } from "../../../components/Weight";
import { ErrorText, Loading, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

const RUN = "#f97316";
const BIKE = "#22c55e";
const DISTANCE_LABELS: Record<number, string> = {
  400: "400 m",
  1000: "1 km",
  1609: "1 milla",
  3000: "3 km",
  5000: "5 km",
  10000: "10 km",
  15000: "15 km",
  21097: "Media maratón",
  42195: "Maratón",
};

/** CP de carrera, FTP de ciclismo, VDOT y predicciones (últimos 90 días), como en la web. */
export default function Rendimiento() {
  const qc = useQueryClient();
  const perf = useQuery({ queryKey: ["performance"], queryFn: api.performance.get });
  const setAuto = useMutation({
    mutationFn: api.performance.setAuto,
    onSuccess: (p) => {
      qc.setQueryData(["performance"], p);
      for (const k of ["me", "dashboard", "calendar"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const setManual = useMutation({
    mutationFn: api.performance.setManual,
    onSuccess: (p) => {
      qc.setQueryData(["performance"], p);
      for (const k of ["me", "dashboard", "calendar"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  if (perf.isPending) return <Loading />;
  const p = perf.data;
  if (!p) return <SceneScreen><ErrorText error={perf.error} /></SceneScreen>;
  const busy = setAuto.isPending || setManual.isPending;

  return (
    <SceneScreen onRefresh={() => void perf.refetch()} refreshing={perf.isRefetching}>
      <T muted small>Estimado con tus entrenos de los últimos {p.windowDays} días. Se recalcula con cada actividad nueva.</T>
      {p.applied.length > 0 && <T small style={{ color: RUN }}>Actualizado: {p.applied.join(" · ")}</T>}
      <ErrorText error={setAuto.error ?? setManual.error} />

      <HrSection
        p={p}
        onAuto={(v) =>
          !busy &&
          setAuto.mutate(
            { hrFromGarmin: v },
            { onSuccess: () => v && void api.garmin.sync().finally(() => qc.invalidateQueries({ queryKey: ["performance"] })) },
          )
        }
      />

      {p.vo2max && <Vo2Section v={p.vo2max} />}

      <PowerSection title="CP de carrera" color={RUN} fit={p.runCp} inUse={p.inUse.runCp} auto={p.auto.runCp} history={p.history.map((h) => h.runCp)} onAuto={(v) => !busy && setAuto.mutate({ runCp: v })} onManual={(v) => !busy && setManual.mutate({ runCp: v })} />
      <PowerSection title="FTP de ciclismo" color={BIKE} fit={p.bikeFtp} inUse={p.inUse.bikeFtp} auto={p.auto.bikeFtp} history={p.history.map((h) => h.bikeFtp)} onAuto={(v) => !busy && setAuto.mutate({ bikeFtp: v })} onManual={(v) => !busy && setManual.mutate({ bikeFtp: v })} />

      <ListSection
        title={<KindTitle color={RUN} label="Predicciones de carrera" />}
        footer={
          p.vdot
            ? `VDOT de Jack Daniels con tu mejor marca: ${DISTANCE_LABELS[p.vdot.distanceM] ?? `${p.vdot.distanceM} m`} en ${formatDuration(p.vdot.timeS)}. Las de maratón suponen tiradas largas.`
            : "Sin carreras con GPS de 1 milla o más en los últimos 90 días."
        }
      >
        <ListRow label="VDOT" value={p.vdot ? p.vdot.vdot.toFixed(1) : "—"} right={<Spark values={p.history.map((h) => h.vdot)} color={RUN} />} />
        {p.predictions.map((r) => (
          <ListRow key={r.key} label={r.label} value={<Time t={r.timeS} pace={r.paceS} />} />
        ))}
      </ListSection>

      <RunPaceSection p={p} onSource={(s) => !busy && setAuto.mutate({ runPace: s })} onManual={(v) => !busy && setManual.mutate({ runPace: v })} />

      {p.bestEfforts.length > 0 && (
        <ListSection title="Mejores marcas (90 días)" footer="El mejor tramo de cada distancia dentro de cualquier entreno.">
          {p.bestEfforts.map((e) => (
            <ListRow
              key={e.distanceM}
              label={DISTANCE_LABELS[e.distanceM] ?? `${e.distanceM} m`}
              value={<Time t={e.timeS} pace={(e.timeS / e.distanceM) * 1000} />}
              onPress={() => router.push(`/activity/${e.activityId}`)}
            />
          ))}
        </ListSection>
      )}

      <HoursSection />
      <WeightSection />
    </SceneScreen>
  );
}

const HR_ROWS = [
  { key: "default", label: "General" },
  { key: "run", label: "Carrera" },
  { key: "bike", label: "Ciclismo" },
  { key: "swim", label: "Natación" },
] as const;

/** FC umbral / máxima / reposo en uso por disciplina; opción de tomarlas de Garmin. */
function HrSection({ p, onAuto }: { p: Performance; onAuto: (v: boolean) => void }) {
  const g = p.garminHr;
  const v = (n: number | null) => (n != null ? Math.round(n) : "—");
  return (
    <ListSection
      title={<KindTitle color="#db2777" label="Umbral de lactato y FC" />}
      footer={
        g?.lactateThreshold.heartRate
          ? `Umbral · máxima · reposo (ppm). Último umbral detectado por Garmin: ${Math.round(g.lactateThreshold.heartRate)} ppm. Las zonas de FC se recalculan con ellos.`
          : "Umbral · máxima · reposo (ppm). Con «Actualizar desde Garmin» se toman de las zonas de FC de tu reloj y las zonas se recalculan solas."
      }
    >
      {HR_ROWS.map((r) => {
        const u = p.inUse.hr[r.key];
        return <ListRow key={r.key} label={r.label} value={`${v(u.lthr)} · ${v(u.maxHr)} · ${v(u.restHr)}`} />;
      })}
      <ListSwitch label="Actualizar desde Garmin" value={p.auto.hrFromGarmin} onChange={onAuto} />
    </ListSection>
  );
}

/** VO₂máx de Garmin (carrera y ciclismo), su cambio en un mes y la evolución. */
function Vo2Section({ v }: { v: NonNullable<Performance["vo2max"]> }) {
  const c = useColors();
  const sports = [
    { key: "run", label: "Carrera", color: RUN, now: v.run, prev: v.runPrev },
    { key: "bike", label: "Ciclismo", color: BIKE, now: v.bike, prev: v.bikePrev },
  ] as const;
  const shown = sports.filter((s) => s.now != null);
  const trends = shown.filter((s) => s.prev != null).map((s) => `${s.label}: ${vo2Trend(s.now!, s.prev!)}.`);
  return (
    <ListSection title={<KindTitle color={c.accent} label="VO₂máx" />} footer={["Lo calcula Garmin (ml/kg/min).", ...trends].join(" ")}>
      {shown.map((s) => (
        <ListRow key={s.key} label={s.label} value={s.now!.toFixed(1).replace(".", ",")} right={<Spark values={v.history.map((h) => h[s.key] ?? null)} color={s.color} />} />
      ))}
    </ListSection>
  );
}

function KindTitle({ color, label }: { color: string; label: string }) {
  return <T style={{ color, fontSize: 20, fontWeight: "600", paddingHorizontal: 16, paddingTop: 6 }}>{label}</T>;
}

function Time({ t, pace }: { t: number; pace: number }) {
  return (
    <T muted style={{ fontSize: 17, fontVariant: ["tabular-nums"] }}>
      <T bold style={{ fontSize: 17 }}>{formatDuration(t)}</T>  {formatPace(pace)} /km
    </T>
  );
}

function PowerSection(props: {
  title: string;
  color: string;
  fit: CpEstimate | null;
  inUse: number | null;
  auto: boolean;
  history: (number | null)[];
  onAuto: (v: boolean) => void;
  onManual: (v: number) => void;
}) {
  const { fit } = props;
  const differs = fit && (props.inUse == null || Math.abs(fit.cp - props.inUse) >= 1);
  return (
    <ListSection
      title={<KindTitle color={props.color} label={props.title} />}
      footer={
        fit
          ? `Modelo de potencia crítica con tus mejores esfuerzos de 3 a 20 min (${fit.points.length}).`
          : "Sin datos suficientes: hacen falta al menos tres esfuerzos a tope entre 3 y 20 min (uno de 10 min o más) con potenciómetro."
      }
    >
      <ListRow label="Estimado" value={fit ? `${fit.cp} W` : "—"} right={<Spark values={props.history} color={props.color} />} />
      {fit && <ListRow label="W′" value={`${(fit.wPrime / 1000).toFixed(1)} kJ`} />}
      {props.auto ? (
        <ListRow label="En uso" value={props.inUse != null ? `${Math.round(props.inUse)} W` : "—"} />
      ) : (
        <ListInput
          label="En uso (a mano)"
          suffix="W"
          keyboardType="number-pad"
          value={props.inUse != null ? String(Math.round(props.inUse)) : ""}
          onCommit={(t) => {
            const v = Number(t);
            if (Number.isFinite(v) && v >= 50 && v <= 1000) props.onManual(Math.round(v));
          }}
        />
      )}
      {!props.auto && differs && <ListRow label={`Usar estimado (${fit.cp} W)`} tone="accent" onPress={() => props.onManual(fit.cp)} />}
      <ListSwitch label="Actualizar solo" value={props.auto} onChange={props.onAuto} />
    </ListSection>
  );
}

function RunPaceSection({ p, onSource, onManual }: { p: Performance; onSource: (s: RunPaceSource | null) => void; onManual: (v: number) => void }) {
  const options = p.paceSources.filter((s) => s.paceS != null);
  const current = p.paceSources.find((s) => s.id === p.auto.runPace);
  return (
    <ListSection title="Ritmo umbral de carrera" footer="Las zonas de ritmo se recalculan con él (modelo «Jack Daniels · VDOT» en Configuración → Zonas para los ritmos E, M, T, I y R).">
      <ListRow
        label="Actualizar solo con"
        value={current ? current.label : "A mano"}
        onPress={() =>
          pickFrom(
            "Ritmo umbral automático",
            ["A mano (no se actualiza)", ...options.map((s) => `${s.label} · ${formatPace(s.paceS!)} /km`)],
            (i) => onSource(i === 0 ? null : options[i - 1]!.id),
          )
        }
      />
      {p.auto.runPace ? (
        <ListRow label="En uso" value={p.inUse.runPace != null ? `${formatPace(p.inUse.runPace)} /km` : "—"} />
      ) : (
        <>
          <ListInput
            label="En uso (a mano)"
            suffix="/km"
            keyboardType="numbers-and-punctuation"
            placeholder="m:ss"
            value={p.inUse.runPace != null ? formatPace(p.inUse.runPace) : ""}
            onCommit={(t) => {
              const v = parsePace(t);
              if (v != null && v >= 120 && v <= 900) onManual(v);
            }}
          />
          {options.length > 0 && (
            <ListRow
              label="Usar un valor calculado"
              tone="accent"
              onPress={() => pickFrom("Ritmo umbral", options.map((s) => `${s.label} · ${formatPace(s.paceS!)} /km`), (i) => onManual(options[i]!.paceS!))}
            />
          )}
        </>
      )}
    </ListSection>
  );
}

/** Evolución semanal en barras mínimas (último año). */
function Spark({ values, color }: { values: (number | null)[]; color: string }) {
  const c = useColors();
  const vs = values.filter((v): v is number => v != null);
  if (vs.length < 2) return null;
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", height: 24, gap: 1, marginLeft: 8 }}>
      {values.slice(-26).map((v, i) => (
        <View key={i} style={{ width: 2, height: v == null ? 2 : 4 + (max === min ? 10 : ((v - min) / (max - min)) * 20), backgroundColor: v == null ? c.border : color, borderRadius: 1 }} />
      ))}
    </View>
  );
}

/** «Horas por semana», por deporte. */
function HoursSection() {
  const home = useQuery({ queryKey: ["dashboard", "home"], queryFn: api.home });
  if (!home.data?.consistency.sessions) return null;
  return (
    <View style={{ gap: 6 }}>
      <T style={{ fontSize: 20, fontWeight: "600", paddingHorizontal: 16, paddingTop: 6 }}>Horas por semana</T>
      <HoursCard consistency={home.data.consistency} />
    </View>
  );
}
