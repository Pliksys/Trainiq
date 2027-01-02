# Nutrición

Diario de comidas con objetivo diario de kcal y macros, base de alimentos, códigos de barras y
recetas. Web: `/nutricion`. App: pestaña Nutrición y tarjeta en Inicio. Claude: herramientas del MCP.

## Objetivo del día (`packages/core/src/nutrition.ts`)

- La base son gramos de proteínas, hidratos y grasas; las kcal salen de ellos (4/4/9). Sin
  objetivos guardados se propone una base a partir del peso del perfil.
- Con «Sumar lo que gasto entrenando», cada día suma sus kcal de entrenar, en hidratos o repartidas:
  - hecho: kcal de la actividad menos el reposo de ese rato (como en «Tu día», `services/garminHome.ts`);
    sin kcal del reloj, lo que suele gastar en ese deporte;
  - previsto: lo mismo, con la duración planificada. Un día pasado sin hacer no suma.
- «Quemadas» es lo de Garmin. El balance de hoy compara las previstas con comer el objetivo.

## Plan semanal con IA (`packages/core/src/nutritionPlan.ts`, `services/nutritionPlan.ts`)

Con un objetivo puesto (bajar, mantener o subir), cada semana tiene su plan y manda sobre la base
fija. Web: `/nutricion?ver=semana`. App: Nutrición › Semana.

- **Los números los pone core, no la IA.** Objetivo del día = lo que gasta sin entrenar + el ajuste
  del plan + el entreno de ese día. El entreno se suma siempre con lo que haya en el calendario:
  si cambia, cambia el objetivo. Las proteínas y grasas van por kg y los hidratos son el resto.
- «Lo que gasta sin entrenar» sale de Garmin (o del peso, si no hay) más la corrección de las revisiones.
- La IA reparte el ajuste entre los días, escribe el porqué y atiende los cambios («el jueves como fuera»).
  `fitPlanDays` recorta lo que se salga de los límites. Sin IA, el reparto lo hace Trainiq.
- Límites: bajar como mucho un 0,5 % del peso a la semana y subir un 0,25 %; nunca menos de 30 kcal por
  kg de masa magra (sin contar el entreno); sin recorte los 7 días antes de una carrera A y los 2 de una B.
- **Revisión**: con los últimos 21 días compara el peso con lo previsto. Solo corrige si el peso se separa más de
  0,1 kg por semana y lo apuntado dice que el gasto estimado falla en ese sentido: la mitad de la diferencia, como
  mucho 200 kcal por revisión y 400 en total. Con pocos pesajes o pocos días apuntados no toca nada, y los
  mismos días no corrigen dos veces.
- Los lunes por la mañana se prepara la propuesta y llega un aviso. No cambia nada hasta aceptarla;
  mientras, sigue el reparto anterior. Los días pasados conservan su objetivo.
- Al llegar al peso buscado, el plan pasa a mantener.

## Menú de casa (`packages/core/src/nutritionMenu.ts`, `services/nutritionMenu.ts`)

Los platos que se cocinan en casa se pasan una vez por semana: escritos, dictados con el teclado, en foto o
usando los de otra semana. Web: `/nutricion?ver=semana`. App: Nutrición › Semana.

- La IA coloca cada plato en su día y completa lo demás con recetas, habituales y genéricos de Ciqual. Lo que
  no está en ninguna lista lleva valores estimados por ración («estimado»).
- **Las raciones las pone core** (`fitMenu`) cada vez que se mira, con lo que queda del objetivo del día: primero
  las de casa (de media a dos raciones) y, si no basta, el resto (±30 %). Una cantidad puesta a mano no se mueve.
- Corregir los valores de un plato, o ponerle una receta, vale para todos los días que falten y para las próximas
  semanas (se reconoce por el nombre).
- La cabecera de cada comida suma todo lo que tiene dentro, apuntado o no, y dice cuánto falta por apuntar
  (`mealTotal` en core). El total del día y lo que te queda solo cuentan lo apuntado.
- En el diario, lo previsto sale en gris y se apunta con un toque. Si en una comida se apunta otra cosa, lo
  previsto de esa comida deja de contar. Al borrar el apunte, vuelve a estar previsto.
- «Ajustar el resto del día» («hoy ceno pizza fuera») cambia solo lo que falta por comer.
- La foto del menú no se guarda; el texto, sí, para usarlo otra vez.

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
- Al tocar la fecha se abre el calendario para ir a cualquier día; «Hoy» sale cuando se mira otro.
- «Sueles…», «Repetir» y «Recientes» salen de lo apuntado en esa comida las últimas semanas.
- Sin conexión, la app enseña lo último cargado; apuntar pide conexión.
