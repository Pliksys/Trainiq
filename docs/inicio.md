# Inicio y el relieve de fondo

Inicio (web `/`, app: pestaña **Inicio**) enseña en grande la sesión de hoy sobre el terreno donde se
entrenó y, alrededor, recuperación, semana, día, forma, eventos, últimas actividades y, en la web,
la constancia de las últimas 13 semanas. Debajo de la sesión va la frase de Coach IA (`CoachPhrase`,
[ia.md](ia.md)). El Calendario lleva el mismo fondo en las dos ([calendario.md](calendario.md)).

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
coincidan. El color está escrito dos veces: `terrainColor`/`contourLine` y el shader de `Terrain.tsx`;
si cambia uno, cambia el otro.

- **Web** (`components/home/Terrain.tsx`): WebGL 2 a unos 30 fotogramas por segundo; se para con la
  pestaña oculta. La cámara se encuadra para que la ruta quepa entre los textos y el perfil.
- **App** (`components/home/Terrain.tsx`): sin módulos nativos. Dos imágenes del servidor con la luz en
  sitios distintos que se funden, la ruta en SVG y el punto con `Animated` (hilo nativo). El fondo va
  dentro del scroll y se queda quieto al llegar a la barra; en el Calendario, quieto detrás de las semanas.
- **Cabecera en iOS:** al bajar, el contenido se leía por detrás del título; `Screen` lo tapa con un velo
  (`HeaderVeil`) en toda pantalla con relieve.
- **«Reducir movimiento»:** todo quieto en las dos.

## Total de la semana

Lo hecho se compara con `expected*` (`expectedLoad` en `packages/core`): lo planificado más lo hecho sin
plan. Si solo se comparara con lo planificado, entrenar por libre parecería adelantar lo que aún queda.
Lo usan Inicio, Calendario, Semana y el widget «Semana». `planned*` sigue siendo solo lo planificado.
En el calendario, estado físico, fatiga y forma son los del domingo: si aún no ha llegado, lo dice
(«Previsión para el domingo»), y por eso no coinciden con los de Inicio.
