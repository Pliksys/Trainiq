# Pruebas de la web en un navegador

Dos cosas distintas: pruebas automáticas que frenan un PR y agentes de Claude que se lanzan a mano.

## Automáticas (`apps/web-e2e`)

Playwright con Chromium y los datos de demo, en escritorio (1440 px) y en móvil (390 px, modo oscuro):

- `pantallas.spec.ts`: abre cada pantalla y comprueba que enseña lo suyo.
- `guardar.spec.ts`: crea, cambia y borra un entreno, apunta una comida y cambia un ajuste, y mira
  que siga ahí al recargar.
- `calendario.spec.ts`: pasar de semana (flechas, filas y temporada), elegir un día en el móvil y arrastrar un
  entreno a otro día y a otra semana.
- `terreno.spec.ts`: Inicio y Calendario con el fondo en 3D, con un relieve inventado (WebGL por software), y el mapa de la ruta: girarlo, ampliarlo y cerrarlo.

Todas fallan también si la página lanza un error, si la API responde con un error o si el contenido
se sale por los lados. Lo de fuera (ExerciseDB, mapas) se bloquea para no depender de internet.

En la CI van dentro del job `smoke`, contra la imagen de producción y PostgreSQL. Ese job es
obligatorio para fusionar y para publicar, también en los PR de Renovate. Si algo falla, el artefacto
`web-e2e` trae las capturas y la traza.

```bash
pnpm --filter @trainiq/web-e2e exec playwright install chromium   # la primera vez
pnpm --filter @trainiq/web build && pnpm --filter @trainiq/web-e2e e2e
```

En local arranca su propio servidor en el puerto 8099 (`servidor.mjs`, PGlite en una carpeta temporal).
Pantalla nueva: una línea en la lista de `pantallas.spec.ts`.

## Agentes de Claude

Workflow **Agentes web** (`.github/workflows/agentes-web.yml`): Actions → *Agentes web* → *Run
workflow*. Cada agente hace de una persona distinta (`.github/agentes-web/personas.json`), sigue el
`guion.md` y deja un informe con capturas en el resumen y en el artefacto `informe-web-<persona>`
(14 días, público: solo hay datos de demo). No bloquea nada y se puede equivocar: comprobar cada
fallo antes de arreglarlo.

- Maneja el navegador con [Playwright MCP](https://github.com/microsoft/playwright-mcp) (versión fijada
  en `preparar.mjs`). No tiene terminal ni puede ejecutar código en la página.
- **Nunca producción**: cada máquina arranca su Trainiq de demo y `trainiq.pliksys.com` está bloqueado.
- Token: el mismo secreto que los agentes de iOS (`docs/agentes.md`). Tope por agente: 2 $.
- En los PR que tocan estos archivos se ejecuta todo menos el agente, sin secretos.

## Qué no prueban

Safari (WebKit), Garmin, Strava, TrainerPlan, el correo ni la IA.
