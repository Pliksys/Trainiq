# Peso y báscula Xiaomi

La app de iOS lee la **Mi Body Composition Scale** (XMTZC02HM y XMTZC05HM) por Bluetooth, sin
la app de Xiaomi ni su nube. Cada pesaje se guarda en Trainiq y el último pasa a ser el peso
del perfil: W/kg, Atleta IA y MapRide.

- App: Rendimiento → Peso → **Pesarme**, o subirse a la báscula con Inicio abierto (Configuración →
  Dispositivos). Web: `/peso` (desde Rendimiento e Inicio) para ver, añadir, corregir y borrar.
- El peso puesto a mano (Configuración → Métricas o el MCP) también entra en la evolución.

## Lectura (`packages/core/src/body.ts`)

La báscula emite en el anuncio Bluetooth, sin emparejar ni cifrar: datos de servicio `181b`, 13 bytes.

| Bytes | Qué es |
|---|---|
| 0 | bit 0: libras |
| 1 | bit 1: hay impedancia · bit 5: peso estable · bit 6: jin · bit 7: ya no hay nadie encima |
| 2–8 | fecha y hora de la báscula (no se usa: se desajusta) |
| 9–10 | impedancia en ohmios |
| 11–12 | peso ×200 en kg, ×100 en libras o jin |

`weighingStep` sigue el pesaje: esperando → bailando → estable → con impedancia. Con calcetines no
hay impedancia y se guarda solo el peso. Lo que la báscula sigue emitiendo al bajarse (bit 7) no
cuenta como otro pesaje. Si el peso cambia más de un 5 %, la app pregunta si eres tú.

El formato es de ingeniería inversa de la comunidad
([ESPHome](https://esphome.io/components/sensor/xiaomi_miscale/),
[openScale](https://github.com/oliexdev/openScale/wiki/Supported-scales-in-openScale)). Los modelos
S200 y S400 van cifrados con una clave de la cuenta de Xiaomi y no son compatibles.

## Composición

Grasa, músculo, agua y hueso se **estiman** con las fórmulas de bioimpedancia que usan los
proyectos anteriores (altura, edad, sexo, peso e impedancia). Pueden no coincidir con Zepp Life.
No se guardan: se calculan al leer, así que corregir la altura recalcula todo el histórico. Sin
altura, fecha de nacimiento o sexo (hombre o mujer) no se estiman.

## Límites

- Hay que tener la app abierta al pesarse: los pesajes hechos con ella cerrada no se recuperan.
- La detección automática escucha solo con Inicio en pantalla, para no gastar batería.
- Sin conexión, el pesaje queda pendiente en el iPhone y se envía al volver.
- El texto del permiso de Bluetooth solo habla del pulsómetro. Cambiarlo toca lo nativo
  (`app.json`): hacerlo en la próxima build de TestFlight.
