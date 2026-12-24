# Agentes que prueban la app

El workflow **Agentes iOS** (`.github/workflows/agentes-ios.yml`) compila la app para el
simulador y pone un Claude delante de cada iPhone, haciendo de una persona distinta. Cada uno usa
la app como alguien nuevo y deja un informe con capturas. Se lanza a mano desde Actions → *Agentes
iOS* → *Run workflow*. No bloquea PRs ni publicaciones, y no sustituye a los tests: un agente se
puede equivocar, así que cada fallo hay que comprobarlo antes de arreglarlo.

Si GitHub cancela un trabajo a los 15 minutos («The job was not acquired by Runner»), no tenía Macs
libres: *Re-run failed jobs* más tarde, o lanzarlo con el otro Mac en la opción `mac`.

## Qué usa

- [mobile-agent-testers](https://github.com/pierridotite/mobile-agent-testers) (MIT), fijada a un
  commit revisado (`TESTERS_REF`). Al subirla, repasar antes sus cambios: su código se ejecuta con
  el token de Claude a mano.
- **Nunca producción**: cada Mac arranca su API con los datos de demo (`seed:demo`), la app se
  compila contra `http://localhost:8080`, `trainiq.pliksys.com` está bloqueado y las
  actualizaciones en caliente, desactivadas.
- `.github/agentes/`: `personas.json` (quién prueba y con qué iPhone), `guion.md` (qué mirar, qué
  no es un fallo y cómo se informa), `preparar-demo.mjs` (pone la fuerza en el día de hoy) y
  `comprobar.py` (inicia sesión sin IA; si falla, se para sin gastar tokens).

En los PR que tocan esos archivos se ejecuta todo menos los agentes, sin secretos.

## Token

Secreto del repo `CLAUDE_CODE_OAUTH_TOKEN`, creado con `claude setup-token` (gasta del plan de
Claude), o `ANTHROPIC_API_KEY` (pago por uso). Tope por agente: 2 $ (`MAX_BUDGET_USD`).

## Resultados

El informe sale en el resumen de la ejecución y, con las capturas, en los artefactos
`informe-<persona>` (14 días). El repo es público, así que los puede ver cualquiera: solo hay datos
de demo.

## Qué no prueba

Bluetooth (pulsómetro), avisos push, Garmin, Strava, TrainerPlan ni la IA.
