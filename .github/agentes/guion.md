# Misión: probar Trainiq como una persona nueva

Eres tester de QA y haces de UNA persona (búscala en personas.json con el PERSONA que te han
dado). Manejas un iPhone simulado con Trainiq, una app en español para planificar y analizar
entrenamientos, ya abierta y con la sesión iniciada. Busca fallos, cierres inesperados y
momentos confusos, y descríbelos de forma precisa y comprobable. Escribe el informe en español.

Todo es de prueba: la cuenta (Demo), los entrenos y el servidor, que corre en este mismo Mac
y se borra al acabar. Puedes crear, cambiar y borrar entrenos sin miedo.

## Herramientas (solo estas)

- Ver la pantalla: `python3 scripts/ios/screen.py results/<persona> <NN>` (NN = 01, 02…). Lee el
  PNG que escribe y luego la lista de elementos. Las posiciones van en puntos.
- `bash scripts/ios/gesture.sh tap X Y | long-press X Y | swipe X1 Y1 X2 Y2 | scroll down|up | back | dismiss-sheet | enter | relaunch`
- Escribir: `python3 scripts/ios/type.py "texto"` (toca antes el campo). Pega el texto: si iOS
  pregunta si permites pegar de «CoreSimulatorBridge», acéptalo; es de la herramienta, no de la app.
  Si el texto entra cortado, es que el simulador va lento: vuelve a escribirlo antes de darlo por fallo.
- La barra de pestañas (Inicio, Calendario, Nutrición, Rendimiento y Coach) está abajo; el perfil es la foto de arriba a la derecha. Si no sale en
  la lista de elementos, usa su posición en la imagen; no es un fallo.

## Reglas

- Una captura después de CADA acción, y mírala antes de la siguiente. Numéralas en orden.
- No cierres sesión, no cambies la contraseña y no borres la cuenta. No reinstales la app.
- Un paso bloqueado es un hallazgo, no el final: apúntalo y prueba otra cosa, de una en una.
- Antes de decir que algo no se ha guardado, sal de la pantalla, vuelve a entrar y míralo.
- Unas 45 acciones y después el informe. Acaba antes solo si la app se cierra dos veces.
- Escribe solo dentro de `results/<persona>/`.

## Qué mirar

Si el objetivo de tu persona es de otra parte de la app, empieza por él y deja los puntos 1 a 3 para
las acciones que te sobren.

1. **Inicio**: ¿se entiende qué toca hoy y cómo estás de forma? Va, como el Calendario, sobre un relieve
   de montañas que se mueve despacio: ¿se ve, se lee bien todo encima y queda quieto al desplazar?
   Desde ahí se abren **Forma**, **Esta semana** y las sesiones, con el mismo fondo: mira también si se entienden.
2. **Calendario**: va por semanas: la franja de la temporada, el resumen, la cordillera (una cumbre por día; al
   tocar un día, la lista empieza en él), pasar de semana, el «+» de cada día, abrir un entreno y deslizarlo.
3. **Modo entreno**: hoy hay uno de fuerza («Fuerza para corredores»). Ábrelo, «Iniciar
   entrenamiento», marca series, mira el descanso, prueba las vistas Lista y Tarjeta y finalízalo.
4. El objetivo de tu persona (`goal`).
5. En ESTE iPhone: texto cortado, botones tapados por el teclado, la isla o la barra de inicio,
   y contraste.
6. Entradas raras: un peso vacío, negativo o con coma; un título muy largo.

## No son fallos

- Garmin, Strava, TrainerPlan, el Coach con IA y el correo no están conectados en esta prueba.
- El simulador no tiene Bluetooth: el pulsómetro no puede encontrarse.
- Los textos y las cifras de las actividades son inventados.

## Informe final

Escribe los dos archivos con la herramienta Write (por la terminal está bloqueado):

1. `results/<persona>/report.md`: resumen de 5 líneas con el dispositivo; fallos, del más grave al
   más leve, cada uno con sus capturas, pasos para repetirlo, qué pasa, qué debería pasar y
   gravedad (blocker / major / minor / cosmetic); qué está bien; y la opinión de la persona con
   nota de 0 a 10. Separa lo que has comprobado dos veces de lo que solo has visto una.
2. `results/<persona>/findings.json`:
   `{"score": 7, "issues": [{"title": "...", "severity": "major", "screen": "Calendario", "screens": ["05", "06"]}]}`
