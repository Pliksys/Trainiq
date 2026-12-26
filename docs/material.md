# Material: zapatillas y neumáticos

Configuración › Material (web y app) lleva las zapatillas (carrera, caminar, senderismo) y los
neumáticos (bici y BTT) con sus km.

## Cada pieza

| Campo | Qué es |
|---|---|
| Deporte predeterminado | Las actividades nuevas de ese deporte la llevan solas. Unas zapatillas por deporte (al marcar otras, las anteriores dejan de serlo); neumáticos, varios (delantero y trasero). |
| Marca | De una lista (`SHOE_BRANDS`, `TYRE_BRANDS` en `packages/core/src/gear.ts`); con «Otra», se escribe. |
| Modelo, nombre | El nombre es el que se ve; si falta, marca y modelo. |
| Fecha de compra | Opcional. |
| Distancia de inicio | Km que ya tenía al darla de alta. |
| Distancia máxima | La barra se llena al llegar y el contador sigue (750 / 700 km, «máximo superado»). Por defecto 700 km (zapatillas) y 4000 km (neumáticos). |
| Notificación | Casilla «Recibir notificación cuando llegue a» y sus km (pueden no ser el máximo): un aviso push, una vez (vuelve a avisar si se cambian esos km o los de inicio). |

Retirar no borra: pasa a «Retirado», deja de ponerse sola y de ofrecerse en las actividades
(las que ya la llevan la conservan); se puede volver a usar. Eliminar la borra y la quita de
sus actividades.

## Ciclismo virtual y de calle

Una bici es **virtual** (rodillo: MapRide, Zwift, Rouvy…) o **de calle** (`activities.virtual`).
Es el mismo deporte, con sus umbrales, zonas y carga, pero la virtual se ve como «Ciclismo
virtual» y no lleva neumáticos: ni se ponen solos, ni al añadirlos a actividades anteriores.

- Al importar se sabe por el .fit (subdeporte `virtualActivity`, `indoorCycling` o `spin`) o por
  el título (`looksVirtual` en `packages/core/src/sports.ts`).
- En la actividad (web y app) se cambia con «Calle / Virtual»: a virtual se le quitan los
  neumáticos; a calle se le ponen los predeterminados.

## Actividades

- Al crear una actividad (Garmin, Strava, .fit o a mano) se le pone el material predeterminado
  de su deporte (`assignDefaultGear`).
- En la actividad (web y app) se cambia: unas zapatillas; uno o dos neumáticos
  (`PUT /api/activities/:id/gear`).
- Los km de cada pieza = distancia de inicio + la de sus actividades (`activity_gear`).
- **Añadir a actividades anteriores** (en la ficha de la pieza): la pone en las actividades ya
  hechas de su deporte predeterminado (o, sin él, de todos los de su tipo) desde una fecha (por
  defecto, la de compra) que aún no llevan zapatillas (o tienen menos de dos neumáticos).
  Primero se cuentan («Ver cuántas»: actividades y km) y después se añaden
  (`POST /api/gear/:id/backfill`, `dryRun`).

## Avisos

Tras importar (sincronización de Garmin en segundo plano, o desde la API: subir, crear,
sincronizar, cambiar el material) se mira qué piezas acaban de llegar a sus km de aviso
(`gearAlerts`) y se manda un push al móvil, que abre Configuración › Material.

API: `GET/POST /api/gear`, `PATCH/DELETE /api/gear/:id` (`retired: true|false` para retirar),
`POST /api/gear/:id/backfill`,
`GET/PUT /api/activities/:id/gear`. MCP: `list_gear` (solo lectura).
