import { expect, expectHealthy, test } from "./base";

// El relieve de verdad se baja de internet (docs/inicio.md): aquí, una loma inventada.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

const W = 32;
const H = 24;
const bytes = Buffer.alloc(W * H * 2);
for (let i = 0; i < W * H; i++) bytes.writeUInt16BE(Math.round(65_535 * (0.5 + 0.5 * Math.sin(i / 7) * Math.cos(i / W / 3))), i * 2);
const RELIEF = { cx: 0.5042, cy: 0.3693, span: 0.0002, w: W, h: H, heights: bytes.toString("base64") };

for (const [name, path] of [["Inicio", "/"], ["Calendario", "/calendario"]] as const) {
  test(`${name} sobre el terreno en 3D`, async ({ page }) => {
    await page.route("**/api/activities/*/relief", (r) => r.fulfill({ json: { relief: RELIEF } }));
    await page.goto(path);
    await expect(page.locator(".terrain canvas")).toHaveCount(2);
    if (path === "/") await expect(page.locator(".terrain-tip")).toHaveText(/^km \d+,\d · /);
    // Está pintado: hay más de un color.
    await expect
      .poll(() =>
        // Dentro de un fotograma: fuera, el lienzo de WebGL ya está vacío.
        page.evaluate(
          () =>
            new Promise<number>((done) =>
              requestAnimationFrame(() => {
                const c = document.createElement("canvas");
                c.width = c.height = 16;
                const x = c.getContext("2d")!;
                x.drawImage(document.querySelector<HTMLCanvasElement>(".terrain canvas")!, 0, 0, 16, 16);
                done(new Set(new Uint32Array(x.getImageData(0, 0, 16, 16).data.buffer)).size);
              }),
            ),
        ),
      )
      .toBeGreaterThan(1);
    await expectHealthy(page);
  });
}
