import type { FormReport } from "@trainiq/client";
import { formChart, formScaleAt, formScaleSteps, formStatus } from "@trainiq/core";
import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, G, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { fmt } from "../lib/format";
import { useColors } from "../lib/theme";
import { Key, Keys } from "./GarminHome";
import { useWeekColors } from "./Week";
import { T } from "./ui";

const H = 186;
/** Sitio encima de la montaña para los nombres de las carreras. */
const HEAD = 26;
const BAND = 60;

export const signed = (x: number, d = 0) => `${x > 0 ? "+" : ""}${x.toFixed(d)}`.replace("-", "−").replace(".", ",");

/** Dónde cae la forma de hoy entre «sobrecarga» y «transición». */
export function FormScale({ tsb }: { tsb: number }) {
  const c = useColors();
  const k = useWeekColors();
  const now = formStatus(tsb);
  const steps = formScaleSteps();
  return (
    <View style={{ gap: 4 }}>
      <View style={{ height: 18, justifyContent: "center" }}>
        <View style={{ flexDirection: "row", gap: 3 }}>
          {steps.map((s) => <View key={s.status} style={{ flex: s.span, height: 8, borderRadius: 4, backgroundColor: s.color, opacity: s.status === now ? 1 : 0.4 }} />)}
        </View>
        <View style={{ position: "absolute", left: `${formScaleAt(tsb) * 100}%`, marginLeft: -2.5, width: 5, height: 18, borderRadius: 2.5, backgroundColor: c.text, borderWidth: 1, borderColor: c.bg }} />
      </View>
      <View style={{ flexDirection: "row", gap: 3 }}>
        {steps.map((s) => (
          <T key={s.status} numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ flex: s.span, fontSize: 11, letterSpacing: -0.2, color: s.status === now ? c.text : k.sub, fontWeight: s.status === now ? "700" : "400" }}>{s.label}</T>
        ))}
      </View>
    </View>
  );
}

/** Evolución y proyección: el estado físico como una montaña, la fatiga encima y la forma en su banda. */
export function FormRidge({ r, width }: { r: FormReport; width: number }) {
  const c = useColors();
  const k = useWeekColors();
  const g = useMemo(() => formChart(r.pmc, r.today, width, H, BAND), [r, width]);
  if (r.pmc.length < 2) return null;
  const now = g.at(r.today);
  const line = (d: string, stroke: string, w: number, dashed: boolean) => (d ? <Path d={d} fill="none" stroke={stroke} strokeWidth={w} strokeDasharray={dashed ? "5 5" : undefined} /> : null);
  // Los nombres de las carreras, en dos alturas; el que no cabe se queda solo con su línea.
  const ends = [0, 0];
  const events = r.events.flatMap((e) => {
    const at = g.at(e.date);
    if (at == null) return [];
    const x = at * width;
    const lane = ends.findIndex((end) => x - (16 + e.name.length * 7) >= end);
    if (lane >= 0) ends[lane] = x;
    return [{ ...e, x, lane }];
  });
  return (
    <View
      style={{ marginHorizontal: -16 }}
      accessible
      accessibilityLabel={`Evolución: estado físico de ${Math.round(r.pmc[0]!.ctl)} a ${Math.round(r.form.ctl)}; fatiga, ${Math.round(r.form.atl)}. ${events.map((e) => `${e.name}, ${fmt.short(e.date)}${e.projected ? `, forma prevista ${signed(e.projected.tsb)}` : ""}`).join(". ")}`}
    >
      <View style={{ paddingHorizontal: 16, paddingBottom: 6 }}>
        <Keys><Key color={c.accent}>Estado físico</Key><Key color={k.atl}>Fatiga</Key><T small>Discontinua: con lo planificado</T></Keys>
      </View>
      <View style={{ height: H + HEAD }}>
        <Svg width={width} height={H + HEAD}>
          <Defs><LinearGradient id="forma" x2="0" y2="1"><Stop stopColor={c.accent} stopOpacity={0.6} /><Stop offset="1" stopColor={c.accent} stopOpacity={0.08} /></LinearGradient></Defs>
          <G y={HEAD}>
            <Path d={g.past.area} fill="url(#forma)" />
            {g.next.area ? <Path d={g.next.area} fill="url(#forma)" opacity={0.35} /> : null}
            {line(g.past.atl, k.atl, 1.6, false)}
            {line(g.next.atl, k.atl, 1.6, true)}
            {line(g.past.ctl, c.accent, 2.6, false)}
            {line(g.next.ctl, c.accent, 2.6, true)}
          </G>
          {now != null && now < 0.995 && <Line x1={now * width} x2={now * width} y1={HEAD + 34} y2={H + HEAD} stroke={c.text} strokeWidth={1} />}
          {events.map((e) => <Line key={e.id} x1={e.x} x2={e.x} y1={2} y2={H + HEAD} stroke={c.accent} strokeWidth={2} />)}
        </Svg>
        {now != null && now < 0.995 && <T small bold maxFontSizeMultiplier={1.2} style={{ position: "absolute", bottom: 6, right: width * (1 - now) + 6 }}>Hoy</T>}
        {events.map((e) => e.lane >= 0 && (
          <View key={e.id} style={{ position: "absolute", top: e.lane * 34, right: width - e.x + 6, alignItems: "flex-end" }}>
            <T small bold maxFontSizeMultiplier={1.1}>{e.name}</T>
            <T maxFontSizeMultiplier={1.1} style={{ fontSize: 11.5, color: k.sub }}>{fmt.short(e.date)}{e.projected ? ` · forma ${signed(e.projected.tsb)}` : ""}</T>
          </View>
        ))}
      </View>
      <View style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
        <Keys><Key color={k.tsb}>Forma</Key><T small>en verde, la ideal para competir</T></Keys>
      </View>
      <Svg width={width} height={BAND}>
        <Rect width={width} y={g.ideal.y} height={g.ideal.height} fill={c.ok} opacity={0.22} />
        {line(g.tsb, k.tsb, 2.2, false)}
      </Svg>
      <View style={{ height: 18 }}>
        {g.months.map((m) => <T key={m.date} maxFontSizeMultiplier={1.1} style={[StyleSheet.absoluteFill, { left: Math.max(16, m.x * width), fontSize: 12, color: k.sub }]}>{fmt.month(m.date).split(" ")[0]}</T>)}
      </View>
    </View>
  );
}
