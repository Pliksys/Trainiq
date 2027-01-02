import type { Page } from "@playwright/test";
import { expect, expectHealthy, test } from "./base";

// El relieve de verdad se baja de internet (docs/inicio.md): aquí, una loma inventada.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

const W = 32;
const H = 24;
const bytes = Buffer.alloc(W * H * 2);
for (let i = 0; i < W * H; i++) bytes.writeUInt16BE(Math.round(65_535 * (0.5 + 0.5 * Math.sin(i / 7) * Math.cos(i / W / 3))), i * 2);
const RELIEF = { cx: 0.5042, cy: 0.3693, span: 0.0002, w: W, h: H, heights: bytes.toString("base64") };

/**
 * Abre en Inicio la sesión con recorrido. Según el día de la semana, la demo tiene también un entreno por hacer,
 * que sale antes: hay que esperar a que carguen las sesiones para saber si hace falta elegirla.
 */
async function openRun(page: Page) {
  await expect(page.locator(".hero").getByText("Series junto al río").first()).toBeVisible();
  const done = page.getByRole("group", { name: "Sesiones de hoy" }).getByRole("button", { name: /Series junto al río/ });
  if (await done.count()) await done.click();
}

for (const [name, path] of [["Inicio", "/"], ["Calendario", "/calendario"], ["Forma", "/forma"], ["Esta semana", "/semana"], ["Coach", "/coach"], ["Nutrición", "/nutricion"], ["Actividades", "/actividades"]] as const) {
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
    await expect(page.locator(".terrain canvas")).toHaveCount(1);
    if (path === "/") {
      await openRun(page);
      await expect(page.locator(".terrain-tip")).toHaveText(/^km \d+,\d · \d+:\d\d \/km · /);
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
  await expect(page.locator(".terrain-tip")).toHaveText(/^km \d+,\d · \d+:\d\d \/km · /);
  await expect(page.getByRole("heading", { name: /^Vuelta a vuelta/ })).toBeVisible();
  await expectHealthy(page);
});

test("el mapa de la ruta se gira con el dedo, se amplía y se cierra con Esc", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/activities/*/relief", (r) => r.fulfill({ json: { relief: RELIEF } }));
  await page.goto("/");
  await openRun(page);
  const tip = page.locator(".terrain-tip").first();
  await expect(tip).toHaveText(/^km \d+,\d · \d+:\d\d \/km · /);
  await expect(tip).toHaveCSS("opacity", "1");

  // Quieto: la etiqueta solo cambia de sitio si gira el mapa.
  const before = await tip.getAttribute("style");
  const space = (await page.locator(".hero-space").boundingBox())!;
  const [x, y] = [space.x + space.width * 0.3, space.y + space.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + space.width * 0.4, y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => tip.getAttribute("style")).not.toBe(before);

  await page.getByRole("button", { name: "Ampliar el mapa" }).click();
  const map = page.getByRole("dialog", { name: "Mapa de Series junto al río" });
  await expect(map.locator(".terrain-tip")).toHaveText(/^km \d+,\d · \d+:\d\d \/km · /);
  await expect(map.locator(".terrain-marks span").first()).toHaveText("2");
  await expect(map.getByRole("button", { name: "Mover" })).toBeVisible();
  await map.getByRole("button", { name: "Seguir" }).click();
  await expect(map.getByRole("button", { name: "Seguir" })).toHaveAttribute("aria-pressed", "true");
  await expect(map.getByRole("button", { name: "Pausa" })).toBeVisible();
  await map.getByRole("button", { name: "Centrar" }).click();
  await expect(map.getByRole("button", { name: "Seguir" })).toHaveAttribute("aria-pressed", "false");
  await expectHealthy(page);
  await page.keyboard.press("Escape");
  await expect(map).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ampliar el mapa" })).toBeFocused();
});

test("con más cosas encima, el mapa sube con la página y se ve entero", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/activities/*/relief", (r) => r.fulfill({ json: { relief: RELIEF } }));
  await page.goto("/");
  await openRun(page);
  const tip = page.locator(".terrain-tip");
  await expect(tip).toHaveText(/^km \d+,\d · \d+:\d\d \/km · /);
  // Del principio del hueco a la etiqueta del punto: siempre lo mismo, también al bajar.
  const gap = async () => Math.round((await tip.boundingBox())!.y - (await page.locator(".hero-space").boundingBox())!.y);
  const before = await gap();
  const moved = async () => Math.abs((await gap()) - before);
  // Como un día con avisos, varias sesiones y la frase del Coach.
  await page.locator(".bento").evaluate((el) => el.before(Object.assign(document.createElement("div"), { style: "height: 260px" })));
  await expect.poll(moved).toBeLessThan(3);
  await page.evaluate(() => window.scrollTo(0, 240));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(240);
  await expect.poll(moved).toBeLessThan(3);
  await expect(tip).toHaveCSS("opacity", "1");
  await expectHealthy(page);
});
