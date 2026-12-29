import { day, expect, test } from "./base";

// Tarjeta de un entreno en la agenda (móvil) o en el calendario (escritorio).
const CARD = ".wk, .cc";

// Lo que se guarda sigue ahí al recargar. Escritorio y móvil corren a la vez con la misma cuenta:
// cada uno usa su título, su día y su campo.

test("crear, cambiar y borrar un entreno", async ({ page, isMobile }, info) => {
  const title = `Rodaje de prueba ${info.project.name}`;
  page.on("dialog", (d) => void d.accept());
  await page.goto("/calendario");
  if (isMobile) await page.getByRole("button", { name: "Añadir entreno o evento" }).click();
  else await page.locator(".today").getByRole("button", { name: "Añadir" }).click();
  await page.getByRole("dialog", { name: "Añadir" }).getByRole("button", { name: "Carrera" }).last().click();

  const editor = page.getByRole("dialog", { name: "Nuevo entreno" });
  await editor.getByLabel("Título").fill(title);
  await expect(editor.getByLabel("Fecha")).toHaveValue(day(0));
  await editor.getByLabel("Duración (manual)").fill("45:00");
  await editor.getByRole("button", { name: "Guardar" }).click();
  await expect(editor).toBeHidden();

  await page.reload();
  await page.locator(CARD, { hasText: title }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Editar entreno" });
  await expect(edit.getByLabel("Duración (manual)")).toHaveValue("45:00");
  await edit.getByLabel("Título").fill(`${title} (cambiado)`);
  await edit.getByRole("button", { name: "Guardar" }).click();
  await expect(edit).toBeHidden();

  await page.goto("/calendario");
  await page.locator(CARD, { hasText: `${title} (cambiado)` }).click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await edit.getByRole("button", { name: "Borrar" }).click();
  await expect(edit).toBeHidden();
  await page.goto("/calendario");
  await expect(page.locator(CARD).first()).toBeVisible();
  await expect(page.locator(CARD, { hasText: title })).toHaveCount(0);
});

test("apuntar una comida", async ({ page, isMobile }) => {
  await page.goto(`/nutricion?fecha=${day(isMobile ? 40 : 41)}`);
  await page.getByRole("button", { name: "Añadir a desayuno" }).click();
  const add = page.getByRole("dialog", { name: /^Añadir/ });
  await add.getByRole("searchbox").fill("manzana");
  await add.getByRole("button", { name: /^Manzana \(con piel\)/ }).click();
  const food = page.getByRole("dialog", { name: "Manzana (con piel)" });
  await food.getByLabel("Cantidad").fill("200");
  await food.getByRole("button", { name: /^Añadir/ }).click();
  await expect(food).toBeHidden();

  await page.reload();
  const row = page.getByRole("row", { name: /Manzana \(con piel\)/ });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("200 g");
});

test("cambiar un ajuste", async ({ page, isMobile }) => {
  const [label, value] = isMobile ? ["Altura", "178"] : ["FC en reposo", "47"];
  await page.goto("/ajustes?s=metricas");
  await page.getByLabel(label).fill(value);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText("Guardado", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(label)).toHaveValue(value);
});
