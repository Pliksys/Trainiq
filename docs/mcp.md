# Servidor MCP

Trainiq expone un servidor MCP (Streamable HTTP, sin estado) en `https://<host>/mcp`.
Cada petición se autentica con un token personal: **Ajustes → Conectar con la IA → Crear
token**. El token da acceso completo a los datos del usuario: tratarlo como una contraseña
y revocarlo desde la misma pantalla.

## Conectar

Claude Code:

```bash
claude mcp add --transport http trainiq https://trainiq.pliksys.com/mcp \
  --header "Authorization: Bearer tiq_..."
```

Cualquier cliente MCP que admita HTTP con cabeceras sirve. `trainiq.pliksys.com` es
interno (LAN y VPN): el cliente debe correr en un equipo con acceso. Los conectores web de
claude.ai necesitan una URL pública y OAuth; no están soportados todavía (ver roadmap).

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `get_athlete_profile` | Umbrales, zona horaria y fecha de hoy. |
| `get_zones` | Zonas de FC, potencia y ritmo por defecto y por disciplina, con límites absolutos y modelos disponibles. |
| `update_athlete_thresholds` | Cambia umbrales y/o zonas (`zones` reemplaza la configuración entera); opcionalmente recalcula el TSS histórico. |
| `get_dashboard` | Forma (CTL/ATL/TSB, ramp), semana actual, eventos, últimas actividades. |
| `get_fitness` | CTL/ATL/TSB/TSS diarios en un rango (futuro proyectado). |
| `get_period_summary` | Planificado vs hecho por deporte y cumplimiento. |
| `get_calendar` | Entrenos (estado + actividad), actividades sueltas y eventos por día. |
| `list_activities` / `get_activity` | Actividades; detalle con vueltas y series reducidas. |
| `sync_garmin` | Importa ya las actividades nuevas de Garmin Connect (opcional: últimos N días). |
| `update_activity` | Título, notas, RPE o deporte (recalcula TSS). |
| `create_workout` | Entreno de resistencia con estructura por pasos. |
| `create_strength_workout` | Entreno de fuerza por bloques (valida los ejercicios). |
| `update_workout` / `copy_workout` / `delete_workout` | Mover, editar, vincular actividad, duplicar, borrar. |
| `search_exercises` / `create_exercise` | Base de datos de ejercicios. |
| `list_events` / `create_event` / `update_event` / `delete_event` | Competiciones y eventos. |

Las herramientas llevan anotaciones `readOnlyHint` / `destructiveHint`, y las
instrucciones del servidor piden confirmar con el atleta antes de escribir.

## Ejemplo de uso

> «Mira mi semana y mi forma. Tengo la media maratón en 17 días: prepárame la semana que
> viene con dos sesiones de calidad y una de fuerza para corredores.»

La IA llamará a `get_dashboard`, `get_calendar`, `search_exercises` y, tras confirmar,
`create_workout` y `create_strength_workout`.
