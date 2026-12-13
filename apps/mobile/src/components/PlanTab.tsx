import type { AiPlan } from "@trainiq/client";
import { SPORT_LABELS, addDays, describeDuration, describeTarget, formatDuration, type PlanContent, type WorkoutStructure } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Switch, TextInput, View } from "react-native";
import { api } from "../lib/api";
import { fmt } from "../lib/format";
import { useColors } from "../lib/theme";
import { ago } from "./AiCard";
import { Markdown } from "./Markdown";
import { Button, Card, ErrorText, Loading, Row, SportDot, T } from "./ui";

const VIOLET = "#6d28d9";
const CYCLE: (number | null)[] = [null, 0, 30, 45, 60, 90, 120, 180];
const minLabel = (m: number | null) => (m == null ? "libre" : m === 0 ? "—" : m < 60 ? `${m}'` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`);
const STATUS: Record<AiPlan["status"], string> = { generating: "preparándose…", proposed: "pendiente", applied: "aplicada", discarded: "descartada", error: "error" };
const hm = (s: number) => formatDuration(s).replace(/:\d\d$/, "");

/** Coach › Planificar: Atleta IA propone la semana; se revisa y se aplica lo que se quiera. */
export function PlanTab() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const list = useQuery({ queryKey: ["ai-plans"], queryFn: api.ai.plans.list });
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const latest = list.data?.plans[0];
  const current = list.data?.plans.find((p) => p.id === openId) ?? (!form && latest && (latest.status === "generating" || latest.status === "proposed") ? latest : undefined);
  const polling = list.data?.plans.some((p) => p.status === "generating");
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ["ai-plans"] }), 3000);
    return () => clearInterval(t);
  }, [polling, qc]);

  if (status.isPending || list.isPending) return <Loading />;
  if (!status.data?.available) return <T muted>El servidor todavía no tiene configurada la IA.</T>;
  if (!status.data.enabled)
    return (
      <Pressable onPress={() => router.push("/ajustes/ia")}>
        <T muted>Atleta IA está desactivado. Actívalo en Configuración › IA.</T>
      </Pressable>
    );
  if (!list.data) return <ErrorText error={list.error} />;
  return (
    <>
      {current ? (
        <PlanView plan={current} onBack={() => (setOpenId(null), setForm(true))} />
      ) : (
        <PlanForm weekStart={list.data.nextWeekStart} onStarted={() => setForm(false)} />
      )}
      <Card title="Propuestas anteriores">
        {list.data.plans.length === 0 && <T muted small>Aún no hay ninguna.</T>}
        {list.data.plans.map((p) => (
          <Pressable key={p.id} onPress={() => (setOpenId(p.id), setForm(false))}>
            <Row>
              <T style={{ flex: 1 }} numberOfLines={1}>
                {fmt.short(p.weekStart)} – {fmt.short(addDays(p.weekStart, 6))}
                {p.content ? ` · ${(p.content as PlanContent).title}` : ""}
              </T>
              <T muted small>{STATUS[p.status]} · {ago(p.createdAt)}</T>
            </Row>
          </Pressable>
        ))}
      </Card>
      <T muted small>Con Claude (tu suscripción), las tareas del coach leen también los análisis de Atleta IA y estas propuestas.</T>
    </>
  );
}

function PlanForm({ weekStart, onStarted }: { weekStart: string; onStarted: () => void }) {
  const c = useColors();
  const qc = useQueryClient();
  const week = useQuery({ queryKey: ["week", weekStart], queryFn: () => api.week(weekStart) });
  const [mins, setMins] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState("");
  const [respect, setRespect] = useState(true);
  const [strength, setStrength] = useState(true);
  const start = useMutation({
    mutationFn: () =>
      api.ai.plans.start({
        weekStart,
        availability: Object.entries(mins).map(([date, minutes]) => ({ date, minutes })),
        note: note.trim() || undefined,
        respectExisting: respect,
        includeStrength: strength,
      }),
    onSuccess: () => (void qc.invalidateQueries({ queryKey: ["ai-plans"] }), onStarted()),
    onError: (e) => Alert.alert("Atleta IA", e instanceof Error ? e.message : String(e)),
  });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const events = week.data?.days.flatMap((d) => d.events.map((e) => ({ ...e, date: d.date }))) ?? [];
  const planned = week.data?.days.flatMap((d) => d.workouts).length ?? 0;
  return (
    <View style={{ backgroundColor: "#f3f0ff", borderRadius: 14, padding: 14, gap: 10, borderWidth: 1, borderColor: "#e0e7ff" }}>
      <T style={{ fontSize: 13, fontWeight: "700", color: VIOLET, textTransform: "uppercase" }}>✦ Proponer la semana que viene</T>
      <T bold>
        {fmt.short(weekStart)} – {fmt.short(addDays(weekStart, 6))}
        {events.length ? <T muted> · termina en {events.map((e) => `${e.name}${e.priority ? ` (${e.priority})` : ""}`).join(", ")}</T> : null}
      </T>
      <T muted small>Atleta IA prepara los entrenos día a día con tu forma, tus eventos, tu cerebro y lo ya planificado. Tú lo revisas y aplicas lo que quieras.</T>
      <T small bold>Disponibilidad <T muted small>(toca un día)</T></T>
      <Row style={{ gap: 5 }}>
        {days.map((d) => {
          const m = mins[d] ?? null;
          const ev = events.find((e) => e.date === d);
          const bg = m === 0 ? "#fee2e2" : m != null ? "#dbeafe" : "#fff";
          const fg = m === 0 ? "#b91c1c" : m != null ? "#1d4ed8" : c.text;
          return (
            <Pressable key={d} onPress={() => setMins({ ...mins, [d]: CYCLE[(CYCLE.indexOf(m) + 1) % CYCLE.length]! })} style={{ flex: 1, alignItems: "center", backgroundColor: bg, borderRadius: 9, paddingVertical: 6 }}>
              <T small bold style={{ color: fg }}>{fmt.weekdayShort(d).slice(0, 1).toUpperCase()}</T>
              <T style={{ fontSize: 11, color: fg }}>{ev ? "🏁" : minLabel(m)}</T>
            </Pressable>
          );
        })}
      </Row>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Para el coach: p. ej. llegar fresco a la carrera sin perder la natación del jueves"
        placeholderTextColor="#9ca3af"
        multiline
        style={{ backgroundColor: "#fff", borderRadius: 10, padding: 10, minHeight: 60, fontSize: 15, color: c.text }}
      />
      <Row>
        <T style={{ flex: 1 }}>Respetar lo ya planificado{planned ? ` (${planned})` : ""}</T>
        <Switch value={respect} onValueChange={setRespect} />
      </Row>
      {!respect && planned > 0 && <T small style={{ color: "#c2410c" }}>Al aplicar se quitará lo pendiente de esa semana.</T>}
      <Row>
        <T style={{ flex: 1 }}>Incluir fuerza y movilidad</T>
        <Switch value={strength} onValueChange={setStrength} />
      </Row>
      <Pressable onPress={() => start.mutate()} disabled={start.isPending} style={{ backgroundColor: VIOLET, borderRadius: 12, padding: 13, alignItems: "center", opacity: start.isPending ? 0.6 : 1 }}>
        <T bold style={{ color: "#fff" }}>✦ Preparar propuesta</T>
      </Pressable>
      <T muted small style={{ textAlign: "center" }}>Tarda ~1 min · unos 0,40 $ con Claude Opus 5.5</T>
    </View>
  );
}

function PlanView({ plan, onBack }: { plan: AiPlan; onBack: () => void }) {
  const c = useColors();
  const qc = useQueryClient();
  const content = plan.content as PlanContent | null;
  const [off, setOff] = useState<Set<number>>(new Set());
  const refresh = () => {
    for (const k of ["ai-plans", "calendar", "dashboard", "week", "form"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const fail = (e: unknown) => Alert.alert("Atleta IA", e instanceof Error ? e.message : String(e));
  const apply = useMutation({
    mutationFn: () => api.ai.plans.apply(plan.id, (content?.workouts ?? []).map((_, i) => i).filter((i) => !off.has(i))),
    onSuccess: (r) => (refresh(), Alert.alert("Calendario", `Añadidos ${r.created} entrenos${r.removed ? ` y quitados ${r.removed}` : ""}.`)),
    onError: fail,
  });
  const discard = useMutation({ mutationFn: () => api.ai.plans.discard(plan.id), onSuccess: () => (refresh(), onBack()), onError: fail });
  const again = useMutation({ mutationFn: () => api.ai.plans.start(plan.options), onSuccess: refresh, onError: fail });

  if (plan.status === "generating")
    return (
      <View style={{ backgroundColor: "#f3f0ff", borderRadius: 14, padding: 16, gap: 10, alignItems: "center" }}>
        <ActivityIndicator color={VIOLET} />
        <T style={{ color: "#7c3aed", textAlign: "center" }}>Atleta IA está planificando del {fmt.short(plan.weekStart)} al {fmt.short(addDays(plan.weekStart, 6))}… (~1 min)</T>
      </View>
    );
  if (plan.status === "error" || !content)
    return (
      <Card>
        <T style={{ color: c.danger }}>No se pudo preparar la propuesta: {plan.error ?? "error desconocido"}</T>
        <Button title="Volver a intentarlo" onPress={() => again.mutate()} loading={again.isPending} />
        <Button title="Nueva propuesta" kind="plain" onPress={onBack} />
      </Card>
    );
  const pending = plan.status === "proposed";
  const n = content.workouts.length - off.size;
  return (
    <>
      <View style={{ backgroundColor: "#f3f0ff", borderRadius: 14, padding: 14, gap: 8, borderWidth: 1, borderColor: "#e0e7ff" }}>
        <Row>
          <T style={{ fontSize: 13, fontWeight: "700", color: VIOLET, textTransform: "uppercase", flex: 1 }}>✦ {content.title}</T>
          {pending ? (
            <Pressable onPress={() => again.mutate()} hitSlop={10}><T style={{ color: VIOLET, fontSize: 17 }}>↻</T></Pressable>
          ) : (
            <T small muted>{STATUS[plan.status]}</T>
          )}
        </Row>
        <Markdown text={content.summary} color="#1e1b4b" />
        <Row style={{ alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}><T bold style={{ fontSize: 20 }}>{content.totals.tss}</T><T muted small>TSS semana</T></View>
          <View style={{ flex: 1 }}><T bold style={{ fontSize: 20 }}>{hm(content.totals.durationS)}</T><T muted small>Tiempo</T></View>
          {content.formAt && (
            <View style={{ flex: 1 }}>
              <T bold style={{ fontSize: 20, color: content.formAt.tsb >= 0 ? c.ok : "#ea580c" }}>{content.formAt.tsb > 0 ? "+" : ""}{Math.round(content.formAt.tsb)}</T>
              <T muted small>Forma {content.formAt.event ? "el día del evento" : "el domingo"}</T>
            </View>
          )}
        </Row>
      </View>
      <Card>
        {content.workouts.map((w, i) => (
          <Pressable key={i} disabled={!pending} onPress={() => { const s = new Set(off); if (s.has(i)) s.delete(i); else s.add(i); setOff(s); }}>
            <View style={{ flexDirection: "row", gap: 10, paddingVertical: 8, borderTopWidth: i ? 0.5 : 0, borderColor: c.border, opacity: off.has(i) ? 0.45 : 1 }}>
              <T muted small style={{ width: 34, marginTop: 2 }}>{fmt.weekdayShort(w.date)}</T>
              <View style={{ flex: 1, gap: 2 }}>
                <Row style={{ gap: 6 }}><SportDot sport={w.sport} /><T bold style={{ flex: 1 }}>{w.title}</T></Row>
                <T muted small>
                  {SPORT_LABELS[w.sport]} · {w.plannedDurationS ? hm(w.plannedDurationS) : "—"}
                  {w.plannedDistanceM ? ` · ${(w.plannedDistanceM / 1000).toFixed(1).replace(".", ",")} km` : ""} · {w.plannedTss ?? "—"} TSS
                </T>
                {w.structure && <StepsText structure={w.structure} sport={w.sport} />}
                {!!w.description && <T small>{w.description}</T>}
              </View>
              {pending && (
                <View style={{ width: 22, height: 22, borderRadius: 11, marginTop: 2, alignItems: "center", justifyContent: "center", backgroundColor: off.has(i) ? "transparent" : c.accent, borderWidth: off.has(i) ? 1.5 : 0, borderColor: "#cbd5e1" }}>
                  {!off.has(i) && <T style={{ color: "#fff", fontSize: 12 }}>✓</T>}
                </View>
              )}
            </View>
          </Pressable>
        ))}
      </Card>
      {pending ? (
        <>
          <Button title={`Aplicar ${n} entreno${n === 1 ? "" : "s"} al calendario${plan.options.respectExisting === false ? " (y quitar lo pendiente)" : ""}`} onPress={() => apply.mutate()} loading={apply.isPending} disabled={!n} />
          <Button title="Descartar" kind="plain" onPress={() => discard.mutate()} />
        </>
      ) : (
        <Button title="Nueva propuesta" kind="plain" onPress={onBack} />
      )}
    </>
  );
}

function StepsText({ structure, sport }: { structure: WorkoutStructure; sport: string }) {
  const line = (s: { duration: Parameters<typeof describeDuration>[0]; target?: Parameters<typeof describeTarget>[0]; name?: string }) =>
    [s.name, describeDuration(s.duration), s.target ? describeTarget(s.target, sport) : null].filter(Boolean).join(" · ");
  return (
    <View style={{ gap: 1 }}>
      {structure.items.map((it, i) => (
        <T key={i} muted small>
          {i + 1}. {it.type === "repeat" ? `${it.count} × (${it.steps.map(line).join(" + ")})` : line(it)}
        </T>
      ))}
    </View>
  );
}
