# App móvil (iOS)

Expo (React Native, SDK 58) con Expo Router en `apps/mobile`. Reutiliza `@trainiq/core`
(cálculos, descripciones de pasos y series) y `@trainiq/client` (API tipada). Habla con
la API pública `https://trainiq.pliksys.com` (Cloudflare), así que funciona sin VPN.

## Qué hace (v0.1)

- **Inicio**: la sesión de hoy en grande sobre el relieve de donde se entrenó, con su ruta y su perfil (`docs/inicio.md`), o los bloques del entreno si está por hacer. Debajo: la frase de Coach IA; VFC, forma y peso; recuperación (anillos, sueño y Body Battery → métricas); **Semana** (→ planificado frente a hecho por deporte y día, tiempo en zonas y su análisis de IA); tu día y nutrición; **Forma física** (→ pantalla Forma con evolución y proyección, Coach IA, recuperación, carga por deporte y leyenda); próximos eventos, condición y últimas actividades. Cada actividad lleva su análisis «Atleta IA» (`docs/ia.md`).
- **Calendario**: por semanas, como en la web (`docs/calendario.md`). Arriba, la temporada con las carreras
  (tocar una semana la abre) y el resumen; después, la cordillera de la semana, con una cumbre por día. Al
  tocar un día, la lista de debajo empieza en él; deslizar la cordillera o las flechas cambian de semana, y
  «Hoy» vuelve. Cada día lleva su «+» y sus métricas de Garmin (sueño, Body Battery, VFC, FC en reposo); las
  tarjetas muestran plan y hecho, descripción, ejercicios y perfil de pasos. Deslizar un entreno a la
  derecha: Copiar, Editar, Eliminar; a la izquierda: Mover (a otro día). Al final, las semanas de alrededor
  en filas. Cada entreno lleva el color de
  cumplimiento: verde 80–120 %, amarillo 50–79 % o 121–150 %, naranja
  < 50 % o > 150 % y rojo si pasó el día sin hacerlo (`compliance` en `@trainiq/core`:
  compara duración; si no hay, distancia; si no, TSS).
- **Entreno pendiente**: como en TrainingPeaks, la cabecera con lo planificado y el gráfico
  de pasos en el color del deporte; pestaña *Resumen* con descripción, notas y los pasos
  numerados con el objetivo en valores del atleta («10 min @ 130–156 W») y sus zonas
  (`absoluteTarget` y `targetZoneNames` en `@trainiq/core`), o los bloques de fuerza; y
  pestaña *Zonas* con el tiempo planificado en cada zona.
- **Entreno hecho**: el plan y la actividad de Garmin (o el .fit) en una sola sesión con
  pestañas: *Resumen* (cumplimiento, planificado frente a completado con %; métricas
  como TrainingPeaks —trabajo, PN, IV, EF, Pw:Hr, W/kg, subida/bajada, VAM— y mín/media/máx
  de potencia, pulso, cadencia, ritmo, elevación y temperatura, de `analyzeActivity` en
  `@trainiq/core`; y el recorrido en Apple Maps con `react-native-maps`, sin clave, que se
  abre a pantalla completa), *Gráfico* (uno solo con la elevación de fondo y pulso,
  potencia, ritmo invertido, cadencia y temperatura encima, con `react-native-svg`;
  arrastrando el dedo se leen los valores), *Vueltas* (una gráfica de barras por métrica y
  la tabla; tocar una vuelta la detalla), *Zonas* (planificado frente a hecho, por potencia, pulso o ritmo) y *Máximos* (mejores potencias, pulsos, velocidades
  y tiempos por distancia); feedback: RPE, sensaciones y notas. Abrir la actividad lleva a
  la misma sesión.
- **Crear y editar entrenos** («+» del calendario o «Editar» en la sesión): deporte,
  título, fecha, descripción y constructor por pasos (calentamiento, pasos, repeticiones;
  duración por tiempo o distancia y objetivo en % de umbral, absoluto o por zona), con la
  gráfica y la estimación de duración/TSS. Sin pasos, duración, distancia y TSS a mano.
  Enlazar o desenlazar la actividad del día, copiar a otra fecha y borrar. Los bloques de
  fuerza se conservan pero se editan en la web.
- **Fuerza y movilidad**: «▶ Iniciar entrenamiento» a pantalla completa
  (`app/workout/train.tsx`, `components/train/`). Vista «Lista»: toda la sesión con una tabla
  de series por ejercicio (lo de la última vez, kg, reps o segundos y ✓) y récords (PR) al
  momento; vista «Tarjeta»: una serie cada vez con botones − / +. Al marcar ✓ empieza el
  descanso en una barra flotante (−15 / +15 / Saltar). Sobre la marcha: añadir series,
  eliminarlas o quitar un ejercicio deslizando (con «Deshacer»), añadir ejercicios del
  catálogo (al final, después del actual o en superserie con otro), y ordenar tocando un
  ejercicio o superserie y moviéndolo con ▲ ▼ (ahí también «Superserie con…» y «Separar»).
  Cada superserie lleva su letra y su color. El entreno en curso se guarda en el móvil
  (`lib/liveWorkout.ts`, con `expo-file-system`): «‹ Calendario» sale sin pararlo, y en
  Calendario e Inicio lleva la etiqueta EN CURSO (tocándolo se vuelve a él); «Descartar» lo
  borra. Abajo, «Finalizar entrenamiento» (si faltan series, avisa); al marcar la última serie
  sale el cartel «Entrenamiento completado». Al confirmar, ventana con sensaciones, RPE y notas;
  «Hecho» lo guarda y abre el análisis del entreno. Vídeos del entreno y de cada ejercicio en
  el navegador integrado. Solo en la app: la web no tiene modo entreno. Al bajar por los
  ejercicios, la cabecera (tiempo, series y pulso) se queda en una línea. Va fija bajo una barra opaca
  (`headerTransparent: false`): con la de cristal de iOS 26 la pantalla empieza por detrás de la barra.
- **Tarjetas de cristal** (`Glass` y `Card` en `components/ui.tsx`): `GlassView` de `expo-glass-effect`, que ya venía con Expo Router (por
  eso no hace falta otra build). Se comprueba con `isLiquidGlassAvailable()` e `isGlassEffectAPIAvailable()`; si no está, panel translúcido. Al
  pulsar no se baja la opacidad: iOS pinta mal el cristal. El export web enseña siempre el panel: el cristal se mira en el simulador.
- **Pulsómetro** (Configuración → Dispositivos, `app/dispositivos.tsx`): cualquiera con el servicio
  Bluetooth de pulso (0x180D). `lib/ble.ts` habla con `react-native-ble-manager` (como MapRide) y
  `lib/heartRate.ts` guarda el emparejado, reintenta y apunta una muestra por segundo del entreno en
  curso, también en otra pantalla o con el móvil bloqueado (`bluetooth-central` en segundo plano). El corazón
  de la cabecera parpadea mientras busca y se rellena de rojo con pulso; en el entreno salen las
  pulsaciones y las zonas de FC del atleta, lo que baja en el descanso y un aviso si se pierde la
  señal. Al terminar se manda en `hr` de `POST /api/workouts/:id/complete`: la actividad guarda la serie de
  pulso, la media y la máxima, y cada serie su FC máxima (`packages/core/src/heartRate.ts`). El TSS sale del
  pulso si cubre al menos la mitad del entreno; si no, del RPE. Los huecos sin señal quedan vacíos.
  Si además llega la sesión del reloj, manda su pulso. Lo que se sube a Garmin sigue yendo sin pulso.
- **Rendimiento**: CP de carrera, FTP de ciclismo, VDOT y predicciones de carrera, ritmo
  umbral automático y mejores marcas de 90 días (`docs/rendimiento.md`).
- **Actividades** (desde Inicio → «Últimas actividades»): lista por meses, actividades sueltas con las
  mismas pestañas; «Subir .fit» desde Archivos.
- **Añadir** (botón «+» flotante del calendario o «+» de cada día): pestaña *Biblioteca* con las plantillas por carpeta (tocar una la pone en ese día y abre el entreno); como TrainingPeaks,
  *Entrenamientos* (los más recientes y todos de la A a la Z) u *Otros* → *Evento* o *Nota* (nota del día para la entrenadora o la IA, que la lee en el calendario)
  (título, fecha, tipo y subtipo —p. ej. Correr → Media maratón, Multideporte →
  Triatlón—, prioridad A/B/C, distancia, lugar, descripción y objetivos). Tocar un evento
  lo edita o lo borra. Arriba del calendario: ir a fecha, sincronizar con Garmin y 📚 *Biblioteca*.
- **Biblioteca** (📚 arriba del calendario): plantillas por carpeta (también vacías) con buscador
  y filtro por deporte; «＋ Nueva plantilla» (constructor de pasos sin fecha) y «＋ Nueva carpeta»;
  el «⋯» de cada carpeta crea una plantilla en ella, le cambia el nombre o la borra; cada una muestra pasos o ejercicios, «Añadir al calendario» (elige el día), nombre,
  carpeta (una de las que hay o «＋ Nueva carpeta»), «Editar pasos» y «Borrar plantilla». Para guardar un entreno: 📚 arriba a la derecha en el entreno.
- **Garmin** (Configuración → Garmin Connect): «Enviar los entrenos al reloj» crea en el calendario de
  Garmin los entrenos estructurados de los próximos 14 días; «Fuerza hecha en Trainiq» sube a Garmin las
  sesiones completadas sin el reloj, y «Enviar a Garmin» en la sesión envía una ya hecha (ver README).
- **Coach**: *Seguimiento* con el cerebro (bloque actual, última revisión semanal,
  decisiones vigentes y archivos por carpeta) y *Con Claude*: tareas con «Copiar instrucción» (para
  Claude Code) y «Abrir en Claude» (chat con la pregunta escrita), con el conector MCP de
  Trainiq y la suscripción del atleta →
  `docs/coach.md`. El cerebro se conecta desde la web.
- **Nutrición** (pestaña): diario por comidas con lo que queda de kcal y macros, quemadas de Garmin, recetas, alimentos propios y objetivos (`docs/nutricion.md`). **Escanear** (desde Inicio, al añadir y al elegir un ingrediente) lee el código de barras con la cámara (`expo-camera`); si el producto no está, se crea con una foto de la etiqueta o a mano.
- **Perfil** (la foto de arriba a la derecha, en todas las pestañas): foto, tipo de atleta y edad;
  *Configuración*, *Idioma* (de momento solo español) y *Cerrar sesión*, con la versión.
- **Configuración** (listas agrupadas como TrainingPeaks): *Cuenta* (foto de perfil con
  `expo-image-picker` recortada a 256 px con `expo-image-manipulator`, nombre, correo, género,
  fecha de nacimiento, tipo de atleta, zona horaria), *Métricas* (peso, FC en reposo y máxima),
  *Zonas* por FC, potencia y ritmo con cada disciplina y su umbral (FTP, CP de carrera, FC
  umbral, ritmo, CSS; modelo, zonas y recálculo del TSS; las zonas a medida y la calculadora
  siguen en la web), *Garmin Connect* (sincronizar), *Strava* como aviso de actividades nuevas
  (`docs/strava.md`), *Avisos* (aviso diario en el iPhone y correo diario con el entreno del
  día, `docs/correo.md`), *Calendario del iPhone* (suscribirse al calendario .ics de Trainiq desde
  la app Calendario; compartir, cambiar o desactivar el enlace) y versión. Al abrir la app o volver a ella se mira Garmin
  si la última sincronización fue hace más de 2 min o los datos de hoy (kcal, pasos…) tienen más de 5 (el servidor, además, cada 10 min). *Apariencia*: Sistema (por defecto), Claro u Oscuro, con la paleta del logo (marino,
  cian y verde); se guarda en el llavero y fija también lo nativo (pestañas, teclado).

- **Widget «Entreno de hoy»** (pantalla de inicio, pequeño y mediano; `widgets/TodayWidget.tsx`
  con `expo-widgets` y los componentes SwiftUI de `@expo/ui`): deporte, título, duración, TSS
  y estado (pendiente, hecho con su % y barra de cumplimiento, o en curso si el modo entreno de
  fuerza quedó a medias, con «Continuar»). El mediano enseña lo de mañana, el botón «MapRide»
  en la bici con pasos (pasa por `trainiq://mapride/<id>`, porque un widget solo abre su app) o,
  con varios entrenos, la lista del día y el TSS hecho frente al previsto. Tocarlo abre la
  sesión. Los datos los calcula `buildTodayWidget` (`@trainiq/core`) y la app (`lib/widget.ts`)
  deja una línea de tiempo con hoy y los 7 días siguientes, así que cambia sola a medianoche;
  la reescribe al abrir la app, al cambiar el calendario y en el modo entreno. Lo que llega
  de Garmin con la app cerrada se ve al volver a abrirla. En la pantalla de bloqueo, la línea
  de encima de la hora y el rectangular (entreno de hoy y forma).
- **Widget «Forma»** (pequeño, mediano y redondo de la pantalla de bloqueo;
  `widgets/FormWidget.tsx`): TSB con su estado, CTL y ATL, y la gráfica de las 6 últimas
  semanas con los días siguientes previstos en punteado (`buildFormWidget`). Abre Forma.
- **Widget «Semana»** (mediano, grande y redondo; `widgets/WeekWidget.tsx`): TSS y horas
  hechas frente a lo planificado, un punto por entreno y día (relleno hecho, hueco pendiente,
  rojo no hecho) y, en el grande, una fila por entreno con su estado y las horas por deporte
  (`buildWeekWidget`). Abre Esta semana; cada fila, su sesión.
- **Live Activity del modo entreno de fuerza** (`widgets/StrengthLiveActivity.tsx`, pantalla
  de bloqueo y Dynamic Island): ejercicio, serie y lo que toca, series hechas y la cuenta atrás
  del descanso (o el tiempo del entreno), que lleva iOS aunque la app esté cerrada. La pone al
  día `lib/liveActivity.ts` siguiendo el entreno en curso guardado (`liveWorkout.ts`): sale al
  empezar y se quita al finalizar o descartar.

Sesión: el mismo JWT que la web, guardado en el llavero de iOS (`expo-secure-store`).
La conexión con Garmin y los entrenos de fuerza se configuran en la web (o el MCP). En la
app, un entreno de fuerza muestra duración, TSS, ejercicios, series, repeticiones y volumen;
hecho, el análisis de la sesión (series, récords, mapa muscular, grupos musculares y rangos
de repeticiones); y cada ejercicio abre su ficha con el mapa muscular y su vídeo.

## Desarrollo

```bash
pnpm --filter @trainiq/mobile start        # Metro; abrir con Expo Go (QR) en el iPhone
pnpm --filter @trainiq/mobile typecheck
pnpm --filter @trainiq/mobile bundle:ios   # empaqueta como en producción (la CI lo hace)
```

- Expo Go (App Store) basta: todos los módulos nativos que usa vienen en Expo Go, salvo el
  los widgets (`expo-widgets`), que solo existen en la app compilada (TestFlight o `expo run:ios`);
  en Expo Go la app funciona igual sin ellos. El iPhone y el ordenador deben estar en la misma
  red (o `start --tunnel`).
- Los widgets y la Live Activity corren aislados en la extensión de iOS: la función con la directiva `'widget'` no
  puede usar nada de fuera (constantes, helpers, hooks), solo sus props y los componentes y
  modificadores de `@expo/ui`, que allí son globales con su nombre. La extensión
  (`ExpoWidgetsTarget`) y el App Group `group.com.pliksys.trainiq` los genera el plugin de
  `app.json`; la primera build con el widget necesita su perfil de Apple (ver «Primera vez»
  abajo). Nunca un `null` en sus datos (se guardan en UserDefaults: cierra la app), por eso
  pasan por `widgetPlain`. Las gráficas son `Chart` superpuestos (uno por línea) con la misma
  escala, porque `Chart` de `@expo/ui` pinta una sola serie.
- Otra API: `EXPO_PUBLIC_API_URL=http://192.168.0.x:8080 pnpm --filter @trainiq/mobile start`.
- `metro.config.js` resuelve los imports `./x.js` de los paquetes TypeScript a su `.ts`.
- No añadir dependencias con `pnpm add` a ciegas: usar las versiones de
  `expo/bundledNativeModules.json` (lo que haría `npx expo install`), fijadas sin `~`.

## Instalarla en el iPhone (TestFlight)

Igual que MapRide: misma cuenta del Apple Developer Program, misma cuenta de Expo
(`pliksys`) y la misma clave de API de App Store Connect. Compila un workflow de GitHub
(`.github/workflows/ios-testflight.yml`), sin Mac propio.

### Una sola vez

1. **Expo** (expo.dev, cuenta `pliksys`): crear el proyecto `trainiq` → su id va en
   `apps/mobile/app.json` (`extra.eas.projectId`).
2. **Apple Developer** → *Identifiers* → registrar `com.pliksys.trainiq` (sin capacidades).
3. **App Store Connect** → *Apps* → **+** → app «Trainiq» con ese Bundle ID. Su *Apple ID*
   (número) va en `apps/mobile/eas.json` (`submit.production.ios.ascAppId`).
4. **GitHub** (este repo) → *Settings → Secrets and variables → Actions*: secretos
   `EXPO_TOKEN` (token de expo.dev) y `ASC_API_KEY_P8` (texto del `.p8`; los mismos que
   en MapRide). El `.p8` nunca en git.
5. **Actions → iOS TestFlight → Run workflow** marcando **«Primera vez: crear certificado
   y perfil»**: compila en Expo respondiendo «sí» a las preguntas con `expect`
   (`.github/scripts/eas-ios-first-build.exp`) y la envía a TestFlight.
6. App Store Connect → Trainiq → **TestFlight** → *Internal Testing*: añadirse al grupo e
   instalar con la app TestFlight del iPhone.

### Siguientes versiones

Se lanza sola al publicar una versión, o a mano: **Actions → iOS TestFlight → Run workflow** (sin la casilla). Por defecto (*builder =
github*) compila en un Mac de GitHub (`eas build --local`, 20–30 min; gratis porque el repo
es público) y sube el `.ipa` **directamente a Apple** con
`xcrun altool` y la clave de App Store Connect, sin la cola de envíos de Expo (si altool
falla, recurre a `eas submit`). Con *builder = eas* compila y envía Expo (cupo mensual del
plan gratuito y colas que pueden durar horas).

### Actualizaciones en caliente (EAS Update)

La mayoría de versiones solo cambian JavaScript (pantallas, lógica, estilos) y llegan sin
TestFlight ni cupo de builds:

- `app.json`: `runtimeVersion` con la política **fingerprint** (huella del código nativo:
  módulos, plugins, permisos, SDK; el número de versión y el JavaScript no cuentan) y
  `updates.url` del proyecto de Expo. `eas.json`: el perfil `production` va al canal
  `production`.
- El workflow empieza con el job **decide**: calcula la huella
  (`npx expo-updates runtimeversion:resolve --platform ios`) y busca en EAS una build de iOS
  terminada con ella: en EAS (`eas build:list --runtime-version`) o, para las del Mac de GitHub (`eas build --local`, que no quedan en EAS), el artefacto `ios-build-<huella>` que deja cada build enviada a TestFlight (90 días, lo que dura la build). *mark_built* lo crea sin compilar, para una build ya instalada. Si la hay, el job **update**
  publica `eas update --channel production` (en Linux, sin Mac). Si no, compila como
  siempre. La casilla *force_build* obliga a compilar.
- En el móvil: `expo-updates` busca una actualización al arrancar y la aplica en el
  siguiente arranque; `useOtaUpdates` (`src/lib/updates.ts`) también la descarga al volver
  a primer plano (cada 30 min como mucho). Configuración → Versión muestra la versión de la
  actualización y su fecha («· act. 9 dic»).
- Solo hace falta una build nueva cuando cambia algo nativo (dependencia con código nativo,
  plugin, permiso, SDK de Expo). Las builds de TestFlight caducan a los 90 días: aunque no
  cambie nada nativo, hay que recompilar antes (*force_build*).

Si un envío de Expo se queda en cola: Run workflow con **eas_build_id** = id de la build
(el de la URL de expo.dev). No recompila: descarga esa build y la sube a Apple desde el Mac.
Conviene cancelar el envío en cola en expo.dev (Apple rechaza el mismo número de build dos
veces).

**Versión**: una sola para toda la plataforma, la de `package.json` raíz
(`apps/mobile/app.config.js` la lee). Al publicar una versión (ver `docs/despliegue.md`) la CI
crea la release y lanza este workflow sobre el tag `vX.Y.Z`: la web, la API y la app salen
con el mismo número. Lanzarlo a mano sirve para recompilar la misma versión. El número de
compilación lo sube Expo (`autoIncrement`, remoto). Ajustes muestra «X.Y.Z (compilación)» (con una actualización en caliente, su versión y fecha);
la web, «Trainiq X.Y.Z». Cada build de TestFlight caduca a los 90 días.

## Avisos push

Configuración → Avisos → «Aviso diario»: la app pide permiso, obtiene su token de Expo Push y lo
registra en Trainiq (`PUT /api/push/devices`). Cada día, a la hora elegida (7:00 por defecto,
en la zona horaria del atleta), el servidor manda un aviso con lo que toca según el calendario
en ese momento: entrenos (duración y TSS), competición, notas o «descanso». Tocarlo abre Inicio.
«Probar aviso» lo manda al momento. `TRAINIQ_PUSH=off` lo desactiva en el servidor. Si hay
entreno de fuera y localidad, lleva una línea con el tiempo y el primer consejo.

**Avisos inteligentes**: una vez al día (19:00 por defecto, Configuración → Avisos), un aviso con
los avisos nuevos (fatiga, rampa, afinar, entrenos clave sin hacer, tiempo de mañana, Garmin sin
sincronizar). Los que ya llegaron no se repiten mientras sigan activos (`push_settings.alerts_sent`);
el material no va aquí porque ya avisa al llegar a sus km.

**Actividad cargada**: cuando el servidor importa de Garmin una actividad sin que el atleta lo
pida (aviso de Strava o pasada periódica), manda un aviso con el deporte, el tiempo, los km y
el TSS; tocarlo abre la actividad. Solo de las últimas 36 h (un histórico no llena el móvil) y,
con más de tres a la vez, un resumen. Lo que entra al abrir la app no se avisa: ya se ve.
Al llegar un aviso, o al volver la app a primer plano (`focusManager` con `AppState`), la app
recarga los datos, sin tener que darle a sincronizar.

El envío va por el servicio de Expo (`exp.host`), que entrega a Apple (APNs). **Una vez**, hay
que crear la clave de APNs del proyecto en EAS:

```bash
cd apps/mobile
eas credentials --platform ios   # production → Push Notifications → Set up a new key
```

(inicia sesión con el Apple ID del equipo). La build de EAS ya activa la capacidad de
notificaciones con la clave de App Store Connect; sin la clave de APNs, los avisos no llegan
(«Probar aviso» lo dirá).

## Modo sin conexión

Solo JS (va en caliente). La app guarda lo último que ha cargado (`lib/offline.ts`: la caché de
React Query, deshidratada, en `datos-sin-conexion.json` con `expo-file-system`) y lo restaura al
abrir, antes de pintar nada; sirve hasta una semana. Sin conexión (una petición que no llega, o
Cloudflare 52x) sale arriba la franja «Sin conexión · datos de hace X», las consultas esperan
y se prueba `/healthz` cada 15 s y al volver a primer plano. Las mutaciones se intentan siempre
(`networkMode: "always"`) y fallan con «Sin conexión: esto necesita internet».

El modo entreno funciona igual (el entreno en curso ya vivía en el móvil). Al finalizarlo sin
conexión, el resultado queda «pendiente de enviar» (`pendiente-de-enviar.json`) y se manda solo
al volver la red. Cerrar sesión borra los dos ficheros. No hay NetInfo (sería nativo): la
conexión se deduce de las peticiones.

Lo guardado lleva la versión de la app. Si la app se ha actualizado, el diario y el plan de
Nutrición no se restauran (los guardó otra versión y puede faltarles algo); el calendario y los
entrenos sí, porque sin red hacen falta. Al añadir un campo a una respuesta que se guarda, la
pantalla tiene que aguantar que falte, o su clave va en `SAME_VERSION`.

Un fallo al pintar cerraría la app: lo recoge `ErrorBoundary` en `app/_layout.tsx`, que enseña
«Algo ha fallado» y, al volver a cargar, tira los datos guardados (no lo pendiente de enviar).
