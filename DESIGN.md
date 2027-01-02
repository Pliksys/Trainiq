---
name: Trainiq
description: Planificación y análisis de entrenamiento de resistencia. Herramienta de uso diario, clara y densa, con la imagen compartida con MapRide.
colors:
  brand-navy: "#0b1424"
  brand-navy-panel: "#121e33"
  brand-cyan: "#04c8f8"
  brand-aqua: "#0ff2eb"
  brand-green: "#18e88f"
  light-bg: "#f4f6f9"
  light-panel: "#ffffff"
  light-panel-2: "#f8fafc"
  light-text: "#0f1b2d"
  light-muted: "#5f6f84"
  light-border: "#e2e8f0"
  light-accent: "#0891b2"
  light-accent-text: "#0e7490"
  dark-bg: "#0b1424"
  dark-panel: "#121e33"
  dark-panel-2: "#17253e"
  dark-text: "#e6edf7"
  dark-muted: "#8a9ab5"
  dark-border: "#22314d"
  dark-accent: "#22d3ee"
  on-accent: "#0b1424"
  run: "#f97316"
  bike: "#22c55e"
  swim: "#0ea5e9"
  strength: "#a855f7"
  other: "#64748b"
  fatigue-atl: "#db2777"
  form-tsb-light: "#b45309"
  form-tsb-dark: "#fbbf24"
  ok: "#16a34a"
  warn: "#d97706"
  danger: "#dc2626"
  missed: "#ef4444"
  compliance-green: "#22c55e"
  compliance-yellow: "#eab308"
  compliance-orange: "#f97316"
typography:
  page-title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "22px"
    fontWeight: 650
  section-title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "17px"
    fontWeight: 650
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "14px"
    fontWeight: 400
  small:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "12px"
    fontWeight: 400
  metric:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    fontFeature: "tnum"
rounded:
  sm: "7px"
  md: "8px"
  card: "10px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  button:
    backgroundColor: "{colors.light-panel}"
    textColor: "{colors.light-text}"
    rounded: "{rounded.md}"
    padding: "7px 12px"
  button-primary:
    textColor: "{colors.on-accent}"
    rounded: "{rounded.md}"
    padding: "7px 12px"
  card:
    backgroundColor: "{colors.light-panel}"
    rounded: "{rounded.card}"
    padding: "16px"
  tag:
    rounded: "{rounded.pill}"
    padding: "1px 7px"
---

# Guía de diseño de Trainiq

Para cualquier pantalla o componente nuevo de la web (`apps/web`) o de la app de iOS
(`apps/mobile`). Los valores de arriba son la referencia; en el código viven en
`apps/web/src/styles.css` (variables CSS) y `apps/mobile/src/lib/theme.ts` (`useColors()`).
Sale de la revisión con las guías de [impeccable](https://github.com/pbakaus/impeccable)
(diciembre de 2026).

## Overview

Trainiq es una herramienta: el atleta entra a hacer algo (ver el entreno de hoy, planificar,
revisar una actividad). Manda la claridad y la consistencia, no la sorpresa: patrones que ya
conoce, datos densos bien ordenados y una sola cosa importante por pantalla. La personalidad
la ponen la imagen (marino, cian y verde) y los datos, no la decoración.

- **Imagen compartida con MapRide**: mismos colores de marca, mismo degradado cian → verde y
  modo claro y oscuro en las dos. Un cambio de imagen se hace en las dos apps.
- **Claro y oscuro** de primera: todo se diseña y se comprueba en los dos.
- **Lo de hoy primero**: en Inicio y en la app, arriba lo que toca hoy.

## Colors

- **Marca.** `brand-cyan` → `brand-green` es el degradado de marca (`--brand-gradient`): solo
  para la acción principal (botón `primary`), lo hecho en barras de progreso y el logo. No como
  decoración ni como texto con degradado.
- **Acento.** Selección, foco, enlaces y estado activo. En claro, el **texto** de acento va en
  `light-accent-text` (#0e7490, 5,4:1); el cian de marca no llega a 4,5:1 sobre blanco y se usa
  solo en rellenos, bordes y barras (`--accent-text` frente a `--accent`). En oscuro vale el mismo.
- **Neutros.** Fondo, panel y panel 2 (barras laterales, celdas de resumen). Texto secundario en
  `muted`, que pasa 4,5:1 sobre el fondo.
- **Deportes.** Carrera naranja, ciclismo verde, natación azul, fuerza y movilidad violeta, el
  resto gris. El color del deporte va en su icono y en tintes suaves, nunca en una franja.
- **Métricas de forma.** CTL (fitness) en cian de acento, ATL (fatiga) en rosa, TSB (forma) en
  ámbar (`--tsb`), igual que en el gráfico de Forma. Las píldoras de estado (Fresco, Neutro…)
  llevan su propio color.
- **Cumplimiento** como TrainingPeaks: verde 80–120 %, amarillo 50–150 %, naranja fuera de eso,
  rojo (`missed`) si no se hizo.
- **El rojo es solo para errores, borrar y «no hecho»**, más el corazón del pulsómetro conectado
  (`heart`) y su línea de pulso en la sesión de fuerza. La carrera A va en cian (`.tag.prio-A`),
  no en rojo; los avisos van en ámbar.
- Atleta IA y Coach IA van en neutro, con la chispa (`spark`) en `--accent` y la conclusión en grande; notas en amarillo pósit; eventos en azul.
- Nada de colores sueltos en el código: si hace falta uno nuevo, se añade como variable o en
  `theme.ts`, en claro y en oscuro.

## Typography

- **Una familia: la del sistema** (SF en Apple). En la web, `system-ui`; en la app, la de iOS.
  Sin fuentes de display en etiquetas, botones o datos.
- Escala fija y corta: 22 (título de página), 17 (sección), 15 (subsección), 14 (cuerpo),
  12 (secundario). En el móvil web el cuerpo sube a 15.
- **Cifras tabulares** (`font-variant-numeric: tabular-nums`) en tablas, KPI y cualquier número
  que se compare en columna (ya está por defecto en `td`, `th` y `.kpis b`).
- Pesos: 400 cuerpo, 600–650 títulos y etiquetas fuertes, 700–800 solo en cifras grandes.
- **App:** mínimo 11 pt (cuerpo 17). Los textos deben aguantar el tamaño de letra grande de iOS
  sin cortarse.
- Prosa a 65–75 caracteres por línea como mucho (descripciones, Coach, Atleta IA).

## Layout

- Web de escritorio: contenido en tarjetas sobre el fondo, rejilla de 2 columnas
  (`.grid-2`, `.home-grid`) que pasa a 1 por debajo de 900 px; el móvil web cambia a partir de
  760 px (los días del calendario en lista).
- Espaciado de 4 en 4: 4, 8, 12 y 16 px. Grupos apretados dentro, más aire entre grupos, y más
  espacio encima de un título que debajo.
- **La web** sigue las reglas que nacieron en Inicio (`apps/web/src/home.css`; en las demás páginas, `pages.css`, dentro de `.pg`):
  - Espacios y alturas de línea en múltiplos de 8.
  - Radio interior = radio exterior − espacio entre los dos: tarjeta de 32 con 24 de aire, 8 dentro; en el móvil, 24 con 16, 8.
  - Iconos a 16 o 24 px, siempre con 1,5 px de trazo.
  - Un protagonista por pantalla, suelto sobre el relieve, sin tarjeta y con la letra más grande. En Inicio, la sesión de hoy y el único botón `primary`; en Peso, el peso; en Nutrición, lo que queda por comer.
  - El título de la página (40 px; 32 en el móvil) va suelto, alineado con el texto de las tarjetas, con las pestañas o la acción a su derecha.
  - Lo que va sin tarjeta lleva un halo del color del fondo (`text-shadow`, al final de `pages.css`).
  - Lo demás, en un bento de tarjetas de cristal (`--glass*`) de tamaños distintos. Los colores son los de siempre.
- **Ventanas de la web** (`apps/web/src/sheet.css`, `Modal`): todas, también las fichas de sesión, métricas y avituallamiento y la configuración. Ventana de cristal de 40 px de radio con 16 de aire, tarjetas de
  24 y 8 dentro. El título y las cifras van sueltos arriba: son lo que manda. Ventana nueva: `Modal`, sin estilos propios.
- **App de iOS**: las mismas reglas. Tarjetas con `Card` o `Glass` (`components/ui.tsx`): el cristal de Apple en iOS 26 y, si no lo hay, un panel
  translúcido. Espacios de 8 en 8, tarjetas de 24 con 16 de aire y 8 dentro, y un dato o una sesión grandes por pantalla, sueltos sobre el relieve. En filas que
  se repiten mucho (calendario, actividades), `useGlass`, sin el cristal de Apple: uno por fila va a tirones.
- **Página nueva de la web**: `Layout` le pone el fondo y `.pg`. Usar `card` (con `flush` si dentro va una tabla o una lista a sangre).
- **Barra de menú de la web** (`.dock`): píldora de 56 px fija arriba, con el mismo margen que las tarjetas de Inicio (`--side`), también en el móvil, con el
  logo, las secciones con su nombre y el perfil. Por debajo de 961 px, en dos niveles: logo y perfil, y debajo las
  secciones, que se deslizan de lado. De cristal (`--bar*`): deja
  ver desenfocado lo que pasa por debajo, con un filo de luz, y la sección activa con un velo. Lo que se fija al
  desplazar se coloca debajo con `--top`; `.app` y `.main` ya reservan su hueco.
- Navegación: barra en la web, pestañas nativas en la app (`NativeTabs`), de cristal y sin color de fondo, pilas de navegación y
  hojas para tareas cortas. Nada de navegación inventada.

## Elevation & Depth

- Mayormente plano: tarjetas con borde de 1 px (`--border`) y como mucho `--shadow-sm`.
  `--shadow` solo al pasar el ratón por algo que se abre; `--shadow-lg` para menús, el dock y
  ventanas flotantes.
- Un elemento lleva borde **o** sombra marcada, no las dos a lo grande.
- Nada de brillos de color alrededor ni cristal o desenfoque como adorno (solo se desenfoca lo que
  flota sobre el contenido: el menú), salvo en las tarjetas y ventanas de la web y en las tarjetas de la app.
- **Relieve en 3D de los entrenos** (`docs/inicio.md`) de fondo: en la web, todas las páginas; en la app, las pestañas y las pantallas que se abren desde ellas (`SceneScreen`), no las ventanas ni el modo entreno. Sus
  tarjetas dejan ver un poco el fondo (86–92 % opacas; en el calendario, las filas de
  las otras semanas son más transparentes, `--cell`, y las métricas llevan un velo, `--veil`), la ruta y el día de hoy pueden llevar luz cian, y los textos que van
  directamente sobre el terreno llevan un velo del color del fondo detrás. Todas usan
  `PageTerrain` (web) y `Terrain` (app). La ruta es un mapa que se toca (`RouteSpace`): nada encima de su
  hueco salvo el botón de ampliar.

## Shapes

- Radios: 7–8 px en botones, campos y tarjetas pequeñas; 10 px en tarjetas (`--radius`);
  píldora (999 px) en etiquetas, chips y controles pequeños. En la web mandan los de Layout.
- **Prohibido**: una franja de color en un lado de una caja redondeada (borde izquierdo o
  superior grueso). Para dar color a una tarjeta: tinte suave del fondo + borde a juego + icono.

## Components

- **Iconos.** Web: solo `components/Icon.tsx` (SVG de línea, lienzo 24, trazo 1,8; en las páginas y ventanas,
  1,5 px constantes); si falta uno, se añade ahí. App: SF Symbols con el componente `Icon` (con su
  `glyph` de reserva para el export web). **Nunca emoji ni caracteres Unicode haciendo de icono**
  (📚, ⟳, ✕, ✓, ↗, ✦…). Las caras del RPE (😫…😄) sí en la web, porque ahí el emoji es contenido; en la app son dibujos (`Feel.tsx`). Las
  flechas dentro de un texto («Configuración → Zonas») también.
- **Botones.** `primary` (degradado de marca) para la acción principal, una por zona; normales
  para el resto; `ghost` para acciones de icono. Estados: hover, foco visible, deshabilitado y
  «…» o texto de carga mientras trabaja.
- **Tarjetas del calendario** (`.cc`, `.wk`): icono del deporte en su color (`--c`); lo hecho con
  tinte del color de cumplimiento (`--cc`, mezclado con `color-mix` y `--tint`); lo planificado
  sin hacer, fondo de panel y borde discontinuo; lo no hecho, tinte rojo. Las plantillas y notas
  siguen la misma idea.
- **Eventos.** Cuenta atrás en cian de acento (`.ev-next`); la prioridad en etiqueta
  (`.tag.prio-A` cian, B y C neutras).
- **Etiquetas y píldoras** (`.tag`, `.pill`) para estados cortos. Un aviso destaca la cifra clave
  en una píldora y deja el resto del texto en `muted`, en vez de pintar toda la frase de color.
- **Controles.** Selector segmentado (`.segmented`) para 2–4 opciones; en el móvil se pone a lo
  ancho, debajo de su etiqueta. Más de 4: `select`. En la app, los controles nativos (Switch,
  segmentado, pickers, hojas de acción, menús contextuales).
- **Estados vacíos** que enseñan qué hacer («Aún no tienes plantillas: crea una desde cero o…»),
  no un «nada por aquí».
- **Ventanas.** Solo para tareas que lo necesitan (editar un entreno, configuración); si se puede
  hacer en línea, en línea.
- **Foco y selección** con la paleta (ya global en `styles.css`); no quitar `outline` sin poner
  otro foco visible.
- **Movimiento**: 150–250 ms y solo para estados (abrir, cargar, girar el icono de sincronizar).
  En la app, transiciones del sistema. En Inicio y Calendario se mueven además el fondo, el punto de
  la ruta y la entrada de cada semana (la cordillera crece en menos de 1 s). Con «reducir movimiento», todo quieto.

## Do's and Don'ts

**Sí**
- Comprobar cada pantalla nueva en claro y oscuro, escritorio y móvil, con capturas.
- Usar las variables (`--accent-text`, `--muted`, `--tsb`, `--c`/`--cc`…) y `useColors()`.
- Contraste mínimo 4,5:1 en texto normal y 3:1 en texto grande.
- Textos en español de España, cortos, con el botón diciendo lo que hace («Guardar en la
  biblioteca», no «Aceptar»), y errores que digan qué pasó y cómo seguir.
- Mantener la coherencia con MapRide.

**No**
- Emoji o caracteres Unicode como iconos.
- Franjas de color en un lado de una tarjeta.
- Texto con degradado, sombras de color (salvo lo dicho de Inicio y Calendario) o sombras duras desplazadas.
- Rojo para algo que no sea error, borrar o «no hecho».
- Rejillas de tarjetas idénticas como estructura de página (el bento de Inicio las lleva de tamaños distintos), ni tarjetas dentro de tarjetas.
- Etiquetas pequeñas en mayúsculas encima de cada título (las cabeceras de grupo de las listas,
  al estilo de iOS, sí).
- Textos de menos de 11 pt en la app, o colores sueltos fuera del tema.
