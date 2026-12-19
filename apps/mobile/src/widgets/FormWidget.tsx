import { AccessoryWidgetBackground, Chart, Gauge, HStack, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  lineLimit,
  monospacedDigit,
  padding,
  shapes,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import type { FormWidgetProps } from "@trainiq/core";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

/**
 * Widget «Forma» (pequeño, mediano y redondo de la pantalla de bloqueo). Boceto aprobado en
 * project-files/bocetos/widgets-mas.html. Datos de `buildFormWidget` (@trainiq/core).
 *
 * Como en TodayWidget: con la directiva 'widget' la función corre aislada en la extensión de
 * iOS. Nada de fuera; los componentes y modificadores de @expo/ui son globales con estos
 * nombres (no renombrar los imports).
 */
const FormWidget = (props: FormWidgetProps, env: WidgetEnvironment) => {
  "widget";
  const dark = env.colorScheme === "dark";
  const c = dark
    ? { bg: "#121e33", text: "#e6edf7", muted: "#8a9ab5", chip: "#1b2a44", ctl: "#22d3ee", atl: "#f472b6", tsb: "#fbbf24" }
    : { bg: "#ffffff", text: "#0f1b2d", muted: "#64748b", chip: "#eef2f6", ctl: "#0891b2", atl: "#db2777", tsb: "#d97706" };
  const family = env.widgetFamily;
  const url = "trainiq://forma";

  const Txt = (p: { children: string; size: number; weight?: "regular" | "semibold" | "bold" | "heavy"; color?: string }) => (
    <Text modifiers={[font({ size: p.size, weight: p.weight ?? "regular" }), foregroundStyle(p.color ?? c.text), lineLimit(1), monospacedDigit()]}>{p.children}</Text>
  );

  // ── Pantalla de bloqueo: anillo con el TSB ──
  // El texto va encima: en los widgets, Gauge no pinta sus etiquetas.
  if (family === "accessoryCircular") {
    return (
      <ZStack modifiers={[containerBackground("#00000000", "widget"), widgetURL(url)]}>
        <AccessoryWidgetBackground />
        {props.signedIn ? (
          <ZStack>
            <Gauge value={props.ring} min={0} max={1} modifiers={[gaugeStyle("circular")]} />
            <VStack spacing={0}>
              <Text modifiers={[font({ size: 14, weight: "heavy" }), lineLimit(1), monospacedDigit()]}>{props.tsbText}</Text>
              <Text modifiers={[font({ size: 7.5, weight: "bold" }), lineLimit(1)]}>FORMA</Text>
            </VStack>
          </ZStack>
        ) : (
          <Text modifiers={[font({ size: 12, weight: "bold" })]}>Forma</Text>
        )}
      </ZStack>
    );
  }

  const root = [containerBackground(c.bg, "widget"), widgetURL(url)];

  if (!props.signedIn) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" })]}>
        <Txt size={11} weight="bold" color={c.muted}>FORMA</Txt>
        <Spacer />
        <Text modifiers={[font({ size: 12 }), foregroundStyle(c.muted), lineLimit(3)]}>Abre la app e inicia sesión para ver tu forma.</Text>
      </VStack>
    );
  }

  const Status = () => (
    <Text modifiers={[font({ size: 10.5, weight: "bold" }), foregroundStyle(props.color), padding({ horizontal: 7, vertical: 2 }), background(dark ? c.chip : `${props.color}1f`, shapes.capsule())]}>{props.label}</Text>
  );

  // Cada línea es un gráfico aparte, superpuestos con la misma escala: dos reglas invisibles
  // en el mínimo y el máximo fijan el eje y, y todos van del punto 0 al último en el eje x.
  // Lo previsto se ve punteado: encima, otro gráfico con puntos del color del fondo entre
  // cada día previsto «agujerea» la línea.
  const clear = "#00000000";
  const scale = [
    { x: 0, y: props.min, color: clear },
    { x: 1, y: props.max, color: clear },
  ];
  const last = props.ctlSeries.length - 1;
  const Line = (p: { values: number[]; color: string; width: number }) => {
    const data = p.values.map((y, x) => ({ x, y }));
    const holes = [{ x: 0, y: p.values[0] ?? 0, color: clear }, { x: last, y: p.values[last] ?? 0, color: clear }];
    for (let x = Math.max(0, props.split - 1); x < last; x++) holes.push({ x: x + 0.5, y: ((p.values[x] ?? 0) + (p.values[x + 1] ?? 0)) / 2, color: c.bg });
    return (
      <ZStack>
        <Chart type="line" data={data} showGrid={false} animate={false} referenceLines={scale} lineStyle={{ color: p.color, width: p.width }} />
        {props.split <= last ? (
          <Chart type="point" data={holes} showGrid={false} animate={false} referenceLines={scale} pointStyle={{ pointStyle: "circle", pointSize: p.width * p.width * 4 }} />
        ) : null}
      </ZStack>
    );
  };

  // ── Mediano ──────────────────────────────────────────────────────────────────────
  if (family === "systemMedium") {
    return (
      <HStack alignment="top" spacing={12} modifiers={[...root]}>
        <VStack alignment="leading" spacing={0} modifiers={[frame({ minWidth: 92, maxWidth: 92, maxHeight: 10000, alignment: "topLeading" })]}>
          <Txt size={10.5} weight="bold" color={c.muted}>{`FORMA · ${props.dayLabel.toUpperCase()}`}</Txt>
          <Spacer />
          <Txt size={24} weight="heavy" color={c.ctl}>{String(props.ctl)}</Txt>
          <Txt size={9} weight="bold" color={c.muted}>FITNESS</Txt>
          <HStack spacing={10} modifiers={[padding({ top: 4 })]}>
            <VStack alignment="leading" spacing={0}>
              <Txt size={18} weight="heavy" color={c.atl}>{String(props.atl)}</Txt>
              <Txt size={9} weight="bold" color={c.muted}>FATIGA</Txt>
            </VStack>
            <VStack alignment="leading" spacing={0}>
              <Txt size={18} weight="heavy" color={c.tsb}>{props.tsbText}</Txt>
              <Txt size={9} weight="bold" color={c.muted}>FORMA</Txt>
            </VStack>
          </HStack>
        </VStack>
        <VStack alignment="trailing" spacing={4} modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topTrailing" })]}>
          <Status />
          <ZStack modifiers={[frame({ maxWidth: 10000, maxHeight: 10000 })]}>
            <Line values={props.tsbSeries} color={c.tsb} width={1.6} />
            <Line values={props.atlSeries} color={c.atl} width={1.6} />
            <Line values={props.ctlSeries} color={c.ctl} width={2.2} />
          </ZStack>
          <HStack spacing={8}>
            <Txt size={9.5} weight="semibold" color={c.ctl}>— CTL</Txt>
            <Txt size={9.5} weight="semibold" color={c.atl}>— ATL</Txt>
            <Txt size={9.5} weight="semibold" color={c.tsb}>— TSB</Txt>
            <Spacer />
            <Txt size={9.5} color={c.muted}>6 sem.</Txt>
          </HStack>
        </VStack>
      </HStack>
    );
  }

  // ── Pequeño ──────────────────────────────────────────────────────────────────────
  return (
    <VStack alignment="leading" spacing={0} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" })]}>
      <HStack spacing={6}>
        <Txt size={11} weight="bold" color={c.muted}>FORMA</Txt>
        <Spacer />
        <Status />
      </HStack>
      <Txt size={30} weight="heavy" color={c.tsb}>{props.tsbText}</Txt>
      <HStack spacing={4}>
        <Txt size={11.5} color={c.muted}>CTL</Txt>
        <Txt size={11.5} weight="bold">{String(props.ctl)}</Txt>
        <Txt size={11.5} color={c.muted}>· ATL</Txt>
        <Txt size={11.5} weight="bold">{String(props.atl)}</Txt>
      </HStack>
      <Spacer />
      <ZStack modifiers={[frame({ maxWidth: 10000, minHeight: 34, maxHeight: 34 })]}>
        <Line values={props.ctlSeries} color={c.ctl} width={2} />
      </ZStack>
    </VStack>
  );
};

// Hasta que la app escriba los datos. Es SIGNED_OUT_FORM_WIDGET de @trainiq/core, copiado (este
// fichero solo importa tipos). Sin ningún null: UserDefaults no los admite.
const INITIAL: FormWidgetProps = {
  signedIn: false,
  dayLabel: "",
  ctl: 0,
  atl: 0,
  tsb: 0,
  tsbText: "0",
  status: "neutral",
  label: "",
  color: "#64748b",
  ctlSeries: [],
  atlSeries: [],
  tsbSeries: [],
  split: 0,
  min: 0,
  max: 1,
  ring: 0,
};

export default createWidget("FormWidget", FormWidget, INITIAL);
