import {
  Capsule,
  HStack,
  Image,
  Link,
  ProgressView,
  RoundedRectangle,
  Spacer,
  Text,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import {
  background,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  padding,
  shapes,
  tint,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import type { TodayWidgetProps } from "@trainiq/core";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

/**
 * Widget «Entreno de hoy» (pequeño y mediano). Boceto aprobado en
 * project-files/bocetos/widget-hoy.html.
 *
 * Ojo: con la directiva 'widget' la función se convierte en texto y corre aislada en la
 * extensión de iOS. No puede usar nada de fuera (ni constantes, ni helpers, ni hooks): solo
 * sus props y los componentes y modificadores de @expo/ui, que allí son globales con estos
 * mismos nombres (no renombrar los imports). Los datos llegan ya calculados
 * (`buildTodayWidget` de @trainiq/core) desde `lib/widget.ts`.
 */
const TodayWidget = (props: TodayWidgetProps, env: WidgetEnvironment) => {
  "widget";
  const dark = env.colorScheme === "dark";
  // Paleta de la app (lib/theme.ts).
  const c = dark
    ? { bg: "#121e33", text: "#e6edf7", muted: "#8a9ab5", faint: "#4a5b7a", chip: "#1b2a44", accent: "#22d3ee", ok: "#22c55e", okBg: "#15393a", live: "#18e88f", liveBg: "#173a39", liveInk: "#18e88f", yellow: "#eab308", orange: "#f97316", fill: "#04c8f8", onFill: "#0b1424" }
    : { bg: "#ffffff", text: "#0f1b2d", muted: "#64748b", faint: "#b4bdc9", chip: "#eef2f6", accent: "#0891b2", ok: "#16a34a", okBg: "#dcfce7", live: "#18e88f", liveBg: "#d8f7ea", liveInk: "#047857", yellow: "#ca8a04", orange: "#ea580c", fill: "#04c8f8", onFill: "#0b1424" };
  const medium = env.widgetFamily === "systemMedium";
  const root = [containerBackground(c.bg, "widget")];

  const workoutUrl = (id: string, live: boolean) => (live ? `trainiq://workout/train?id=${encodeURIComponent(id)}` : `trainiq://workout/${encodeURIComponent(id)}`);

  const Txt = (p: { children: string; size: number; weight?: "regular" | "semibold" | "bold" | "heavy"; color?: string; lines?: number }) => (
    <Text modifiers={[font({ size: p.size, weight: p.weight ?? "regular" }), foregroundStyle(p.color ?? c.text), lineLimit(p.lines ?? 1), monospacedDigit()]}>{p.children}</Text>
  );

  const SportIcon = (p: { symbol: string; color: string | null }) => (
    <ZStack modifiers={[frame({ width: 26, height: 26 }), background(p.color ?? c.chip, shapes.roundedRectangle({ cornerRadius: 8 }))]}>
      <Image systemName={p.symbol as "moon.zzz.fill"} size={14} color={p.color ? "#ffffff" : c.muted} />
    </ZStack>
  );

  const Chip = (p: { status: string }) => {
    const s =
      p.status === "completed"
        ? { t: "✓ Hecho", fg: c.ok, bg: c.okBg }
        : p.status === "live"
          ? { t: "● En curso", fg: c.liveInk, bg: c.liveBg }
          : p.status === "missed"
            ? { t: "No hecho", fg: "#dc2626", bg: dark ? "#3b2030" : "#fee2e2" }
            : { t: "Pendiente", fg: c.muted, bg: c.chip };
    return (
      <Text modifiers={[font({ size: 10.5, weight: "bold" }), foregroundStyle(s.fg), padding({ horizontal: 7, vertical: 2 }), background(s.bg, shapes.capsule())]}>{s.t}</Text>
    );
  };

  const Bar = (p: { value: number; color: string }) => (
    <ProgressView value={Math.max(0, Math.min(1, p.value))} modifiers={[tint(p.color)]} />
  );

  const barColor = (k: string | null) => (k === "yellow" ? c.yellow : k === "orange" ? c.orange : k === "live" ? c.live : c.ok);

  const Action = (p: { title: string; url: string }) => (
    <Link destination={p.url}>
      <HStack spacing={4} modifiers={[padding({ horizontal: 11, vertical: 6 }), background(c.fill, shapes.capsule())]}>
        <Image systemName="play.fill" size={10} color={c.onFill} />
        <Txt size={12.5} weight="heavy" color={c.onFill}>{p.title}</Txt>
      </HStack>
    </Link>
  );

  // ── Pantalla de bloqueo (iOS los pinta en un solo color, adaptado al fondo) ─────────
  if (env.widgetFamily === "accessoryInline" || env.widgetFamily === "accessoryRectangular") {
    const first = props.signedIn && props.main >= 0 ? props.items[props.main] : undefined;
    const lockRoot = [containerBackground("#00000000", "widget"), widgetURL(first ? workoutUrl(first.id, first.status === "live") : "trainiq://")];
    if (env.widgetFamily === "accessoryInline") {
      const line = !props.signedIn ? "Trainiq" : first ? `${props.dayLabel} · ${first.sportLabel} ${first.compact}` : `${props.dayLabel} · Descanso`;
      return <Text modifiers={lockRoot}>{line}</Text>;
    }
    const state = !first ? "" : first.status === "completed" ? "HECHO" : first.status === "live" ? "EN CURSO" : first.status === "missed" ? "NO HECHO" : "PENDIENTE";
    return (
      <VStack alignment="leading" spacing={0} modifiers={[...lockRoot, frame({ maxWidth: 10000, alignment: "leading" })]}>
        <HStack spacing={4}>
          <Image systemName={(first ? first.symbol : "moon.zzz.fill") as "moon.zzz.fill"} size={11} />
          <Text modifiers={[font({ size: 12, weight: "heavy" }), lineLimit(1)]}>{!props.signedIn ? "TRAINIQ" : first ? `HOY · ${state}` : "HOY"}</Text>
        </HStack>
        <Text modifiers={[font({ size: 14, weight: "bold" }), lineLimit(1)]}>
          {!props.signedIn ? "Inicia sesión" : first ? (first.status === "live" ? first.liveNow ?? first.title : `${first.sportLabel} · ${first.compact.split(" · ")[0]}`) : "Descanso"}
        </Text>
        <Text modifiers={[font({ size: 12 }), lineLimit(1), monospacedDigit()]}>
          {!props.signedIn ? "en la app" : first?.status === "live" ? first.liveSets ?? "" : props.form ?? (first ? first.sub : props.tomorrow ? `Mañana · ${props.tomorrow}` : "")}
        </Text>
      </VStack>
    );
  }

  // ── Sin sesión ─────────────────────────────────────────────────────────────────
  if (!props.signedIn) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" }), widgetURL("trainiq://")]}>
        <SportIcon symbol="calendar" color="#04c8f8" />
        <Spacer />
        <Txt size={15} weight="bold" lines={2}>Trainiq</Txt>
        <Txt size={12} color={c.muted} lines={3}>Abre la app e inicia sesión para ver el entreno de hoy.</Txt>
      </VStack>
    );
  }

  const main = props.main >= 0 ? props.items[props.main] : undefined;
  const more = props.items.length - 1;

  // ── Descanso ───────────────────────────────────────────────────────────────────
  if (!main) {
    return (
      <VStack alignment="leading" spacing={0} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" }), widgetURL("trainiq://")]}>
        <HStack spacing={7}>
          <SportIcon symbol="moon.zzz.fill" color={null} />
          <Txt size={11} weight="bold" color={c.muted}>{medium ? `HOY · ${props.dayLabel.toUpperCase()}` : "HOY"}</Txt>
          <Spacer />
        </HStack>
        <Txt size={20} weight="heavy" lines={1}>Descanso</Txt>
        <Spacer />
        {props.tomorrow ? <Txt size={12} color={c.muted}>Mañana</Txt> : null}
        {props.tomorrow ? <Txt size={12} weight="bold" lines={1}>{props.tomorrow}</Txt> : null}
      </VStack>
    );
  }

  // ── Mediano con varios entrenos: lista del día ─────────────────────────────────
  if (medium && props.items.length > 1) {
    return (
      <HStack alignment="top" spacing={14} modifiers={[...root, widgetURL("trainiq://")]}>
        <VStack alignment="leading" spacing={0} modifiers={[frame({ minWidth: 70, maxWidth: 70, maxHeight: 10000, alignment: "topLeading" })]}>
          <Txt size={11} weight="heavy" color={c.accent}>{props.weekday.toUpperCase()}</Txt>
          <Txt size={38} weight="heavy">{props.dayNum}</Txt>
          <Spacer />
          <Txt size={13} weight="bold">{`${props.doneCount} de ${props.items.length}`}</Txt>
          <Txt size={11} color={c.muted}>hechos</Txt>
        </VStack>
        <VStack alignment="leading" spacing={7} modifiers={[frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" })]}>
          {props.items.slice(0, 3).map((it) => (
            <Link key={it.id} destination={workoutUrl(it.id, it.status === "live")}>
              <HStack spacing={8}>
                <Capsule modifiers={[frame({ width: 4, height: 28 }), foregroundStyle(it.color)]} />
                <VStack alignment="leading" spacing={1} modifiers={[frame({ maxWidth: 10000, alignment: "leading" })]}>
                  <Txt size={13} weight="bold">{it.title}</Txt>
                  <Txt size={11.5} color={c.muted}>{it.status === "live" ? it.liveSets ?? it.compact : it.compact}</Txt>
                </VStack>
                {it.status === "completed" ? (
                  <Image systemName="checkmark.circle.fill" size={20} color={c.ok} />
                ) : it.status === "live" ? (
                  <Image systemName="play.circle.fill" size={20} color={c.live} />
                ) : it.status === "missed" ? (
                  <Image systemName="xmark.circle.fill" size={20} color="#dc2626" />
                ) : (
                  <Image systemName="circle" size={20} color={c.faint} />
                )}
              </HStack>
            </Link>
          ))}
          <Spacer />
          {props.tssPlanned > 0 ? <Bar value={props.tssDone / props.tssPlanned} color={c.live} /> : null}
          {props.tssPlanned > 0 ? <Txt size={12} color={c.muted}>{`TSS ${props.tssDone} de ${props.tssPlanned} previstos`}</Txt> : null}
        </VStack>
      </HStack>
    );
  }

  const live = main.status === "live";
  const header = (
    <HStack spacing={7}>
      <SportIcon symbol={main.symbol} color={main.color} />
      <Txt size={11} weight="bold" color={c.muted}>{medium ? `HOY · ${props.dayLabel.toUpperCase()}` : "HOY"}</Txt>
      <Spacer />
      <Chip status={main.status} />
    </HStack>
  );

  // ── Mediano con un entreno ─────────────────────────────────────────────────────
  if (medium) {
    return (
      <VStack alignment="leading" spacing={0} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" }), widgetURL(workoutUrl(main.id, live))]}>
        {header}
        <VStack alignment="leading" spacing={0} modifiers={[padding({ top: 8 })]}>
          <Txt size={15} weight="bold">{main.title}</Txt>
        </VStack>
        {live ? (
          <Txt size={12} color={c.muted}>{main.liveNow ? `Ahora: ${main.liveNow}` : ""}</Txt>
        ) : (
          <HStack spacing={16} modifiers={[padding({ top: 6 })]}>
            {main.stats.map((s) => (
              <VStack key={s.label} alignment="leading" spacing={0}>
                <Txt size={20} weight="heavy">{s.value}</Txt>
                <Txt size={10} weight="semibold" color={c.muted}>{s.label.toUpperCase()}</Txt>
              </VStack>
            ))}
          </HStack>
        )}
        <Spacer />
        {main.bar != null ? <Bar value={main.bar} color={barColor(main.barColor)} /> : null}
        <HStack spacing={8} modifiers={[padding({ top: 6 })]}>
          {live ? (
            <Txt size={12} weight="bold">{main.liveSets ?? ""}</Txt>
          ) : main.status === "completed" ? (
            <Txt size={12} color={c.muted}>{main.sub}</Txt>
          ) : props.tomorrow ? (
            <Txt size={12} color={c.muted}>{`Mañana · ${props.tomorrow}`}</Txt>
          ) : null}
          <Spacer />
          {live ? <Action title="Continuar" url={workoutUrl(main.id, true)} /> : null}
          {!live && main.mapride ? <Action title="MapRide" url={`trainiq://mapride/${encodeURIComponent(main.id)}`} /> : null}
        </HStack>
      </VStack>
    );
  }

  // ── Pequeño ────────────────────────────────────────────────────────────────────
  return (
    <VStack alignment="leading" spacing={0} modifiers={[...root, frame({ maxWidth: 10000, maxHeight: 10000, alignment: "topLeading" }), widgetURL(workoutUrl(main.id, live))]}>
      {header}
      <VStack alignment="leading" spacing={0} modifiers={[padding({ top: 8 })]}>
        <Txt size={15} weight="bold" lines={more > 0 || main.bar != null ? 1 : 2}>{main.title}</Txt>
      </VStack>
      <Spacer />
      <HStack alignment="firstTextBaseline" spacing={2}>
        <Txt size={26} weight="heavy">{live ? main.liveCount ?? "" : main.big}</Txt>
        <Txt size={13} weight="semibold" color={c.muted}>{live ? "series" : main.bigUnit}</Txt>
      </HStack>
      <Txt size={12} color={c.muted}>{live ? main.liveNow ?? "" : main.sub}</Txt>
      {main.bar != null ? <Bar value={main.bar} color={barColor(main.barColor)} /> : null}
      {more > 0 ? <Txt size={11} weight="bold" color={c.accent}>{`+${more} más hoy`}</Txt> : null}
    </VStack>
  );
};

// Hasta que la app escriba los datos (al abrirla con la sesión iniciada). Es SIGNED_OUT_WIDGET de
// @trainiq/core, copiado: este fichero solo importa tipos para no arrastrar el paquete al widget.
// Sin ningún null: se guarda en UserDefaults, que no los admite (cerraba la app al arrancar).
const INITIAL = { signedIn: false, weekday: "", dayNum: "", dayLabel: "", items: [], main: -1, doneCount: 0, tssDone: 0, tssPlanned: 0 } as Omit<TodayWidgetProps, "tomorrow"> as TodayWidgetProps;

export default createWidget("TodayWidget", TodayWidget, INITIAL);
