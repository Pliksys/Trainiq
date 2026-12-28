# Nutrición

Diario de comidas con objetivo diario de kcal y macros, base de alimentos, códigos de barras y
recetas. Web: `/nutricion`. App: pestaña Nutrición y tarjeta en Hoy. Claude: herramientas del MCP.

## Objetivo del día (`packages/core/src/nutrition.ts`)

- La base son gramos de proteínas, hidratos y grasas; las kcal salen de ellos (4/4/9). Sin
  objetivos guardados se propone una base a partir del peso del perfil.
- Con «Sumar lo que gasto entrenando», cada día suma sus kcal de entrenar, en hidratos o repartidas:
  - hecho: kcal de la actividad menos el reposo de ese rato (como en «Tu día», `services/garminHome.ts`);
    sin kcal del reloj, lo que suele gastar en ese deporte;
  - previsto: lo mismo, con la duración planificada. Un día pasado sin hacer no suma.
- «Quemadas» es lo de Garmin. El balance de hoy compara las previstas con comer el objetivo.

## Alimentos (`services/foods.ts`)

| Origen | Qué es | Licencia |
|---|---|---|
| `ciqual` | 527 genéricos con nombre en español (`src/data/foods.ts`), al arrancar la API | [Ciqual 2020](https://doi.org/10.5281/zenodo.4770202), ANSES: Etalab / CC BY 4.0 |
| `off` | Productos leídos por su código en [Open Food Facts](https://world.openfoodfacts.org) | ODbL |
| `own` | Los que crea o corrige el atleta: solo los ve él y mandan sobre los demás con el mismo código | — |

- Un código se pide a Open Food Facts la primera vez y se guarda 90 días para todos los usuarios.
  Solo sale de Trainiq el código, sin datos del atleta. La API necesita salir a `world.openfoodfacts.org`.
- Los productos de marca se encuentran por nombre solo si ya se leyeron una vez: la búsqueda por
  nombre de Open Food Facts exige cuenta. Para buscarlos todos habría que importar su volcado.
- Los ids y códigos de Ciqual son estables: el diario y las recetas los referencian.
- Hay que citar las dos fuentes donde se enseñan los alimentos (`Credit` en web y app).

## Foto de la etiqueta (`services/foodLabel.ts`)

Con la IA activada, una foto de la tabla nutricional (en la app, con la cámara o de la fototeca) rellena el formulario. No se guarda nada
hasta que el atleta lo revisa, y la foto no se conserva.

## Diario y recetas (`services/nutrition.ts`)

- Cada apunte copia el nombre y los valores: corregir o borrar un alimento o una receta no cambia
  lo ya apuntado. Las recetas también copian los de sus ingredientes al guardarlas.
- «Sueles…», «Repetir» y «Recientes» salen de lo apuntado en esa comida las últimas semanas.
- Sin conexión, la app enseña lo último cargado; apuntar pide conexión.
