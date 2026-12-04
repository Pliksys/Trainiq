// Metro con el monorepo pnpm: Expo detecta el workspace solo. Lo único que añadimos es
// resolver los imports relativos `./x.js` de los paquetes TypeScript (@trainiq/core y
// @trainiq/client, escritos al estilo NodeNext) a su fichero `.ts`.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const packagesDir = path.resolve(__dirname, "../../packages") + path.sep;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith(".") && moduleName.endsWith(".js") && context.originModulePath.startsWith(packagesDir)) {
    try {
      return context.resolveRequest(context, moduleName.replace(/\.js$/, ".ts"), platform);
    } catch {
      // No hay .ts: seguir con la resolución normal.
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
