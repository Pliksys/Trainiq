import { FORM_LEGEND, FORM_STATES, SPORT_LABELS, formatDuration } from "@trainiq/core";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { AiCard } from "../../../components/AiCard";
import { PmcChart } from "../../../components/PmcChart";
import { Card, ErrorText, Loading, Row, Screen, SportDot, Stat, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { fmt } from "../../../lib/format";
import { useColors } from "../../../lib/theme";
import { Icon } from "../../../components/Icon";

const d1 = (x: number) => x.toFixed(1).replace(".", ",");

/** Forma: estado de hoy, evolución y proyección, eventos, Coach IA, recuperación y leyenda. */
export default function Forma() {
  const c = useColors();
  const OUTLOOK = { good: c.ok, tired: c.warn, too_fresh: c.warn, unknown: c.muted } as const;
  const q = useQuery({ queryKey: ["form"], queryFn: api.form });
  if (q.isPending) return <Loading />;
  if (q.error) return <Screen onRefresh={q.refetch}><ErrorText error={q.error} /></Screen>;
  const r = q.data;
  const st = FORM_STATES[r.form.status];
  const pmc = r.pmc.filter((p) => p.date >= r.pmc[Math.max(0, r.pmc.findIndex((x) => x.date === r.today) - 56)]!.date);
  return (
    <Screen onRefresh={q.refetch} refreshing={q.isRefetching}>
      <Card>
        <Row style={{ alignItems: "flex-start" }}>
          <Stat label="Fitness (CTL)" value={d1(r.form.ctl)} color={c.accent} />
          <Stat label="Fatiga (ATL)" value={d1(r.form.atl)} color="#db2777" />
          <Stat label="Forma (TSB)" value={d1(r.form.tsb)} color={c.warn} />
        </Row>
        <View style={{ alignSelf: "flex-start", backgroundColor: `${st.color}1f`, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 }}>
          <T small bold style={{ color: st.color }}>{st.label}</T>
        </View>
        <T>{r.form.summary}</T>
      </Card>

      <Card title="Evolución y proyección">
        <PmcChart data={pmc} today={r.today} height={150} tsb events={r.events.map((e) => ({ date: e.date, name: e.name }))} />
        <T muted small>Continua: real · discontinua: con lo planificado. Naranja: forma.</T>
      </Card>

      {r.events.length > 0 && (
        <Card title={r.events.length > 1 ? "Próximos eventos" : "Próximo evento"}>
          {r.events.map((e) => (
            <View key={e.id} style={{ gap: 2 }}>
              <T bold>
                {e.name}
                {e.priority ? ` · ${e.priority}` : ""}
                <T muted> · {fmt.short(e.date)} ({e.daysToGo} días)</T>
              </T>
              <T small style={{ color: OUTLOOK[e.outlook.level] }}>{e.outlook.text}</T>
              {e.goal ? <T muted small>Objetivo: {e.goal}</T> : null}
            </View>
          ))}
        </Card>
      )}

      <AiCard kind="form" title="Coach IA" />

      {r.recovery.length > 0 && (
        <Card title="Recuperación">
          {r.recovery.slice(0, 5).map((m) => (
            <Row key={m.date} style={{ justifyContent: "space-between" }}>
              <T muted small style={{ width: 70 }}>{fmt.short(m.date)}</T>
              <T small style={{ flex: 1 }}>Sueño {m.sleepSeconds ? formatDuration(m.sleepSeconds).replace(/:\d\d$/, "") : "—"}</T>
              <T small style={{ flex: 1 }}>VFC {m.hrvLastNight ?? "—"}</T>
              <T small style={{ flex: 1 }}>FC {m.restingHr ?? "—"}</T>
            </Row>
          ))}
        </Card>
      )}

      {r.loadBySport.length > 0 && (
        <Card title="Carga por deporte · 4 semanas">
          {r.loadBySport.map((s) => (
            <Row key={s.sport}>
              <SportDot sport={s.sport} />
              <T style={{ flex: 1 }}>{SPORT_LABELS[s.sport]}</T>
              <T muted small>{formatDuration(s.durationS).replace(/:\d\d$/, "")} · </T>
              <T small bold>{Math.round(s.tss)} TSS</T>
            </Row>
          ))}
        </Card>
      )}

      <Card title="Qué es cada cosa">
        {FORM_LEGEND.map((l) => (
          <Row key={l.key} style={{ alignItems: "flex-start" }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: l.color, marginTop: 5 }} />
            <T small style={{ flex: 1 }}>
              <T small bold>{l.label}: </T>
              {l.text}
            </T>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}
