# Roadmap

## Fase 2 — Garmin y móvil

### Sincronización con Garmin

**Hecho (no oficial, reutilizando MapRide):** puente Python `apps/garmin-bridge` con
`garminconnect` (misma versión que MapRide), tokens cifrados con AES-256-GCM en
`garmin_connections`, MFA, importación del `.fit` original por `externalId` sin
duplicados, sincronización cada 30 min y a demanda (web y herramienta MCP `sync_garmin`).

Pendiente:
- Enviar entrenos al reloj: convertir `WorkoutStructure` al workout JSON de Connect y
  subirlo/programarlo con el puente (`upload_workout` + `schedule_workout`).
- Datos de salud (HRV, sueño, peso, FC reposo) para una tabla `daily_metrics` y la portada.
- Pedir acceso al **Garmin Connect Developer Program** (oficial: webhooks de actividades y
  Training API) por si el camino no oficial se rompe.

### App móvil

Expo (React Native) en `apps/mobile`, reutilizando `@trainiq/core` y `@trainiq/client`:
portada, calendario semanal, detalle del entreno del día (pasos/series para seguir en el
gimnasio), feedback (RPE, sensaciones, comentarios) y subida de `.fit`. Login con el mismo
JWT. Para usarla fuera de casa sin VPN, la API tendría que publicarse (ruta pública de
Traefik + Cloudflare), con su autenticación.

## Fase 3 — Análisis y planificación

- Curvas de potencia/ritmo (mejores marcas por duración) y zonas por actividad.
- Tiempo en zonas en la semana; gráficos de volumen por deporte y periodo.
- Biblioteca de entrenos (plantillas) y planes (copiar semanas, aplicar plan desde fecha).
- Notas diarias, métricas de salud y peso.
- Exportar entrenos a `.fit`/`.zwo` (Zwift) y `.erg`.
- Vídeos/imágenes de ejercicios y más catálogo; historial por ejercicio (1RM estimado).
- MCP: conector OAuth para claude.ai, recursos (`resources`) y prompts de análisis.
