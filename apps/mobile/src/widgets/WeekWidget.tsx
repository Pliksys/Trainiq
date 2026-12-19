import { AccessoryWidgetBackground, Capsule, Circle, Gauge, HStack, Image, Link, ProgressView, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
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
  tint,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import type { WeekWidgetProps } from "@trainiq/core";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

/**
 * Widget «Semana» (mediano, grande y redondo de la pantalla de bloqueo). Boceto aprobado en
 * project-files/bocetos/widgets-mas.html. Datos de `buildWeekWidget` (@trainiq/core).
 *
 * Como en TodayWidget: con la directiva 'widget' la función corre aislada en la extensión de
 * iOS. Nada de fuera; los componentes y modificadores de @expo/ui son globales con estos
 * nombres (no renombrar los imports).
 */
const WeekWidget = (props: WeekWidgetProps, env: WidgetEnvironment) => {
  "widget";
  const dark = env.colorScheme === "dark";
  const c = dark
    ? { bg: "#121e33", text: "#e6edf7", muted: "#8a9ab5", faint: "#4a5b7a", chip: "#1b2a44", accent: "#22d3ee", todayBg: "#1b2a44", live: "#18e88f", line: "#1f2d47" }
    : { bg: "#ffffff", text: "#0f1b2d", muted: "#64748b", faint: "#b4bdc9", chip: "#eef2f6", accent: "#0891b2", todayBg: "#eef2f6", live: "#18e88f", line: "#eef2f6" };
  const family = env.widgetFamily;
  const url = "trainiq://semana";

  const Txt = (p: { children: string; size: number; weight?: "regular" | "semibold" | "bold" | "heavy"; color?: string }) => (
    <Text modifiers={[font({ size: p.size, weight: p.weight ?? "regular" }), foregroundStyle(p.color ?? c.text), lineLimit(1), monospacedDigit()]}>{p.children}</Text>
  );

  // ── Pantalla de bloqueo: anillo con el TSS hecho frente al planificado ──
  // El texto va encima: en los widgets, Gauge no pinta sus etiquetas.
  if (family === "accessoryCircular") {
    return (
      <ZStack modifiers={[containerBackground("#00000000", "widget"), widgetURL(url)]}>
        <AccessoryWidgetBackground />
        {props.signedIn ? (
          <ZStack>
            <Gauge value={props.pct} min={0} max={1} modifiers={[gaugeStyle("circularCapacity")]} />
            <VStack spacing={0}>
              <Text modifiers={[font({ size: 14, weight: "heavy" }), lineLimit(1), monospacedDigit()]}>{props.pctText}</Text>
              <Text modifiers={[font({ size: 7.5, weight: "bold" }), lineLimit(1)]}>SEMANA</Text>
            </VStack>
          </ZStack>
        ) : (
          <Text modifiers={[font({ size: 12, weight: "bold" })]}>Semana</Text>
        )}
      </ZStack>
    );
  }

  const root = [containerBackground(c.bg, "widget"), widgetURL(url)];

  if (!props.signedIn) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" })]}>
        <Txt size={11} weight="bold" color={c.muted}>SEMANA</Txt>
        <Spacer />
        <Text modifiers={[font({ size: 12 }), foregroundStyle(c.muted), lineLimit(3)]}>Abre la app e inicia sesión para ver tu semana.</Text>
      </VStack>
    );
  }

  const header = (
    <VStack alignment="leading" spacing={2}>
      <HStack spacing={6}>
        <Txt size={10.5} weight="bold" color={c.muted}>{props.header}</Txt>
        <Spacer />
        <Text modifiers={[font({ size: 10.5, weight: "bold" }), foregroundStyle(c.muted), padding({ horizontal: 7, vertical: 2 }), background(c.chip, shapes.capsule())]}>{props.doneText}</Text>
      </HStack>
      <HStack alignment="firstTextBaseline" spacing={5}>
        <Txt size={20} weight="heavy">{String(props.tssDone)}</Txt>
        <Txt size={11.5} color={c.muted}>{props.tssPlanned > 0 ? `de ${props.tssPlanned} TSS · ${props.hours}` : `TSS · ${props.hours}`}</Txt>
      </HStack>
    </VStack>
  );

  // Relleno hecho, hueco pendiente, rojo no hecho.
  const Dot = (p: { color: string; state: string }) => (
    <Image systemName={p.state === "planned" ? "circle" : "circle.fill"} size={7} color={p.state === "missed" ? "#dc2626" : p.color} />
  );

  // ── Mediano: los 7 días con un punto por entreno ──────────────────────────────────
  if (family !== "systemLarge") {
    return (
      <VStack alignment="leading" spacing={0} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" })]}>
        {header}
        <Spacer />
        <HStack spacing={0}>
          {props.days.map((d) => (
            <VStack
              key={d.letter}
              spacing={3}
              modifiers={[frame({ maxWidth: 10000 }), padding({ vertical: 4 }), background(d.today ? c.todayBg : "#00000000", shapes.roundedRectangle({ cornerRadius: 8 }))]}
            >
              <Txt size={9.5} weight="bold" color={d.today ? c.accent : c.muted}>{d.letter}</Txt>
              <Txt size={13} weight="heavy" color={d.today ? c.accent : c.text}>{d.num}</Txt>
              <VStack spacing={2} modifiers={[frame({ height: 25, alignment: "top" })]}>
                {d.dots.map((dot, i) => (
                  <Dot key={String(i)} color={dot.color} state={dot.state} />
                ))}
              </VStack>
            </VStack>
          ))}
        </HStack>
      </VStack>
    );
  }

  // ── Grande: un entreno por fila ────────────────────────────────────────────────────
  return (
    <VStack alignment="leading" spacing={0} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" })]}>
      {header}
      <VStack modifiers={[padding({ top: 4, bottom: 6 })]}>
        <ProgressView value={props.pct} modifiers={[tint(c.live)]} />
      </VStack>
      <VStack alignment="leading" spacing={5}>
        {props.rows.map((r) => (
          <Link key={r.key} destination={r.url}>
            <HStack spacing={7}>
              <VStack alignment="leading" modifiers={[frame({ width: 28, alignment: "leading" })]}>
                <Txt size={10.5} weight="bold" color={r.today ? c.accent : c.muted}>{r.day}</Txt>
              </VStack>
              <Circle modifiers={[frame({ width: 7, height: 7 }), foregroundStyle(r.color)]} />
              <Txt size={12}>{r.title}</Txt>
              <Spacer />
              <Txt size={11} color={c.muted}>{r.dur}</Txt>
              {r.state === "completed" ? (
                <Image systemName="checkmark.circle.fill" size={15} color={r.stateColor} />
              ) : r.state === "missed" ? (
                <Image systemName="xmark.circle.fill" size={15} color={r.stateColor} />
              ) : (
                <Image systemName="circle" size={15} color={c.faint} />
              )}
            </HStack>
          </Link>
        ))}
        {props.moreRows > 0 ? <Txt size={10.5} weight="bold" color={c.accent}>{`+${props.moreRows} más`}</Txt> : null}
      </VStack>
      <Spacer />
      <HStack spacing={9}>
        {props.sports.map((s) => (
          <HStack key={s.label} spacing={3}>
            <Capsule modifiers={[frame({ width: 8, height: 2.5 }), foregroundStyle(s.color)]} />
            <Txt size={10} color={c.muted}>{`${s.label} ${s.dur}`}</Txt>
          </HStack>
        ))}
      </HStack>
    </VStack>
  );
};

// Hasta que la app escriba los datos. Es SIGNED_OUT_WEEK_WIDGET de @trainiq/core, copiado (este
// fichero solo importa tipos). Sin ningún null: UserDefaults no los admite.
const INITIAL: WeekWidgetProps = {
  signedIn: false,
  header: "",
  tssDone: 0,
  tssPlanned: 0,
  hours: "",
  doneText: "",
  pct: 0,
  pctText: "0%",
  days: [],
  rows: [],
  moreRows: 0,
  sports: [],
};

export default createWidget("WeekWidget", WeekWidget, INITIAL);
