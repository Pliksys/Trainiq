import { day, expect, expectHealthy, test } from "./base";

// Tarjeta de un entreno en el calendario o en «Esta semana» (en el móvil, los días pasados no se ven).
const CARD = ".wk:visible, .cc:visible";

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
  await editor.getByLabel("TSS (manual)").fill("40");
  await editor.getByRole("button", { name: "Guardar" }).click();
  await expect(editor).toBeHidden();

  await page.reload();
  await page.locator(CARD, { hasText: title }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Editar entreno" });
  await expect(edit.getByLabel("Duración (manual)")).toHaveValue("45:00");
  await expect(edit.getByLabel("TSS (manual)")).toHaveValue("40");
  await edit.getByLabel("Título").fill(`${title} (cambiado)`);
  await edit.getByRole("button", { name: "Guardar" }).click();
  await expect(edit).toBeHidden();

  await page.goto("/calendario");
  const card = page.locator(CARD, { hasText: `${title} (cambiado)` });
  await expect(card).toContainText("40 TSS");
  // Con un entreno copiado, un clic en su tarjeta lo sigue abriendo.
  if (!isMobile) {
    // Si la ficha queda abajo, el desplazamiento hasta ella cierra el menú: se vuelve a abrir.
    await expect(async () => {
      await card.click({ button: "right" });
      await page.getByText("Copiar", { exact: true }).click({ timeout: 1000 });
    }).toPass();
    await expect(page.locator(".cal-clip")).toBeVisible();
  }
  await card.click();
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
  // La báscula pesa de 0,05 en 0,05 kg: un peso así no puede impedir guardar lo demás.
  const valid = await page.getByLabel("Peso").evaluate((e: HTMLInputElement) => {
    e.value = "71.35";
    return e.checkValidity();
  });
  expect(valid, "El campo Peso admite 71,35 kg").toBe(true);
});

test("la duración admite coma, y la que no se entiende no se guarda ni borra la que había", async ({ page, isMobile }, info) => {
  const word = "Supercalifragilisticoespialidoso".repeat(2);
  await page.goto("/calendario");
  const token = await page.evaluate(() => localStorage.getItem("trainiq.token"));
  const headers = { authorization: `Bearer ${token}` };
  // Un entreno propio de la prueba, con un título que no se puede partir por los espacios.
  const date = day(0);
  const created = await page.request.post("/api/workouts", { headers, data: { date, sport: "run", title: `${word} ${info.project.name}`, plannedDurationS: 2700 } });
  const { id } = (await created.json()) as { id: string };

  await page.goto(`/entrenos/${id}`);
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Editar entreno" });
  const duration = edit.getByLabel("Duración (manual)");
  await duration.fill("-10");
  await edit.getByRole("button", { name: "Guardar" }).click();
  await expect(edit).toBeVisible();
  await expect(duration).toHaveAttribute("aria-invalid", "true");
  await duration.fill("50,5");
  await edit.getByLabel("Copiar al día").fill(day(20));
  await edit.getByRole("button", { name: "Copiar a…" }).click();
  await expect(edit.getByRole("status")).toContainText("Copiado al");
  await duration.press("Enter");
  await expect(edit).toBeHidden();
  await page.reload();
  await expect(page.getByText("50:30").first()).toBeVisible();
  await expectHealthy(page);

  // El título largo no se sale de su tarjeta ni de la página.
  for (const path of ["/", "/semana", "/calendario"]) {
    await page.goto(path);
    // Inicio solo enseña los dos primeros entrenos de hoy: puede no salir.
    if (path !== "/") {
      const card = page.locator(CARD, { hasText: word }).first();
      await expect(card).toBeVisible();
      expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    }
    await expectHealthy(page);
  }
  await page.request.delete(`/api/workouts/${id}`, { headers });
});

test("una receta con el nombre y un ingrediente largos cabe en la pantalla", async ({ page }, info) => {
  const name = `${"Supercalifragilisticoespialidoso".repeat(3)} ${info.project.name}`;
  page.on("dialog", (d) => void d.accept());
  await page.goto("/nutricion?ver=recetas");
  await page.getByRole("button", { name: "Nueva receta" }).click();
  const form = page.getByRole("dialog", { name: "Nueva receta" });
  await form.getByLabel("Nombre").fill(name);
  await form.getByRole("button", { name: "Añadir ingrediente" }).click();
  const add = page.getByRole("dialog", { name: "Añadir ingrediente" });
  await add.getByRole("searchbox").fill("avena en copos");
  await add.getByRole("button", { name: /^Avena en copos precocida/ }).click();
  const food = page.getByRole("dialog", { name: "Avena en copos precocida" });
  await food.getByLabel("Cantidad").fill("150");
  await food.getByRole("button", { name: "Añadir ingrediente" }).click();
  await expect(food).toBeHidden();
  // La cantidad se lee entera.
  const amount = form.locator(".list-row", { hasText: "Avena en copos" }).locator("input");
  await expect(amount).toHaveValue("150");
  const cut = await amount.evaluate((e) => e.getBoundingClientRect().right - e.parentElement!.getBoundingClientRect().right);
  expect(cut, "Píxeles de la cantidad tapados").toBeLessThanOrEqual(0);
  expect(await amount.evaluate((e) => e.clientWidth)).toBeGreaterThanOrEqual(60);
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(form).toBeHidden();

  await page.reload();
  const card = page.getByRole("button", { name });
  await expect(card).toBeVisible();
  await expectHealthy(page);
  await card.click();
  const recipe = page.getByRole("dialog", { name });
  await recipe.getByRole("button", { name: "Editar" }).click();
  await page.getByRole("dialog", { name: "Editar receta" }).getByRole("button", { name: "Borrar" }).click();
  await expect(card).toHaveCount(0);
});

test("la ficha de fuerza abre la del ejercicio encima y se vuelve a ella", async ({ page }) => {
  await page.goto("/");
  const token = await page.evaluate(() => localStorage.getItem("trainiq.token"));
  const headers = { authorization: `Bearer ${token}` };
  const exercise = { exerciseId: "back-squat", name: "Sentadilla trasera con barra", sets: [{ setType: "working", reps: 5, load: { type: "kg", value: 80 } }] };
  const created = await page.request.post("/api/workouts", {
    headers,
    data: { date: day(25), sport: "strength", title: "Fuerza de la prueba", strength: { blocks: [{ type: "single", exercises: [exercise] }] } },
  });
  const { id } = (await created.json()) as { id: string };

  await page.goto(`/entrenos/${id}`);
  await page.getByRole("button", { name: exercise.name }).last().click();
  const sheet = page.getByRole("dialog", { name: exercise.name });
  await expect(sheet.getByText("Músculos principales")).toBeVisible();
  // La ventana se ve entera, no encerrada en la tarjeta desde la que se abre.
  const box = (await sheet.boundingBox())!;
  expect(box.width).toBeGreaterThan(Math.min(page.viewportSize()!.width, 900) - 40);
  await expectHealthy(page);
  await sheet.getByRole("button", { name: "Sesión" }).or(sheet.getByRole("button", { name: "Entreno" })).first().click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("heading", { name: "Fuerza de la prueba" })).toBeVisible();
  await page.request.delete(`/api/workouts/${id}`, { headers });
});

test("una zona con los límites al revés no se guarda y la tabla cabe en la ventana", async ({ page }) => {
  await page.goto("/ajustes?s=zonas");
  await page.locator(".modal").getByText("Por defecto").first().click();
  const lthr = page.getByLabel("FC umbral (LTHR)");
  const was = await lthr.inputValue();
  await lthr.fill("230");
  await expect(page.getByRole("alert")).toContainText("menor que la FC máxima");
  await lthr.fill(was);
  await page.getByLabel("Modelo de zonas").selectOption("custom");
  const row = page.locator(".zones-edit tbody tr").nth(1);
  await row.locator('input[type="number"]').nth(1).fill("10");
  await expect(page.getByRole("alert")).toContainText("tiene que ser mayor");
  await expect(page.getByRole("button", { name: "Guardar", exact: true })).toBeDisabled();
  const over = await page.locator(".zones-edit").evaluate((e) => e.getBoundingClientRect().right - e.closest(".modal")!.getBoundingClientRect().right);
  expect(over).toBeLessThanOrEqual(0);
  await expectHealthy(page);
});
