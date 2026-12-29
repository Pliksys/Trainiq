import { defineConfig } from "@playwright/test";

// Con BASE_URL se prueba un servidor ya arrancado con los datos de demo (en la CI, la imagen de
// producción con PostgreSQL). Sin ella, se arranca uno con servidor.mjs.
const external = process.env.BASE_URL;
const port = 8099;
const baseURL = external ?? `http://127.0.0.1:${port}`;

export const SESSION = "test-results/.sesion.json";
const signedIn = { storageState: SESSION };

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Sin reintentos: una prueba que falla a veces es un fallo que hay que mirar.
  retries: 0,
  workers: 4,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    actionTimeout: 10_000,
  },
  projects: [
    { name: "sesion", testMatch: "sesion.setup.ts" },
    { name: "escritorio", dependencies: ["sesion"], use: { ...signedIn, viewport: { width: 1440, height: 900 } } },
    { name: "movil", dependencies: ["sesion"], use: { ...signedIn, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" } },
  ],
  webServer: external ? undefined : { command: "node servidor.mjs", env: { PORT: String(port) }, url: `${baseURL}/healthz`, timeout: 120_000, reuseExistingServer: false },
});
