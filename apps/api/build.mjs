// Empaqueta la API (y @trainiq/core) en un único fichero ESM para la imagen.
import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });

await build({
  entryPoints: ["src/main.ts"],
  outdir: "dist",
  entryNames: "server",
  chunkNames: "chunks/[name]-[hash]",
  outExtension: { ".js": ".mjs" },
  // Con splitting los import() dinámicos (PGlite) siguen siendo dinámicos.
  splitting: true,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  // PGlite solo se usa en desarrollo y lleva ficheros wasm: no se empaqueta.
  external: ["@electric-sql/pglite"],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
cpSync("drizzle", "dist/drizzle", { recursive: true });
