# Roadmap

## Fase 2 — Garmin y móvil

### Sincronización con Garmin

Dos caminos; hay que elegir:

1. **Garmin Connect Developer Program** (oficial): Activity API (push de actividades),
   Health API y Training API (enviar entrenos estructurados al reloj). Requiere solicitar
   acceso como empresa y una URL pública para los webhooks. Es lo robusto a largo plazo.
2. **Garmin Connect no oficial** (login con usuario/contraseña y tokens OAuth, como hacen
   garth o el backend de MapRide): funciona ya, sin aprobación, pero puede romperse si
   Garmin cambia algo y exige guardar los tokens cifrados.

Plan propuesto: empezar por (2) reutilizando lo de MapRide (tokens cifrados con una
clave de 1Password, sincronización periódica con un CronJob o tarea interna) y pedir en
paralelo el acceso (1).

En ambos casos:
- `ParsedActivity` + `saveParsedActivity` ya aceptan `source: "garmin"` y `externalId`
  (sin duplicados por índice único). Basta con descargar el `.fit` original de cada
  actividad y pasarlo por `parseFit`.
- Enviar entrenos al reloj: convertir `WorkoutStructure` al formato de Garmin
  (workout JSON de Connect o FIT workout) — `structure` ya tiene pasos, repeticiones y
  objetivos con rangos.
- Datos de salud (HRV, sueño, peso, FC reposo) para una tabla `daily_metrics` y la portada.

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
