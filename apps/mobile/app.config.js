// La versión visible de la app es la de la plataforma (package.json raíz): web, API y app
// salen siempre con el mismo número. El número de compilación lo sube EAS (remoto).
const { version } = require("../../package.json");

module.exports = ({ config }) => ({ ...config, version });
