# Rendimiento: CP, FTP, VDOT y predicciones

Pestaña «Rendimiento» de la web y la app (`GET /api/performance`, herramienta MCP
`get_performance`). Todo se estima con las actividades de los **últimos 90 días** y se
recalcula con cada actividad nueva. Cálculo en `packages/core/src/performance.ts`.

## Datos

Al guardar una actividad se guarda en `activity_bests` su curva de potencia máxima
(`MMP_DURATIONS_S`, de 5 s a 2 h) y, en carrera, sus mejores tiempos por distancia
(`BEST_EFFORT_DISTANCES_M`, de 400 m a maratón). Las actividades anteriores se calculan
la primera vez que se abre la pestaña. Así las estimaciones de cualquier fecha salen sin
volver a leer las series.

Una carrera con algún tramo más rápido que el récord del mundo de esa distancia no cuenta
(ni marcas ni potencia): son series que mezclan otro deporte o GPS loco. Los `.fit`
multideporte (varias sesiones de deportes distintos) se importan como «brick».

La potencia de carrera sale del campo estándar del `.fit` o, si no está, de un campo de
Connect IQ «Power» en vatios (el de Stryd). Las carreras de Garmin importadas antes sin
potencia la recuperan al importar el histórico (Ajustes → Conexiones), que ahora va en
segundo plano con progreso (`POST /api/garmin/backfill`): un año tarda más que el tiempo
máximo de una petición a través de Cloudflare (524).

Solo cuenta como carrera el deporte «correr» (caminar y senderismo no). Los valores se
pueden poner a mano en Rendimiento (`PATCH /api/performance/manual`, los mismos que en
Zonas): el umbral cambiado a mano deja de actualizarse solo.

## CP de carrera y FTP de ciclismo

Modelo de potencia crítica de 2 parámetros (Monod): trabajo = CP·t + W′, ajustado por
mínimos cuadrados a la curva de potencia máxima de 90 días entre 3 y 20 minutos (como el
CP automático de Stryd). Necesita al menos 3 duraciones y una de 10 minutos o más. El FTP
de ciclismo se estima como ese CP.

La estimación es tan buena como los esfuerzos: si en 90 días no hay esfuerzos a tope de
3 a 20 minutos, sale por debajo de lo real.

## VDOT y predicciones de carrera

VDOT de Jack Daniels (fórmulas de Daniels y Gilbert) con la mejor marca de 1 milla en
adelante dentro de cualquier entreno (como los «mejores esfuerzos» de Strava). Con él:
predicciones de 5K, 10K, media y maratón, y el ritmo umbral T (~88 % del VO2max).
Strava no publica su fórmula; Daniels es la referencia habitual y da también las zonas.

Modelo de zonas de ritmo `daniels` (Ajustes → Zonas): E, M, T, I y R como % del ritmo
umbral T (las proporciones apenas cambian con el VDOT).

## VO₂máx

El que calcula Garmin (no se estima aquí): carrera y ciclismo, el cambio en 30 días y su
evolución por semanas en el último año. Llega con la condición (`garmin_connections.fitness`,
`POST /fitness` del puente), cada 2 h o al importar una actividad. El VDOT es otra cosa: sale de las marcas.

## Umbrales automáticos

En `users.auto_thresholds` (`PATCH /api/performance/auto`):

| Opción | Qué actualiza |
|---|---|
| `hrFromGarmin` | FC umbral (lactato), máxima y en reposo desde las zonas de FC de Garmin: lo general al perfil; carrera, ciclismo y natación a su disciplina si Garmin usa valores distintos (carrera, con el último umbral detectado si no tiene propio). Se piden con la sincronización, como mucho cada 2 h. |
| `runCp` | Umbral de la disciplina Carrera en las zonas de potencia (la crea si falta). |
| `bikeFtp` | Umbral de la disciplina Ciclismo si tiene uno propio; si no, el FTP por defecto. |
| `runPace`: `vdot_t` / `pred_10k` / `pred_5k` | Ritmo umbral de carrera (disciplina Carrera si tiene uno propio; si no, el de por defecto). |

Se aplican al guardar una actividad y al abrir la pestaña, si cambian 1 W o 1 s/km o
más. El TSS de lo ya hecho no se toca: cada actividad conserva el que tenía con el umbral
de ese día. En Zonas, los umbrales automáticos llevan la marca «auto».
