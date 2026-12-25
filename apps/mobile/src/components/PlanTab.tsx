import type { AiPlan } from "@trainiq/client";
import {
  AI_MONTHLY_USAGE,
  COACH_TASKS,
  PLAN_SPORTS,
  SPORT_LABELS,
  addDays,
  aiModelLabel,
  coachInstruction,
  describeDuration,
  describeTarget,
  formatDuration,
  isoWeekLabel,
  type PlanContent,
  type Sport,
  type StrengthWorkout,
  type WorkoutStructure,
} from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, Switch, TextInput, View } from "react-native";
import { api } from "../lib/api";
import { fmt } from "../lib/format";
import { useColors, useCompliance } from "../lib/theme";
import { ago } from "./AiCard";
import { openClaude, useClaudeProject } from "./ClaudeProject";
import { Markdown } from "./Markdown";
import { Segmented } from "./Segmented";
import { Button, Card, ErrorText, Loading, Row, SportDot, T } from "./ui";
import { Icon } from "./Icon";

const CYCLE: (number | null)[] = [null, 0, 30, 45, 60, 90, 120, 180];
const minLabel = (m: number | null) => (m == null ? "libre" : m === 0 ? "—" : m < 60 ? `${m}'` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`);
const STATUS: Record<AiPlan["status"], string> = { waiting: "esperando a TrainerPlan", generating: "preparándose…", proposed: "pendiente", applied: "aplicada", discarded: "descartada", error: "error" };
const hm = (s: number) => formatDuration(s).replace(/:\d\d$/, "");

/** Coach › Planificar: Atleta IA propone la semana; se revisa y se aplica lo que se quiera. */
export function PlanTab() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const list = useQuery({ queryKey: ["ai-plans"], queryFn: api.ai.plans.list });
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const latest = list.data?.plans[0];
  const current = list.data?.plans.find((p) => p.id === openId) ?? (!form && latest && (latest.status === "waiting" || latest.status === "generating" || latest.status === "proposed") ? latest : undefined);
  // Mientras espera a TrainerPlan, cada minuto.
  const polling = list.data?.plans.some((p) => p.status === "generating") ? 3000 : list.data?.plans.some((p) => p.status === "waiting") ? 60_000 : 0;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void qc.invalidateQueries({ queryKey: ["ai-plans"] }), polling);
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
        <PlanForm weekStart={list.data.defaultWeekStart ?? list.data.nextWeekStart} onStarted={() => setForm(false)} />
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
      <T muted small>Con Claude (tu suscripción), «Afinar la propuesta» discute la propuesta pendiente y guarda los cambios en ella (la aplicas tú aquí); «Ajustar la semana», los cambios cuando ya está en el calendario.</T>
    </>
  );
}

function PlanForm({ weekStart: initialWeek, onStarted }: { weekStart: string; onStarted: () => void }) {
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status }).data;
  const planCost = ai ? ` · unos ${(ai.estimate.plans / AI_MONTHLY_USAGE.plans.calls).toFixed(2).replace(".", ",")} $ con ${aiModelLabel(ai.planModel)}` : "";
  const c = useColors();
  const compliance = useCompliance();
  const qc = useQueryClient();
  const [weekStart, setWeekStart] = useState(initialWeek);
  const prep = useQuery({ queryKey: ["ai-plan-prep", weekStart], queryFn: () => api.ai.plans.prep(weekStart) });
  const week = useQuery({ queryKey: ["week", weekStart], queryFn: () => api.week(weekStart) });
  const [sports, setSports] = useState<Sport[] | null>(null);
  const chosenSports = sports ?? prep.data?.sports ?? [];
  const [mins, setMins] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState("");
  const start = useMutation({
    mutationFn: (waitForTrainerplan: boolean) =>
      api.ai.plans.start({
        weekStart,
        availability: Object.entries(mins).map(([date, minutes]) => ({ date, minutes })),
        note: note.trim() || undefined,
        respectExisting: true,
        sports: chosenSports,
        ...(waitForTrainerplan ? { waitForTrainerplan } : {}),
      }),
    onSuccess: () => (void qc.invalidateQueries({ queryKey: ["ai-plans"] }), onStarted()),
    onError: (e) => Alert.alert("Atleta IA", e instanceof Error ? e.message : String(e)),
  });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const today = week.data?.today ?? "";
  const events = week.data?.days.flatMap((d) => d.events.map((e) => ({ ...e, date: d.date }))) ?? [];
  const planned = week.data?.days.flatMap((d) => d.workouts).length ?? 0;
  const tp = prep.data?.trainerplan;
  // La entrenadora aún no ha publicado esa semana: se puede dejar preparada para cuando llegue.
  const canWait = tp?.published === 0;
  return (
    <View style={{ backgroundColor: c.aiSoft, borderRadius: 14, padding: 14, gap: 10, borderWidth: 1, borderColor: c.aiBorder }}>
      <T style={{ fontSize: 13, fontWeight: "700", color: c.ai, textTransform: "uppercase" }}>✦ Proponer la semana</T>
      {prep.data && (
        <Segmented
          value={weekStart === prep.data.thisWeek ? "this" : "next"}
          onChange={(k) => setWeekStart(k === "this" ? prep.data!.thisWeek : prep.data!.nextWeek)}
          options={[["this", "Esta semana"], ["next", "La que viene"]]}
        />
      )}
      <T bold>
        {fmt.short(weekStart)} – {fmt.short(addDays(weekStart, 6))}
        {events.length ? <T muted> · termina en {events.map((e) => `${e.name}${e.priority ? ` (${e.priority})` : ""}`).join(", ")}</T> : null}
      </T>
      <T muted small>Atleta IA cierra la semana anterior y prepara los entrenos día a día con tu forma, tus eventos, tu cerebro y lo ya planificado. Tú lo revisas y aplicas lo que quieras.</T>
      {tp && (
        <T small style={{ color: tp.published > 0 ? c.ok : c.warn }}>
          {tp.published > 0
            ? `✓ Tiene en cuenta los ${tp.published} entrenos de tu entrenador/a en TrainerPlan.`
            : tp.published === 0
              ? "Tu entrenador/a aún no ha publicado esta semana en TrainerPlan. Deja tus indicaciones y Atleta IA preparará la propuesta en cuanto la publique (te avisa aquí), o prepárala ya sin su plan."
              : "TrainerPlan no responde ahora: la propuesta no tendrá en cuenta su plan."}
        </T>
      )}
      <Row style={{ gap: 6, flexWrap: "wrap" }}>
        {PLAN_SPORTS.map((s) => {
          const on = chosenSports.includes(s);
          return (
            <Pressable key={s} onPress={() => setSports(on ? chosenSports.filter((x) => x !== s) : [...chosenSports, s])} style={{ flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: on ? c.accentSoft : c.panel, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 6 }}>
              <SportDot sport={s} />
              <T small style={{ color: on ? c.accent : c.muted }}>{SPORT_LABELS[s]}</T>
            </Pressable>
          );
        })}
      </Row>
      <T small bold>Disponibilidad <T muted small>(toca un día)</T></T>
      <Row style={{ gap: 5 }}>
        {days.map((d) => {
          const m = mins[d] ?? null;
          const ev = events.find((e) => e.date === d);
          const bg = m === 0 ? compliance.missed.bg : m != null ? c.accentSoft : c.panel;
          const fg = m === 0 ? compliance.missed.fg : m != null ? c.accent : c.text;
          const past = !!today && d < today;
          return (
            <Pressable key={d} disabled={past} onPress={() => setMins({ ...mins, [d]: CYCLE[(CYCLE.indexOf(m) + 1) % CYCLE.length]! })} style={{ flex: 1, alignItems: "center", backgroundColor: bg, borderRadius: 9, paddingVertical: 6, opacity: past ? 0.35 : 1 }}>
              <T small bold style={{ color: fg }}>{fmt.weekdayShort(d).slice(0, 1).toUpperCase()}</T>
              {ev ? <Icon name="flag.checkered" color={fg} size={13} glyph="🏁" /> : <T style={{ fontSize: 11, color: fg }}>{minLabel(m)}</T>}
            </Pressable>
          );
        })}
      </Row>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Para el coach: p. ej. llegar fresco a la carrera sin perder la natación del jueves"
        placeholderTextColor={c.muted}
        multiline
        style={{ backgroundColor: c.panel, borderRadius: 10, padding: 10, minHeight: 60, fontSize: 15, color: c.text }}
      />
      {planned > 0 && (
        <T muted small>Ya hay {planned} entreno{planned === 1 ? "" : "s"} esa semana: se quedan salvo lo que la propuesta proponga quitar o cambiar, que decides tú uno a uno.</T>
      )}
      <Pressable onPress={() => start.mutate(canWait)} disabled={start.isPending || !chosenSports.length} style={{ backgroundColor: c.ai, borderRadius: 12, padding: 13, alignItems: "center", opacity: start.isPending || !chosenSports.length ? 0.6 : 1 }}>
        <Row style={{ gap: 6 }}>
          <Icon name="sparkles" color={c.onAi} size={15} glyph="✦" />
          <T bold style={{ color: c.onAi }}>{canWait ? "Preparar al llegar TrainerPlan" : "Preparar propuesta"}</T>
        </Row>
      </Pressable>
      {canWait && (
        <Pressable onPress={() => start.mutate(false)} disabled={start.isPending || !chosenSports.length} hitSlop={6} style={{ alignItems: "center", padding: 4, opacity: start.isPending ? 0.6 : 1 }}>
          <T style={{ color: c.ai }}>Preparar ya</T>
        </Pressable>
      )}
      <T muted small style={{ textAlign: "center" }}>Tarda 1-2 min{planCost}</T>
    </View>
  );
}

function PlanView({ plan, onBack }: { plan: AiPlan; onBack: () => void }) {
  const c = useColors();
  const qc = useQueryClient();
  const content = plan.content as PlanContent | null;
  const [off, setOff] = useState<Set<number>>(new Set());
  const [offR, setOffR] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState("");
  const files = content?.files ?? null;
  const canSave = !!content?.cerebro && (!!files || !!content.weekFile);
  const [save, setSave] = useState(true);
  const removals = content?.removals ?? [];
  const revisions = plan.options.revisions ?? [];
  const project = useClaudeProject();
  const refresh = () => {
    for (const k of ["ai-plans", "calendar", "dashboard", "week", "form", "cerebro-overview"]) void qc.invalidateQueries({ queryKey: [k] });
  };
  const fail = (e: unknown) => Alert.alert("Atleta IA", e instanceof Error ? e.message : String(e));
  const apply = useMutation({
    mutationFn: () =>
      api.ai.plans.apply(
        plan.id,
        (content?.workouts ?? []).map((_, i) => i).filter((i) => !off.has(i)),
        canSave && save,
        removals.map((_, i) => i).filter((i) => !offR.has(i)),
      ),
    onSuccess: (r) => (
      refresh(),
      Alert.alert(
        "Calendario",
        `Añadidos ${r.created}${r.replaced ? `, cambiados ${r.replaced}` : ""}${r.removed ? ` y quitados ${r.removed}` : ""}.${r.cerebro?.prUrl ? " Guardado en el cerebro (PR)." : r.cerebro?.saved ? " Guardado en tu cerebro." : r.cerebro?.error ? ` No se pudo guardar en el cerebro: ${r.cerebro.error}` : ""}`,
      )
    ),
    onError: fail,
  });
  const discard = useMutation({ mutationFn: () => api.ai.plans.discard(plan.id), onSuccess: () => (refresh(), onBack()), onError: fail });
  const again = useMutation({ mutationFn: () => api.ai.plans.start({ ...plan.options, waitForTrainerplan: undefined }), onSuccess: refresh, onError: fail });
  const revise = useMutation({ mutationFn: () => api.ai.plans.revise(plan.id, msg.trim()), onSuccess: () => (setMsg(""), refresh()), onError: fail });
  const back = (
    <Pressable onPress={onBack} hitSlop={8}>
      <T style={{ color: c.accent }}>← Volver al planificador</T>
    </Pressable>
  );

  if (plan.status === "waiting") {
    const o = plan.options;
    const days = (o.availability ?? []).filter((a) => a.minutes != null);
    return (
      <>
        {back}
        <View style={{ backgroundColor: c.aiSoft, borderRadius: 14, padding: 14, gap: 10, borderWidth: 1, borderColor: c.aiBorder }}>
          <Row style={{ gap: 6 }}>
            <Icon name="clock" color={c.ai} size={15} glyph="⏳" />
            <T style={{ fontSize: 13, fontWeight: "700", color: c.ai, textTransform: "uppercase" }}>Esperando a TrainerPlan</T>
          </Row>
          <T style={{ color: c.aiText }}>
            Atleta IA preparará la semana del {fmt.short(plan.weekStart)} al {fmt.short(addDays(plan.weekStart, 6))} en cuanto tu entrenador/a la publique. Se mira cada media hora y te avisa con una notificación.
          </T>
          {o.note ? <T small><T small bold>Para el coach:</T> {o.note}</T> : null}
          {days.length > 0 && <T muted small>Disponibilidad: {days.map((a) => `${fmt.weekdayShort(a.date)} ${minLabel(a.minutes)}`).join(" · ")}</T>}
          <T muted small>También tiene en cuenta el esbozo de la semana que haya en tu bloque actual del cerebro.</T>
          <Button title="Preparar ya" onPress={() => again.mutate()} loading={again.isPending} />
          <Button title="Cancelar" kind="plain" onPress={() => discard.mutate()} loading={discard.isPending} />
        </View>
      </>
    );
  }
  if (plan.status === "generating")
    return (
      <>
        {back}
        <View style={{ backgroundColor: c.aiSoft, borderRadius: 14, padding: 16, gap: 10, alignItems: "center" }}>
          <ActivityIndicator color={c.ai} />
          <T style={{ color: c.aiText, textAlign: "center" }}>
            Atleta IA está {revisions.length && content ? "ajustando" : "planificando"} del {fmt.short(plan.weekStart)} al {fmt.short(addDays(plan.weekStart, 6))}… (1-2 min)
          </T>
          {revisions.length > 0 && <T small>Tú: {revisions.at(-1)!.message}</T>}
        </View>
      </>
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
  const nr = removals.length - offR.size;
  const afinar = COACH_TASKS.find((t) => t.name === "afinar_propuesta")!;
  const applyLabel = [n ? `${n} entreno${n === 1 ? "" : "s"}` : null, nr ? `quitar ${nr}` : null].filter(Boolean).join(" y ");
  const toggle = (set: Set<number>, i: number) => {
    const s = new Set(set);
    if (s.has(i)) s.delete(i);
    else s.add(i);
    return s;
  };
  const check = (on: boolean) => (
    <View style={{ width: 22, height: 22, borderRadius: 11, marginTop: 2, alignItems: "center", justifyContent: "center", backgroundColor: on ? c.accentFill : "transparent", borderWidth: on ? 0 : 1.5, borderColor: c.faint }}>
      {on && <T style={{ color: c.onAccent, fontSize: 12 }}>✓</T>}
    </View>
  );
  return (
    <>
      {back}
      <View style={{ backgroundColor: c.aiSoft, borderRadius: 14, padding: 14, gap: 8, borderWidth: 1, borderColor: c.aiBorder }}>
        <Row>
          <T style={{ fontSize: 13, fontWeight: "700", color: c.ai, textTransform: "uppercase", flex: 1 }}>✦ {content.title}</T>
          {pending ? (
            <Pressable onPress={() => again.mutate()} hitSlop={10}><T style={{ color: c.ai, fontSize: 17 }}>↻</T></Pressable>
          ) : (
            <T small muted>{STATUS[plan.status]}</T>
          )}
        </Row>
        {pending && !!plan.error && <T small style={{ color: c.danger }}>No se pudo ajustar: {plan.error}</T>}
        {!!content.reply && (
          <View style={{ backgroundColor: c.panel, borderRadius: 10, padding: 10 }}>
            <T small bold>Coach</T>
            <Markdown text={content.reply} />
          </View>
        )}
        <Markdown text={content.summary} color={c.aiInk} />
        <Row style={{ alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}><T bold style={{ fontSize: 20 }}>{content.totals.tss}</T><T muted small>TSS nuevo</T></View>
          <View style={{ flex: 1 }}><T bold style={{ fontSize: 20 }}>{hm(content.totals.durationS)}</T><T muted small>Tiempo nuevo</T></View>
          {content.formAt && (
            <View style={{ flex: 1 }}>
              <T bold style={{ fontSize: 20, color: content.formAt.tsb >= 0 ? c.ok : c.warn }}>{content.formAt.tsb > 0 ? "+" : ""}{Math.round(content.formAt.tsb)}</T>
              <T muted small>Forma {content.formAt.event ? "el día del evento" : "el domingo"}</T>
            </View>
          )}
        </Row>
      </View>
      {!!content.review && <Review text={content.review} />}
      {removals.length > 0 && (
        <Card title="Quitar de lo ya planificado">
          {removals.map((r, i) => (
            <Pressable key={r.workoutId} disabled={!pending} onPress={() => setOffR(toggle(offR, i))}>
              <View style={{ flexDirection: "row", gap: 10, paddingVertical: 8, borderTopWidth: i ? 0.5 : 0, borderColor: c.border, opacity: offR.has(i) ? 0.45 : 1 }}>
                <T muted small style={{ width: 34, marginTop: 2 }}>{fmt.weekdayShort(r.date)}</T>
                <View style={{ flex: 1, gap: 2 }}>
                  <Row style={{ gap: 6 }}><SportDot sport={r.sport} /><T bold style={{ flex: 1, textDecorationLine: "line-through" }}>{r.title}</T></Row>
                  {!!r.reason && <T muted small>{r.reason}</T>}
                </View>
                {pending && check(!offR.has(i))}
              </View>
            </Pressable>
          ))}
        </Card>
      )}
      <Card>
        {content.workouts.length === 0 && <T muted>No propone entrenos nuevos para esa semana.</T>}
        {content.workouts.map((w, i) => (
          <Pressable key={i} disabled={!pending} onPress={() => setOff(toggle(off, i))}>
            <View style={{ flexDirection: "row", gap: 10, paddingVertical: 8, borderTopWidth: i ? 0.5 : 0, borderColor: c.border, opacity: off.has(i) ? 0.45 : 1 }}>
              <T muted small style={{ width: 34, marginTop: 2 }}>{fmt.weekdayShort(w.date)}</T>
              <View style={{ flex: 1, gap: 2 }}>
                <Row style={{ gap: 6 }}><SportDot sport={w.sport} /><T bold style={{ flex: 1 }}>{w.title}</T></Row>
                {!!w.replaces && <T small style={{ color: c.aiText }}>Sustituye a «{w.replaces.title}»</T>}
                <T muted small>
                  {SPORT_LABELS[w.sport]} · {w.plannedDurationS ? hm(w.plannedDurationS) : "—"}
                  {w.plannedDistanceM ? ` · ${(w.plannedDistanceM / 1000).toFixed(1).replace(".", ",")} km` : ""} · {w.plannedTss ?? "—"} TSS
                </T>
                {w.structure && <StepsText structure={w.structure} sport={w.sport} />}
                {w.strength && <StrengthLines strength={w.strength} />}
                {!!w.description && <T small>{w.description}</T>}
              </View>
              {pending && check(!off.has(i))}
            </View>
          </Pressable>
        ))}
      </Card>
      {pending && (
        <Card title="¿Algo que cambiar?">
          {revisions.map((r, i) => (
            <View key={i} style={{ gap: 2 }}>
              <T small>Tú: {r.message}</T>
              {!!r.reply && <T muted small>Coach: {r.reply}</T>}
            </View>
          ))}
          <TextInput
            value={msg}
            onChangeText={setMsg}
            placeholder="P. ej. ¿por qué no natación el lunes? La bici del miércoles, por la calle. ¿Un rodaje suave el martes?"
            placeholderTextColor={c.muted}
            multiline
            style={{ backgroundColor: c.bg, borderRadius: 10, padding: 10, minHeight: 70, fontSize: 15, color: c.text }}
          />
          <Button title="✦ Ajustar propuesta" onPress={() => revise.mutate()} loading={revise.isPending} disabled={msg.trim().length < 2} />
          <Button
            title="Afinar con Claude ↗"
            kind="plain"
            onPress={() =>
              void openClaude(`${coachInstruction(afinar, isoWeekLabel(plan.weekStart))}\n\nId de la propuesta: ${plan.id}`, project).then(() => {
                if (project) Alert.alert("Claude", "Tarea copiada: pégala en un chat nuevo de tu proyecto.");
              })
            }
          />
          <T muted small>«Ajustar» lo rehace Atleta IA con lo que le digas (1-2 min, unos 0,30 $). Con Claude lo discutes en el chat con tu suscripción; guarda los cambios en esta propuesta y la aplicas aquí.</T>
        </Card>
      )}
      {pending && canSave && (
        <Row>
          <T small style={{ flex: 1 }}>
            Guardar en el cerebro{content.cerebro?.kind === "github" ? " (PR)" : ""}
            {files ? `: ${[files.weekReview ? "cierre de la semana" : null, files.block ? "bloque actual" : null, files.logEntry ? "log" : null].filter(Boolean).join(", ")}` : ""}
          </T>
          <Switch value={save} onValueChange={setSave} />
        </Row>
      )}
      {!!content.cerebro?.prUrl && (
        <Pressable onPress={() => void Linking.openURL(content.cerebro!.prUrl!)}>
          <T small style={{ color: c.accent }}>Guardado en el cerebro: ver el PR</T>
        </Pressable>
      )}
      {!!content.cerebro?.error && <T small style={{ color: c.danger }}>No se pudo guardar en el cerebro: {content.cerebro.error}</T>}
      {pending ? (
        <>
          <Button title={`Aplicar ${applyLabel || "nada"}${plan.options.respectExisting === false ? " (y quitar lo pendiente)" : ""}`} onPress={() => apply.mutate()} loading={apply.isPending} disabled={!n && !nr} />
          <Button title="Descartar" kind="plain" onPress={() => discard.mutate()} />
        </>
      ) : (
        <Button title="Nueva propuesta" kind="plain" onPress={onBack} />
      )}
    </>
  );
}

function StrengthLines({ strength }: { strength: StrengthWorkout }) {
  const rows = strength.blocks.flatMap((b) => b.exercises);
  return (
    <View style={{ gap: 1 }}>
      {rows.map((e, i) => {
        const first = e.sets[0]!;
        const what = first.reps ? `${first.reps}` : first.durationS ? `${first.durationS}"` : "";
        const load = first.load?.type === "kg" ? ` · ${first.load.value} kg` : first.load?.type === "rir" ? ` · RIR ${first.load.value}` : "";
        return (
          <T key={i} muted small>
            {String.fromCharCode(65 + i)}. {e.name ?? e.exerciseId} · {e.sets.length} × {what}{load}
          </T>
        );
      })}
    </View>
  );
}

function Review({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)}>
        <Row>
          <T bold style={{ flex: 1 }}>Cierre de la semana anterior</T>
          <T muted>{open ? "▾" : "▸"}</T>
        </Row>
      </Pressable>
      {open && <Markdown text={text} />}
    </Card>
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
