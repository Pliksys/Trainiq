import { FORM_LEGEND, FORM_STATES, SPORT_LABELS, formatDuration, outlookRest } from "@trainiq/core";
import type { FormReport } from "@trainiq/client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { AiCard } from "../../../components/AiCard";
import { FormRidge, FormScale, signed } from "../../../components/FormRidge";
import { SceneScreen } from "../../../components/home/Terrain";
import { Card, ErrorText, Loading, Row, Screen, SportDot, T } from "../../../components/ui";
import { useWeekColors } from "../../../components/Week";
import { api } from "../../../lib/api";
import { fmt } from "../../../lib/format";
import { sportColor, useColors } from "../../../lib/theme";

const d1 = (x: number) => x.toFixed(1).replace(".", ",");
const hm = (s: number) => formatDuration(s).replace(/:\d\d$/, "");

/** Forma, sobre el relieve: cómo estás, la evolución como una montaña, los eventos y la IA. */
export default function Forma() {
  const c = useColors();
  const k = useWeekColors();
  const { width } = useWindowDimensions();
  const OUTLOOK = { good: c.ok, tired: k.tsb, too_fresh: k.tsb, unknown: c.muted } as const;
  const q = useQuery({ queryKey: ["form"], queryFn: api.form });
  if (q.isPending) return <Loading />;
  if (q.error) return <Screen onRefresh={q.refetch}><ErrorText error={q.error} /></Screen>;
  const r = q.data;
  const st = FORM_STATES[r.form.status];
  const big = (label: string, value: string, color: string) => (
    <View>
      <T style={{ fontSize: 20, fontWeight: "700", color }}>{value}</T>
      <T small>{label}</T>
    </View>
  );
  return (
    <SceneScreen onRefresh={q.refetch} refreshing={q.isRefetching}>
      <View style={{ gap: 12 }}>
        <View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <T maxFontSizeMultiplier={1.2} style={{ fontSize: 60, lineHeight: 64, fontWeight: "800", letterSpacing: -2, color: k.tsb }}>{signed(r.form.tsb)}</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: `${c.panel}e6`, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 }}>
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: st.color }} />
              <T small bold>{st.label}</T>
            </View>
          </View>
          <T small>Forma (TSB) de hoy</T>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 20, rowGap: 6 }}>
          {big("Estado físico (CTL)", d1(r.form.ctl), c.accent)}
          {big("Fatiga (ATL)", d1(r.form.atl), k.atl)}
          {big("por semana", signed(r.form.rampRate, 1), c.text)}
        </View>
        <FormScale tsb={r.form.tsb} />
        <T style={{ fontSize: 15, lineHeight: 21 }}>{r.form.summary}</T>
      </View>

      <FormRidge r={r} width={width} />

      <AiCard kind="form" title="Coach IA" />

      {r.events.length > 0 && (
        <Card>
          <T bold>Cómo llegas</T>
          {r.events.map((e) => (
            <View key={e.id} style={{ gap: 2, paddingTop: 2 }}>
              <Row>
                <T bold style={{ flex: 1 }}>{e.name}{e.priority ? ` · ${e.priority}` : ""}</T>
                <T muted small>{fmt.short(e.date)} · {e.daysToGo} días</T>
              </Row>
              <T small>
                {e.projected && <T small bold style={{ color: OUTLOOK[e.outlook.level] }}>forma {signed(e.projected.tsb)}  </T>}
                {outlookRest(e.outlook.text)}
              </T>
              {e.goal ? <T muted small>Objetivo: {e.goal}</T> : null}
            </View>
          ))}
        </Card>
      )}

      <Recovery r={r} />

      {r.loadBySport.length > 0 && (
        <Card>
          <T bold>Carga por deporte <T muted small>· 4 semanas</T></T>
          {r.loadBySport.map((s) => (
            <View key={s.sport} style={{ gap: 5 }}>
              <Row>
                <SportDot sport={s.sport} />
                <T small style={{ flex: 1 }}>{SPORT_LABELS[s.sport]}</T>
                <T muted small>{hm(s.durationS)} · <T small bold>{Math.round(s.tss)}</T> TSS</T>
              </Row>
              <View style={{ height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: c.border }}>
                <View style={{ height: 6, borderRadius: 3, width: `${(s.tss / Math.max(1, ...r.loadBySport.map((x) => x.tss))) * 100}%`, backgroundColor: sportColor(s.sport) }} />
              </View>
            </View>
          ))}
        </Card>
      )}

      <Card>
        <T bold>Qué es cada cosa</T>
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
    </SceneScreen>
  );
}

const HRV_OUT = new Set(["UNBALANCED", "LOW", "POOR"]);

/** Las últimas noches: la barra es lo que se durmió y encima va la VFC. Al tocar una, todos sus datos. */
function Recovery({ r }: { r: FormReport }) {
  const c = useColors();
  const k = useWeekColors();
  const [pick, setPick] = useState<string | null>(null);
  const nights = r.recovery.slice(0, 10).reverse();
  if (!nights.length) return null;
  const m = nights.find((x) => x.date === pick) ?? nights.at(-1)!;
  const max = Math.max(8 * 3600, ...nights.map((x) => x.sleepSeconds ?? 0));
  const facts = [
    m.sleepSeconds && `sueño ${hm(m.sleepSeconds)} h${m.sleepScore ? ` (${m.sleepScore})` : ""}`,
    m.hrvLastNight && `VFC ${m.hrvLastNight} ms${m.hrvWeeklyAvg ? `, media ${m.hrvWeeklyAvg}` : ""}`,
    m.restingHr && `reposo ${m.restingHr} ppm`,
    m.bodyBatteryHigh && `Body Battery ${m.bodyBatteryHigh}`,
  ].filter(Boolean);
  return (
    <Card>
      <T bold>Recuperación</T>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {nights.map((x) => (
          <Pressable key={x.date} onPress={() => setPick(x.date)} accessibilityRole="button" accessibilityState={{ selected: x === m }} accessibilityLabel={fmt.dayLong(x.date)} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", gap: 3, height: 108, borderRadius: 7, paddingVertical: 4, backgroundColor: x === m ? c.panel2 : "transparent" }}>
            <T maxFontSizeMultiplier={1.1} style={{ fontSize: 12, fontWeight: "700", color: x.hrvStatus && HRV_OUT.has(x.hrvStatus) ? k.tsb : c.ok }}>{x.hrvLastNight ?? "—"}</T>
            <View style={{ alignSelf: "stretch", marginHorizontal: 2, height: ((x.sleepSeconds ?? 0) / max) * 60, borderRadius: 4, backgroundColor: "#a855f7", opacity: x === m ? 1 : 0.6 }} />
            <T muted maxFontSizeMultiplier={1.1} style={{ fontSize: 11 }}>{Number(x.date.slice(8))}</T>
          </Pressable>
        ))}
      </View>
      <T small><T small bold>{fmt.short(m.date)}</T>: {facts.join(" · ") || "sin datos"}</T>
      <T muted small>Barra: horas de sueño. Encima, la VFC (en ámbar, fuera de tu rango). De Garmin.</T>
    </Card>
  );
}
