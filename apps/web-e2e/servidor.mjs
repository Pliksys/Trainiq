// Arranca Trainiq con los datos de demo en una base de datos nueva (PGlite, carpeta temporal) y
// sirviendo la web ya compilada (`pnpm --filter @trainiq/web build`). Nada sale a servicios de
// verdad. Lo usan las pruebas en local y los agentes de la web. Puerto: PORT (8080 por defecto).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const api = path.resolve(here, "../api");
const web = path.resolve(here, "../web/dist");
if (!existsSync(path.join(web, "index.html"))) {
  console.error("Falta la web compilada: pnpm --filter @trainiq/web build");
  process.exit(1);
}
const dir = mkdtempSync(path.join(tmpdir(), "trainiq-e2e-"));
const env = {
  ...process.env,
  PORT: process.env.PORT ?? "8080",
  HOST: "127.0.0.1",
  DATABASE_URL: `pglite:${path.join(dir, "db")}`,
  TRAINIQ_WEB_DIR: web,
  TRAINIQ_TRAINERPLAN_API_URL: "off",
  TRAINIQ_PUSH: "off",
  // El relieve de Inicio se baja de internet; para verlo de verdad en local: TRAINIQ_TERRAIN_URL= (vacía).
  TRAINIQ_TERRAIN_URL: process.env.TRAINIQ_TERRAIN_URL ?? "off",
};
const tsx = ["--import", "tsx"];
const clean = () => rmSync(dir, { recursive: true, force: true });
const seed = spawnSync(process.execPath, [...tsx, "src/scripts/seed-demo.ts"], { cwd: api, env, stdio: "inherit" });
if (seed.status !== 0) {
  clean();
  process.exit(1);
}
const server = spawn(process.execPath, [...tsx, "src/main.ts"], { cwd: api, env, stdio: "inherit" });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => server.kill(s));
server.on("exit", (code) => {
  clean();
  process.exit(code ?? 0);
});
