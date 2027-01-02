# Inicio y el relieve de fondo

Inicio (web `/`, app: pestaña **Inicio**) enseña en grande la sesión de hoy sobre el terreno donde se
entrenó y, alrededor, recuperación, semana, día, forma, eventos, últimas actividades y, en la web,
la constancia de las últimas 13 semanas. Debajo de la sesión va la frase de Coach IA (`CoachPhrase`,
[ia.md](ia.md)). En la web, lo de hoy va suelto sobre el relieve y lo demás, en un bento de tarjetas de cristal
(`apps/web/src/home.css`; reglas en [DESIGN.md](../DESIGN.md), «Inicio en la web»). El Calendario lleva el mismo fondo en las dos ([calendario.md](calendario.md)).

## De dónde sale cada cosa

- `GET /api/dashboard`: lo de siempre (semana, forma, Garmin, comida, eventos).
- `GET /api/home` (`services/home.ts`): recorrido y perfil de lo hecho hoy (240 puntos, series
  sacadas de las vueltas), hipnograma, Body Battery del día y constancia. Cálculo en
  `packages/core/src/home.ts`; qué sesión va en grande y sus textos, en `packages/client/src/home.ts`.
- `GET /api/activities/:id/relief`: alturas de la zona (la de hoy con GPS o la última que lo tenga).
- `GET /api/activities/:id/relief.png?theme=light|dark&light=0|1`: el terreno ya pintado, para la app.

Sin GPS en ninguna actividad, sin conexión con las teselas o sin WebGL 2, todo sale igual sobre el
fondo liso.

## Las demás pantallas con relieve

Forma, Esta semana, Coach y la ficha de una sesión van también sobre el relieve: el de Inicio, sin ruta
(web `PageTerrain`, app `SceneScreen`). La ficha de una actividad con GPS lleva el suyo, con su ruta y su
perfil; en la web, si se abre encima del calendario, dentro de la ventana (`inside`).

En la web va en todas las páginas: `components/Layout.tsx` lo pone en las que no traen el suyo, con la cita de las fuentes al
pie (`PageCredit`), y les da el estilo de Inicio (`.pg`, en `pages.css`). Entrar, invitaciones y permisos no lo llevan: sin sesión
no hay entrenos de los que sacarlo.

- **Forma:** la evolución como una montaña. Geometría en `packages/core/src/formChart.ts`; la escala de
  estados (`FORM_SCALE`) y la franja verde de la forma ideal salen de ahí.
- **Esta semana:** la cordillera del calendario (`WeekRidge`) y lo hecho y previsto por deporte.
- **Coach:** la frase del día, tres accesos y la carga de las últimas cuatro semanas (`LoadRidge`).
- **Actividad:** «Vuelta a vuelta» (`lapBars` en `packages/core/src/home.ts`).

## Relieve

- **Datos:** [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) de Mapzen en AWS Open Data,
  formato Terrarium. Hay que citar las fuentes (Copernicus EU-DEM, NASA SRTM, GMTED2010, ETOPO1 y otras:
  [attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)); van al pie de la pantalla.
- **Privacidad:** las pide el servidor, no el navegador. Fuera solo se ven los números de las teselas
  (cuadros de varios km), sin usuario, actividad ni recorrido.
- **`TRAINIQ_TERRAIN_URL`:** plantilla con `{z}`, `{x}` y `{y}` para usar otro servidor, u `off` para quitarlo.
- Se guarda en memoria lo último pedido (`services/relief.ts`); no hay tablas nuevas.

## Cómo se pinta

Geometría, cámara, luz y colores están en `packages/core/src/terrain.ts`, para que las tres versiones
coincidan. El color está escrito dos veces: `terrainColor`/`contourLine` y el shader de `terrainGl.ts`;
si cambia uno, cambia el otro.

- **Web** (`components/home/Terrain.tsx`): WebGL 2 a unos 30 fotogramas por segundo; se para con la
  pestaña oculta. Las pantallas sin ruta, con la cámara meciéndose.
- **App, sin ruta** (`TerrainLayer`): dos imágenes del servidor con la luz en sitios distintos que se
  funden. El fondo va dentro del scroll y se queda quieto al llegar a la barra; en el Calendario, quieto
  detrás de las semanas.
- **App, con ruta** (`components/home/RouteMap.tsx`): WebGL 2 con `expo-gl`, que es un **módulo nativo**.
  Se pinta a 1,5 píxeles por punto y se para al salir de la pantalla. Si el móvil no puede, sale la imagen.
  Antes de cada fotograma espera al anterior y, si va tarde, baja el ritmo: `expo-gl` encola lo que se le pide
  y, si la cola crece, no presenta nada (pasa en el simulador, que pinta por software).

## El mapa de la ruta

En Inicio y en la ficha de una actividad con GPS, la ruta es un mapa que se toca. Todo lo que no es
dibujar en pantalla se comparte, para que la web y la app respondan igual:

- `packages/core/src/routeMap.ts`: `RouteMapMotion` (giro solo, gestos, seguir, centrar y por dónde va el
  punto), `fitRoute` (la ruta cabe en su hueco la gire como la gire) y los kilómetros que se rotulan.
- `packages/client/src/terrainGl.ts`: los shaders del terreno y la tinta de la ruta (`routeInk`).

| | En la página | Ampliado |
|---|---|---|
| Un dedo | de lado, gira; arriba y abajo se desplaza la página | gira e inclina |
| Dos dedos | acercan y giran | acercan, giran y arrastran |
| Ratón | arrastrar gira e inclina | además, rueda para acercar y botón derecho (o Mayús) para mover |
| Teclado | — | flechas, `+` y `-`; Esc cierra |
| Sin tocar 3,5 s | sigue girando y vuelve a la vista de salida | sigue girando desde donde se dejó |

La etiqueta del punto dice el kilómetro, el ritmo (en bici, la velocidad), la altitud, la potencia y el pulso de
ese tramo (`trackPoint`, en `packages/client/src/home.ts`).

Ampliado tiene además «Pausa», «Seguir» (la cámara va detrás del punto) y «Centrar». Deslizar por el perfil
lleva el punto a ese kilómetro. Con «reducir movimiento» empieza parado, pero responde a los gestos.

En la app, las fichas de entreno y actividad solo vuelven atrás deslizando desde el borde
(`fullScreenGestureEnabled: false`): en iOS 26 vale toda la pantalla y girar el mapa las cerraba.

El mapa sube con la página hasta que su hueco llega arriba y ahí se queda fijo, de fondo, mientras la ruta se
desvanece: con avisos y varias sesiones encima cae más abajo de la primera pantalla y tiene que verse entero
al bajar. En la web lo mueve `position: sticky`; en la app, `RouteLayer` con el scroll nativo.

La comprobación en iPhone simulados ([agentes.md](agentes.md)) lo gira y lo amplía con el relieve de verdad.

## Las fichas que se abren desde Inicio

La sesión, las métricas del día y el avituallamiento se abren en una ventana de cristal con las mismas reglas (`apps/web/src/sheet.css`,
`<Modal sheet>`). El botón de volver dice de dónde vienes (`useBackLabel`). `Modal` se monta en `document.body`: dentro de una tarjeta con
`backdrop-filter`, una ventana fija se quedaría encerrada en ella; por lo mismo, el desenfoque de la ventana va en su `::before`.

## El bento de la web

`pages/Dashboard.tsx` lo monta en 12 columnas (`.bento`) y cada panel de `components/home/Panels.tsx` ocupa su hueco:
la sesión de hoy 9 y, al lado, recuperación, sueño y Body Battery (`.b-col`); debajo, métricas, semana y constancia,
el día y forma, últimas actividades, condición y eventos. Por debajo de 1560 px la sesión va a todo el ancho, y de 760, todo
en una columna. Si falta un dato (sin reloj, sin noche), su tarjeta no sale y las demás ocupan el sitio.

Las tarjetas desenfocan el relieve (`backdrop-filter`): una ventana que se abra desde dentro tiene que ir en un portal a
`body`, o su `position: fixed` se queda encerrado en la tarjeta. Con «reducir transparencia», o si el navegador no
desenfoca, son opacas.

## Otros detalles

- **Cabecera en iOS:** al bajar, el contenido se leía por detrás del título; `Screen` lo tapa con un velo
  (`HeaderVeil`) en toda pantalla con relieve.
- **«Reducir movimiento»:** todo quieto en las dos.

## Total de la semana

Lo hecho se compara con `expected*` (`expectedLoad` en `packages/core`): lo planificado más lo hecho sin
plan. Si solo se comparara con lo planificado, entrenar por libre parecería adelantar lo que aún queda.
Lo usan Inicio, Calendario, Semana y el widget «Semana». `planned*` sigue siendo solo lo planificado.
En el calendario, estado físico, fatiga y forma son los del domingo: si aún no ha llegado, lo dice
(«Previsión para el domingo»), y por eso no coinciden con los de Inicio.
