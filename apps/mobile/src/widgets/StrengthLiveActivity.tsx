import { HStack, Image, ProgressView, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  activityBackgroundTint,
  background,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  multilineTextAlignment,
  padding,
  shapes,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { StrengthLiveProps } from "@trainiq/core";
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";

/**
 * Live Activity del modo entreno de fuerza: pantalla de bloqueo y Dynamic Island. Boceto
 * aprobado en project-files/bocetos/widgets-mas.html. La app la empieza, actualiza y termina
 * desde `lib/liveActivity.ts` con `strengthLiveProps` (@trainiq/core).
 *
 * Las cuentas (descanso hacia atrás, tiempo del entreno hacia delante) las lleva iOS: corren
 * aunque la app esté cerrada. Al acabar el descanso la actividad caduca (`staleDate`) y vuelve
 * a enseñar el tiempo del entreno.
 *
 * Como en los widgets: con la directiva 'widget' la función corre aislada. Nada de fuera.
 */
const StrengthLiveActivity = (props: StrengthLiveProps, env: LiveActivityEnvironment) => {
  "widget";
  const dark = env.colorScheme === "dark";
  const c = dark
    ? { bg: "#121e33", text: "#e6edf7", muted: "#8a9ab5", live: "#18e88f", track: "#1f2d47" }
    : { bg: "#ffffff", text: "#0f1b2d", muted: "#64748b", live: "#047857", track: "#e2e8f0" };
  // En la Dynamic Island el fondo siempre es negro.
  const island = { text: "#ffffff", muted: "#9aa4b2", live: "#18e88f" };
  const purple = "#a855f7";

  const resting = props.restUntil > 0 && !env.isStale;
  const timer = (size: number, color: string, align: "leading" | "trailing" = "trailing") =>
    resting ? (
      <Text
        timerInterval={{ lower: new Date(props.restUntil - props.restTotal * 1000), upper: new Date(props.restUntil) }}
        countsDown
        modifiers={[font({ size, weight: "heavy" }), foregroundStyle(color), monospacedDigit(), multilineTextAlignment(align), lineLimit(1)]}
      />
    ) : (
      <Text
        timerInterval={{ lower: new Date(props.clockFrom), upper: new Date(props.clockFrom + 24 * 3600_000) }}
        countsDown={false}
        {...(props.pausedAt ? { pauseTime: new Date(props.pausedAt) } : {})}
        modifiers={[font({ size, weight: "heavy" }), foregroundStyle(color), monospacedDigit(), multilineTextAlignment(align), lineLimit(1)]}
      />
    );
  const timerLabel = resting ? "Descanso" : props.pausedAt ? "En pausa" : "Tiempo";

  const Icon = (p: { size: number }) => (
    <ZStack modifiers={[frame({ width: p.size, height: p.size }), background(purple, shapes.roundedRectangle({ cornerRadius: p.size * 0.28 }))]}>
      <Image systemName="dumbbell.fill" size={p.size * 0.5} color="#ffffff" />
    </ZStack>
  );

  const Txt = (p: { children: string; size: number; weight?: "regular" | "semibold" | "bold" | "heavy"; color: string }) => (
    <Text modifiers={[font({ size: p.size, weight: p.weight ?? "regular" }), foregroundStyle(p.color), lineLimit(1), monospacedDigit()]}>{p.children}</Text>
  );

  const bar = (track: string, color: string) => (
    <ProgressView value={Math.max(0, Math.min(1, props.progress))} modifiers={[tint(color), background(track, shapes.capsule())]} />
  );

  return {
    banner: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ all: 14 }), activityBackgroundTint(c.bg)]}>
        <HStack alignment="center" spacing={10}>
          <Icon size={30} />
          <VStack alignment="leading" spacing={1}>
            <Txt size={15} weight="bold" color={c.text}>{props.exercise}</Txt>
            <Txt size={12} color={c.muted}>{`${props.setLine} · ${props.sets}`}</Txt>
          </VStack>
          <Spacer />
          <VStack modifiers={[frame({ width: 92, alignment: "trailing" })]}>{timer(30, c.live)}</VStack>
        </HStack>
        {bar(c.track, c.live)}
        <HStack>
          <Txt size={11} color={c.muted}>{props.title}</Txt>
          <Spacer />
          <Txt size={11} color={c.muted}>{timerLabel}</Txt>
        </HStack>
      </VStack>
    ),
    compactLeading: <Icon size={22} />,
    compactTrailing: <VStack modifiers={[frame({ width: 48, alignment: "trailing" })]}>{timer(14, island.live)}</VStack>,
    minimal: <VStack modifiers={[frame({ width: 36 })]}>{timer(11, island.live, "trailing")}</VStack>,
    expandedLeading: (
      <HStack spacing={8} modifiers={[padding({ leading: 4, top: 4 })]}>
        <Icon size={28} />
        <VStack alignment="leading" spacing={1}>
          <Txt size={15} weight="bold" color={island.text}>{props.exercise}</Txt>
          <Txt size={12} color={island.muted}>{props.setLine}</Txt>
        </VStack>
      </HStack>
    ),
    expandedTrailing: <VStack modifiers={[frame({ width: 86, alignment: "trailing" }), padding({ trailing: 4, top: 4 })]}>{timer(26, island.live)}</VStack>,
    expandedBottom: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ horizontal: 4 })]}>
        {bar("#2a2f38", island.live)}
        <HStack>
          <Txt size={11} color={island.muted}>{props.sets}</Txt>
          <Spacer />
          <Txt size={11} color={island.muted}>{timerLabel}</Txt>
        </HStack>
      </VStack>
    ),
  };
};

export default createLiveActivity("StrengthLiveActivity", StrengthLiveActivity);
