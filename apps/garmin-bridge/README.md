# garmin-bridge

Puente **sin estado** entre Trainiq y Garmin Connect. Reutiliza la librería Python
`garminconnect` (misma versión que el backend de MapRide) porque el inicio de sesión de
Garmin no es oficial y esa librería lo mantiene al día.

Corre como **sidecar** en el pod de Trainiq, escuchando solo en `127.0.0.1:8081`. Trainiq
guarda los tokens de Garmin (y el estado del código de verificación) cifrados con
AES-256-GCM en su base de datos y se los pasa en cada petición; la contraseña de Garmin
no se guarda nunca.

| Ruta | Qué hace |
|---|---|
| `POST /login` | `{email, password}` → `connected` + tokens, o `mfa_required` + estado |
| `POST /login/mfa` | `{email, state, code}` → `connected` + tokens |
| `POST /activities` | `{tokens, start, end}` → resumen de actividades (+ tokens si se renovaron) |
| `POST /activities/{id}/fit` | `{tokens}` → `.fit` original en base64 (+ tokens si se renovaron) |
| `POST /activities/upload` | `{tokens, fit, name}` → sube un `.fit` (base64) y le pone nombre; `activityId`, o null si Garmin aún no lo da o ya la tenía |
| `POST /activities/{id}/name` | `{tokens, name}` → pone nombre a una actividad que subió Trainiq |
| `POST /activities/{id}/delete` | `{tokens}` → borra una actividad (Trainiq solo lo pide para las que subió) |
| `POST /hr-thresholds` | `{tokens}` → por deporte (general, carrera, ciclismo, natación) FC máxima, en reposo y umbral de lactato de las zonas de FC de Garmin, y el último umbral detectado |
| `POST /workouts` | `{tokens, upsert: [{key, date, workout, garminWorkoutId?}], delete: [garminWorkoutId]}` → sube cada entreno (JSON de Garmin; el anterior, si lo hay, se borra) y lo programa en su fecha; borra los indicados. Errores por entreno en `results[].error` |
| `POST /fitness` | `{tokens, date}` → VO₂máx de carrera y bici (y el de hace 30 días), estado de entrenamiento, carga aguda y crónica y su reparto en 4 semanas |
| `POST /wellness` | `{tokens, dates}` (hasta 31) → por día: sueño (horas, fases, puntuación, horas de acostarse y levantarse), Body Battery mín./máx., FC en reposo y VFC; en `details`, el resto (pasos, estrés, respiración, SpO2, notas del sueño, rango de VFC, disposición para entrenar…) y en `series` la noche cada 5 min y el estrés y Body Battery del día cada 15 min (+ tokens si se renovaron). 5 llamadas a Garmin por día |

```bash
python -m venv .venv && .venv/bin/pip install -e '.[dev]' && .venv/bin/pytest
.venv/bin/python -m garmin_bridge     # 127.0.0.1:8081
```
