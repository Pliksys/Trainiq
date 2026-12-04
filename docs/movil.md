# App móvil (iOS)

Expo (React Native, SDK 58) con Expo Router en `apps/mobile`. Reutiliza `@trainiq/core`
(cálculos, descripciones de pasos y series) y `@trainiq/client` (API tipada). Habla con
la API pública `https://trainiq.pliksys.com` (Cloudflare), así que funciona sin VPN.

## Qué hace (v0.1)

- **Hoy**: entrenos y actividades del día, forma (CTL/ATL/TSB), semana y próximo objetivo.
- **Calendario**: el mes con puntos arriba y la agenda debajo (como TrainingPeaks);
  deslizar cambia de mes y «Ocultar» deja solo la semana.
- **Entreno**: plan, pasos (repeticiones, objetivos en % FTP, zonas, ritmo) o bloques de
  fuerza con sus series para seguir en el gimnasio, y feedback: RPE, sensaciones y notas.
- **Actividades**: lista por meses, detalle con perfil (potencia, pulso, velocidad,
  altitud) y vueltas; «Subir .fit» desde Archivos.
- **Ajustes**: umbrales, sincronizar Garmin y cerrar sesión.

Sesión: el mismo JWT que la web, guardado en el llavero de iOS (`expo-secure-store`).
Crear y editar entrenos, zonas y la conexión con Garmin siguen en la web (o el MCP).

## Desarrollo

```bash
pnpm --filter @trainiq/mobile start        # Metro; abrir con Expo Go (QR) en el iPhone
pnpm --filter @trainiq/mobile typecheck
pnpm --filter @trainiq/mobile bundle:ios   # empaqueta como en producción (la CI lo hace)
```

- Expo Go (App Store) basta: todos los módulos nativos que usa vienen en Expo Go. El iPhone
  y el ordenador deben estar en la misma red (o `start --tunnel`).
- Otra API: `EXPO_PUBLIC_API_URL=http://192.168.0.x:8080 pnpm --filter @trainiq/mobile start`.
- `metro.config.js` resuelve los imports `./x.js` de los paquetes TypeScript a su `.ts`.
- No añadir dependencias con `pnpm add` a ciegas: usar las versiones de
  `expo/bundledNativeModules.json` (lo que haría `npx expo install`), fijadas sin `~`.

## Instalarla en el iPhone (sin Expo Go)

Con EAS Build (compila en la nube, no hace falta Mac) y una cuenta del **Apple Developer
Program** (99 €/año), desde `apps/mobile`:

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile production   # firma y compila
npx eas-cli@latest submit --platform ios                       # sube a TestFlight
```

`bundleIdentifier`: `com.pliksys.trainiq`. La primera vez EAS crea el proyecto, los
certificados y el perfil de aprovisionamiento. Las actualizaciones solo de JavaScript se
pueden publicar después con `eas update` sin pasar por TestFlight.
