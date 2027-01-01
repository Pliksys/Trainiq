// Prepara la carpeta de trabajo de un agente: su persona, el guion, el navegador (servidor MCP de
// Playwright) con la sesión ya iniciada, y comprueba sin IA que ese navegador abre Trainiq.
// Uso: node preparar.mjs <persona> <url> <carpeta>
// CHROME: ruta del navegador, si no es el Chrome instalado.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MCP = "@playwright/mcp@0.0.88";
const [id, url, out] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const persona = JSON.parse(readFileSync(path.join(here, "personas.json"), "utf8")).find((p) => p.id === id);
if (!persona) throw new Error(`No hay ninguna persona «${id}» en personas.json`);

const dir = path.resolve(out);
const report = path.join(dir, "informe");
mkdirSync(report, { recursive: true });
copyFileSync(path.join(here, "guion.md"), path.join(dir, "guion.md"));
writeFileSync(path.join(dir, "persona.json"), JSON.stringify(persona, null, 2));

const r = await fetch(`${url}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "demo@trainiq.local", password: "demodemo" }),
});
if (!r.ok) throw new Error(`Inicio de sesión: ${r.status}`);
const { token } = await r.json();
const { nombre: _, ...screen } = persona.pantalla;
const browser = {
  browser: {
    browserName: "chromium",
    isolated: true,
    // En español, o Chrome no admite la coma en los campos numéricos.
    launchOptions: { headless: true, args: ["--lang=es-ES", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }) },
    contextOptions: {
      ...screen,
      locale: "es-ES",
      timezoneId: "Europe/Madrid",
      storageState: { cookies: [], origins: [{ origin: url, localStorage: [{ name: "trainiq.token", value: token }] }] },
    },
  },
  outputDir: report,
};
writeFileSync(path.join(dir, "navegador.json"), JSON.stringify(browser));
const server = { command: "npx", args: ["-y", MCP, "--config", path.join(dir, "navegador.json")], env: { LANGUAGE: "es_ES", LANG: "es_ES.UTF-8" } };
writeFileSync(path.join(dir, "mcp.json"), JSON.stringify({ mcpServers: { playwright: server } }));

// Comprobación: el mismo servidor MCP que usará el agente abre Inicio y hace una captura.
const child = spawn(server.command, server.args, { cwd: dir, env: { ...process.env, ...server.env }, stdio: ["pipe", "pipe", "inherit"] });
const pending = new Map();
let buffer = "";
child.stdout.on("data", (chunk) => {
  buffer += chunk;
  const lines = buffer.split("\n");
  buffer = lines.pop();
  for (const line of lines.filter(Boolean)) {
    const m = JSON.parse(line);
    pending.get(m.id)?.(m);
  }
});
const send = (m) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
let next = 0;
const call = (method, params) =>
  new Promise((resolve, reject) => {
    const n = ++next;
    const timer = setTimeout(() => reject(new Error(`${method}: sin respuesta`)), 60_000);
    pending.set(n, (m) => {
      clearTimeout(timer);
      if (m.error || m.result.isError) reject(new Error(`${method}: ${JSON.stringify(m.error ?? m.result.content)}`));
      else resolve(m.result);
    });
    send({ id: n, method, params });
  });
try {
  await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "comprobar", version: "1" } });
  send({ method: "notifications/initialized" });
  const { tools } = await call("tools/list", {});
  console.log("Herramientas:", tools.map((t) => t.name).join(", "));
  await call("tools/call", { name: "browser_navigate", arguments: { url } });
  await call("tools/call", { name: "browser_wait_for", arguments: { text: "Hola, Demo" } });
  await call("tools/call", { name: "browser_take_screenshot", arguments: { filename: "informe/00.png" } });
  if (!existsSync(path.join(report, "00.png"))) throw new Error("La captura no está en la carpeta del informe");
  console.log(`El navegador de ${id} (${persona.pantalla.nombre}) abre Trainiq con la sesión iniciada`);
} finally {
  child.kill();
}
