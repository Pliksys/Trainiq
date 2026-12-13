# Strava como aviso de actividades nuevas

Garmin no avisa por la vía no oficial que usa Trainiq, así que la sincronización con
Garmin es periódica (cada 10 min y al abrir la app o la web). Strava sí avisa al momento
(webhook) con su API pública: si Garmin Connect sube las actividades a Strava, Trainiq
se entera en cuanto llegan y **sincroniza Garmin** en ese momento.

```
Reloj ─► Garmin Connect ─► Strava ─(webhook)─► POST /api/strava/webhook
                 ▲                                      │
                 └──── .fit original (puente) ◄─────────┘ GarminService.syncAfterEvent
```

- Los datos vienen siempre del `.fit` original de Garmin (potencia de carrera, dinámica de
  carrera, largos de piscina…). De Strava solo se guarda qué atleta es cada usuario
  (`strava_connections`): ni actividades ni tokens.
- Al recibir un evento `activity/create` de un atleta conectado se sincroniza Garmin a los
  20 s; si no entra nada, se reintenta a los 3 min. La sincronización periódica sigue de
  respaldo. Lo importado así se avisa en el móvil («Actividad cargada», `docs/movil.md`).
- Si el atleta retira el permiso en Strava llega un evento `athlete` con
  `authorized: false` y se borra la conexión.
- Strava no firma los eventos: el webhook solo dispara la sincronización de Garmin de un
  usuario ya conectado, nada más.

## Puesta en marcha (una vez)

1. En Garmin Connect: **Ajustes → Aplicaciones conectadas → Strava** con la subida
   automática activada.
2. Crear la aplicación en <https://www.strava.com/settings/api>:
   - Nombre: `Trainiq`; Categoría: *Training*; Sitio web: `https://trainiq.pliksys.com`.
   - **Authorization Callback Domain**: `trainiq.pliksys.com`.
3. En 1Password (vault `kubernetes`), item `trainiq-strava` de tipo *Credencial de API*:
   `username` = Client ID, `credential` = Client Secret.
4. En `Pliksys/helm`, `apps/trainiq/values.yaml`: `strava.enabled: true` y
   `strava.clientId` (el Client ID no es secreto), con
   `auth.externalSecret.stravaClientSecretRef: trainiq-strava/credential`.
5. Al arrancar, la API crea la suscripción del webhook si no existe (la valida Strava
   llamando a `https://trainiq.pliksys.com/api/strava/webhook`; se ve en los logs:
   `Strava: suscripción creada`).
6. En Trainiq: **Ajustes → Conexiones → Conectar Strava** (web o app).

Variables: `TRAINIQ_STRAVA_CLIENT_ID`, `TRAINIQ_STRAVA_CLIENT_SECRET` y
`TRAINIQ_PUBLIC_URL`; requiere Garmin configurado. El `verify_token` del webhook y la
clave del `state` de OAuth se derivan de `TRAINIQ_JWT_SECRET`.

Las aplicaciones nuevas de Strava admiten un solo atleta («Single Player Mode»), que basta
para uso personal. Para más, hay que pedir más capacidad a Strava.
