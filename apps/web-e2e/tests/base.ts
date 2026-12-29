import { expect, test as base, type Page } from "@playwright/test";

/**
 * `test` con vigilancia: al acabar, falla si la página ha lanzado un error, si algo propio ha
 * respondido con un error o si se ha escrito un error en la consola. Lo de fuera (animaciones de
 * ExerciseDB, mapas) se bloquea: la prueba no depende de internet.
 */
export const test = base.extend<{ vigilancia: void }>({
  vigilancia: [
    async ({ page, baseURL }, use) => {
      const own = new URL(baseURL!).origin;
      const problems: string[] = [];
      await page.route((url) => /^https?:$/.test(url.protocol) && url.origin !== own, (r) => r.abort());
      page.on("pageerror", (e) => problems.push(`Error en ${page.url()}: ${e.message}`));
      page.on("response", (r) => {
        if (r.status() >= 400 && r.url().startsWith(own)) problems.push(`${r.status()} ${r.request().method()} ${r.url()}`);
      });
      page.on("console", (m) => {
        // Los recursos que no cargan ya salen arriba (propios) o están bloqueados (de fuera).
        if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) problems.push(`Consola en ${page.url()}: ${m.text()}`);
      });
      await use();
      expect(problems, "Errores durante la prueba").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** La pantalla ha cargado del todo, sin mensajes de error y sin salirse por los lados. */
export async function expectHealthy(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Cargando…", { exact: true })).toHaveCount(0);
  await expect(page.locator("p.error")).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "Píxeles que se salen por la derecha").toBeLessThanOrEqual(0);
}

/** Fecha AAAA-MM-DD en Madrid, a `offset` días de hoy. */
export const day = (offset: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(Date.now() + offset * 86_400_000);
