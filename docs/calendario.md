# Calendario por semanas

Web `/calendario` y pestaña **Calendario** de la app. Una semana abierta en grande y las demás, resumidas.

- **Temporada** (`GET /api/season`): carga de cada semana y carreras, 13 semanas hacia atrás y 8 hacia delante, o
  hasta la próxima carrera A (como mucho 26). Tocar una semana la abre. Si se va más lejos, la franja se
  centra en esa semana.
- **Resumen**: tiempo y TSS (hecho y previsto, ver «Total de la semana» en [inicio.md](inicio.md)), por deporte,
  desnivel, trabajo y estado físico, fatiga y forma del domingo.
- **Cordillera**: una cumbre por día, tan alta como su TSS y del color del deporte con más carga. Relleno y línea
  continua, lo hecho; línea discontinua, lo que queda. Lo que no se hizo no levanta cumbre.
- **Días**: métricas de Garmin, eventos, notas, entrenos y actividades sueltas, con las fichas de siempre.
- **Después y Antes**: las tres semanas siguientes y las dos anteriores en filas; tocar una la abre.

La carga de cada día y la geometría (`dayLoad`, `ridge`) están en `packages/core/src/ridge.ts`, para que la web y la
app dibujen lo mismo.

## Web

- `pages/Calendar.tsx` (datos y acciones) y `components/WeekView.tsx` (lo que se ve). La semana va en la dirección:
  `?d=AAAA-MM-DD`.
- Los días se piden en bloques fijos de 4 semanas: al pasar de una semana a otra casi siempre ya están.
- Con el ratón: arrastrar un entreno o una plantilla a un día, también al de otra semana de las filas, y clic
  derecho para cortar, copiar, pegar, desvincular o eliminar.
- En el móvil, la lista empieza en el día elegido (hoy, o el lunes en otra semana), y las filas enseñan solo colores.

## App

`app/(tabs)/calendario/index.tsx` y `components/Week.tsx`, con `react-native-svg` y `Animated`; sin nada nativo nuevo.
