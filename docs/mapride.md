# MapRide

[MapRide](https://github.com/Pliksys/RodaMap) es la app de rodillo de Pliksys. Muestra
los entrenos de bici estructurados de Trainiq en un apartado **Trainiq** de *Entrena*,
para rodarlos en ERG.

## Conexión

MapRide se conecta con **OAuth 2.1 + PKCE**, el mismo servidor de autorización que usa
el conector MCP:

1. La primera vez se registra como cliente (`POST /oauth/register`) con la
   `redirect_uri` `com.pliksys.mapride:/trainiq`. Es un esquema privado de app nativa
   (RFC 8252 §7.1); `validRedirectUri` solo admite esquemas con forma de dominio
   invertido.
2. Abre `/oauth/authorize` en el navegador del sistema. El atleta entra en Trainiq y
   pulsa **Permitir**.
3. Cambia el código por un token de acceso (`tiq_…`, 1 hora) y uno de refresco
   (90 días) en `/oauth/token`. Los guarda solo en el dispositivo.

La conexión aparece en *Configuración → IA (MCP)* y desde ahí se puede revocar.

## Datos del ciclista

`GET /api/mapride/athlete` devuelve `ftp`, `weightKg`, `maxHr`, `restHr`, `lthr` y
`updatedAt` (también van en `athlete` dentro de la respuesta de los entrenos). Con
Trainiq conectado, MapRide copia FTP, peso y FC máxima y en reposo en sus ajustes al
abrirse: Trainiq manda y MapRide no escribe nada aquí.

## Entrenos

`GET /api/mapride/workouts?from=&to=` devuelve:
- `ftp`;
- los entrenos de bici con estructura del rango (por defecto, de ayer a 14 días vista;
  62 días como mucho), cada uno con `done` (ya tiene actividad), `updatedAt` y `workout`
  en el formato de MapRide.

`toMapRideWorkout` (`@trainiq/core`) convierte cada entreno:
- Las repeticiones van expandidas.
- La potencia en % de FTP o en zonas va en **fracción de FTP**: MapRide la aplica con su
  propio FTP.
- La potencia en vatios va en vatios.
- Los objetivos de pulso, ritmo o RPE no se pueden llevar en ERG. Se convierten a la
  fracción de FTP equivalente (la misma estimación que el TSS) y el objetivo original va
  en la etiqueta del paso.
- Los pasos por distancia o «hasta pulsar vuelta» llevan una duración estimada.

La actividad que se graba en MapRide sube a Garmin y de ahí vuelve a Trainiq, donde se
vincula sola con el entreno planificado.

## Abrir un entreno en MapRide

Los entrenos de bici con estructura (sin hacer) llevan el botón **Abrir en MapRide** en la
web y en la app de iOS:

- La app de iOS abre `mapride://trainiq-workout/<id>`; si MapRide no está instalada, abre
  la página de abajo.
- La web abre `/mapride/<id>` (pública, no hace falta haber entrado en Trainiq en ese
  navegador). En el iPhone o el iPad intenta abrir `mapride://trainiq-workout/<id>` al
  cargar y da el botón; en el ordenador enseña un **QR** de esa misma página para abrirla
  con la cámara del dispositivo del rodillo.
- MapRide (ruta `trainiq-workout/[id]`) espera a que haya sesión en MapRide, conecta
  Trainiq si hace falta (el OAuth de siempre), pide `GET /api/mapride/workouts/:id` (el
  entreno en su formato, de cualquier fecha; 404 si no es de bici con estructura), lo
  guarda en la biblioteca como desde *Entrena → Trainiq* y lo abre.
