# Roadmap

## Fase 2 — Garmin y móvil

### Sincronización con Garmin

**Hecho (no oficial, reutilizando MapRide):** puente Python `apps/garmin-bridge` con
`garminconnect` (misma versión que MapRide), tokens cifrados con AES-256-GCM en
`garmin_connections`, MFA, importación del `.fit` original por `externalId` sin
duplicados, sincronización cada 10 min, al abrir la app o la web, al momento con el aviso
de Strava (webhook, `docs/strava.md`) y a demanda (herramienta MCP `sync_garmin`).
Si una sesión de fuerza o movilidad se registró también en la app (modo «Iniciar
entrenamiento»), la del reloj no se duplica: completa esa (pulso, calorías y series) y se
quedan el título, la duración, el RPE, el TSS y lo hecho de cada ejercicio. Si la fuerza se hizo
siguiendo en el reloj el entreno que envió Trainiq, las series del reloj (repeticiones, peso y
tiempo) se apuntan en el entreno planificado, paso a paso. Con dos sesiones el mismo día
(movilidad y gimnasio), la del reloj va al entreno que se llama igual; si aun así cayó en el
otro, se corrige al terminar ese en la app o al mover la actividad a mano. En carrera, bici y
natación, una actividad que empieza a ±2 min de otra del mismo deporte se salta.

Pendiente:
- Enviar entrenos al reloj: convertir `WorkoutStructure` al workout JSON de Connect y
  subirlo/programarlo con el puente (`upload_workout` + `schedule_workout`).
- Datos de salud (HRV, sueño, peso, FC reposo) para una tabla `daily_metrics` y la portada.
- Pedir acceso al **Garmin Connect Developer Program** (oficial: webhooks de actividades y
  Training API) por si el camino no oficial se rompe.

### App móvil

**Hecho (v0.1):** Expo en `apps/mobile` (ver `docs/movil.md`): hoy, calendario mes +
agenda, detalle de entreno (pasos y series para el gimnasio), feedback, actividades con
perfil y vueltas, subida de `.fit` y sincronizar Garmin. Contra la API pública.

Pendiente:
- Publicar en TestFlight con EAS (requiere Apple Developer Program).
- Crear y mover entrenos desde el móvil; editar umbrales y zonas.
- Notificaciones (entreno del día, actividad importada). Hecho: widgets «Entreno de hoy», «Forma» y «Semana» (también en la pantalla de bloqueo) y Live Activity del modo entreno de fuerza.
- Apple Health / HealthKit (sueño, HRV) como alternativa a Garmin.

## Fase 3 — Análisis y planificación

- Curvas de potencia/ritmo (mejores marcas por duración) y zonas por actividad.
- Hecho: tiempo en zonas en la semana (Semana) y por semana (Forma). Pendiente: gráficos de volumen por deporte y periodo.
- Hecho: biblioteca de entrenos (plantillas en carpetas). Pendiente: planes (copiar semanas, aplicar plan desde fecha).
- Hecho: plan de nutrición semanal con IA (`docs/nutricion.md`). Pendiente: menú de casa.
- Hecho: nutrición (diario, macros, códigos de barras y recetas, `docs/nutricion.md`). Pendiente: buscar por nombre todos los productos de España.
- Notas diarias, métricas de salud y peso.
- Exportar entrenos a `.fit`/`.zwo` (Zwift) y `.erg`.
- Vídeos/imágenes de ejercicios y más catálogo; historial por ejercicio (1RM estimado).
- MCP: recursos (`resources`) y prompts de análisis.
