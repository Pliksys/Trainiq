import { expect, expectHealthy, test } from "./base";

// El relieve de verdad se baja de internet (docs/inicio.md): aquí, una loma inventada.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

const W = 32;
const H = 24;
const bytes = Buffer.alloc(W * H * 2);
for (let i = 0; i < W * H; i++) bytes.writeUInt16BE(Math.round(65_535 * (0.5 + 0.5 * Math.sin(i / 7) * Math.cos(i / W / 3))), i * 2);
const RELIEF = { cx: 0.5042, cy: 0.3693, span: 0.0002, w: W, h: H, heights: bytes.toString("base64") };

for (const [name, path] of [["Inicio", "/"], ["Calendario", "/calendario"], ["Forma", "/forma"], ["Esta semana", "/semana"], ["Coach", "/coach"]] as const) {
  test(`${name} sobre el terreno en 3D`, async ({ page }) => {
    // Quieto y conservando lo pintado: sin tarjeta gráfica (CI), animarlo deja el navegador sin aire.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, o?: object) => unknown;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, o?: object) {
        return get.call(this, type, type === "webgl2" ? { ...o, preserveDrawingBuffer: true } : o);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.route("**/api/activities/*/relief", (r) => r.fulfill({ json: { relief: RELIEF } }));
    await page.goto(path);
    await expect(page.locator(".terrain canvas")).toHaveCount(2);
    // Según el día de la semana, la demo tiene también un entreno por hacer, que sale antes que la sesión con recorrido.
    if (path === "/") {
      const done = page.getByRole("group", { name: "Sesiones de hoy" }).getByRole("button", { name: /Series junto al río/ });
      if (await done.count()) await done.click();
      await expect(page.locator(".terrain-tip")).toHaveText(/^km \d+,\d · /);
    }
    // Está pintado: hay más de un color.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const c = document.createElement("canvas");
          c.width = c.height = 16;
          const x = c.getContext("2d")!;
          x.drawImage(document.querySelector<HTMLCanvasElement>(".terrain canvas")!, 0, 0, 16, 16);
          return new Set(new Uint32Array(x.getImageData(0, 0, 16, 16).data.buffer)).size;
        }),
      )
      .toBeGreaterThan(1);
    await expectHealthy(page);
  });
}

test("la ficha de una actividad con GPS lleva su ruta sobre el terreno", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/activities/*/relief", (r) => r.fulfill({ json: { relief: RELIEF } }));
  await page.goto("/");
  const token = await page.evaluate(() => localStorage.getItem("trainiq.token"));
  const home = await page.request.get("/api/home", { headers: { authorization: `Bearer ${token}` } });
  const { terrain } = (await home.json()) as { terrain: string };
  await page.goto(`/actividades/${terrain}`);
  await expect(page.locator(".terrain-tip")).toHaveText(/^km \d+,\d · /);
  await expect(page.getByRole("heading", { name: /^Vuelta a vuelta/ })).toBeVisible();
  await expectHealthy(page);
});
