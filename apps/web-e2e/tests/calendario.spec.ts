import { day, expect, test } from "./base";

/** Lunes de la semana de una fecha. */
const monday = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

test("pasar de semana con las flechas, las filas y la temporada", async ({ page }) => {
  await page.goto("/calendario");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toContainText("Esta semana");
  await expect(page.locator(`#day-${day(0)}`)).toBeVisible();

  await page.getByRole("button", { name: "Semana siguiente" }).click();
  await expect(page.locator(`#day-${monday(day(7))}`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`d=${monday(day(7))}`));
  await page.getByRole("button", { name: "Hoy", exact: true }).click();
  await expect(title).toContainText("Esta semana");

  // Al tocar otra semana en su fila, se abre arriba.
  await page.getByRole("button", { name: /^Abrir la semana del/ }).last().click();
  await expect(page.locator(`#day-${monday(day(-14))}`)).toBeVisible();

  await page.getByRole("region", { name: "Temporada" }).getByRole("button").first().click();
  await expect(page.locator(`#day-${monday(day(-91))}`)).toBeVisible();
  // Lejos de la temporada de hoy, la franja se centra en la semana elegida.
  await page.goto(`/calendario?d=${day(-700)}`);
  await expect(page.locator(".wk-hits [aria-current]")).toHaveCount(1);
});

test("en el móvil, la lista empieza en el día elegido", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Solo en el calendario del móvil");
  await page.goto(`/calendario?d=${monday(day(7))}`);
  const days = page.locator(".wk-day:visible");
  await expect(days).toHaveCount(7);
  await page.locator(".wk-pick button").nth(3).click();
  await expect(days).toHaveCount(4);
});

test("arrastrar un entreno a otro día y a otra semana", async ({ page, isMobile }) => {
  test.skip(isMobile, "Con el ratón");
  await page.goto("/");
  const token = await page.evaluate(() => localStorage.getItem("trainiq.token"));
  const headers = { authorization: `Bearer ${token}` };
  // Lejos de hoy: esas semanas están vacías.
  const week = monday(day(210));
  const plus = (n: number) => new Date(Date.parse(week) + n * 86_400_000).toISOString().slice(0, 10);
  const created = await page.request.post("/api/workouts", { headers, data: { date: week, sport: "run", title: "Para arrastrar", plannedDurationS: 2700, plannedTss: 40 } });
  const { id } = (await created.json()) as { id: string };
  const date = async () => ((await (await page.request.get(`/api/workouts/${id}`, { headers })).json()) as { date: string }).date;

  await page.goto(`/calendario?d=${week}`);
  // Hasta que cargan la temporada y las demás semanas, todo se mueve: el arrastre empezaría en otro sitio.
  await expect(page.getByRole("region", { name: "Temporada" })).toBeVisible();
  await expect(page.locator(".wk-row").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  // Con `steps`, el ratón va poco a poco, como una mano.
  await page.locator(".cc", { hasText: "Para arrastrar" }).dragTo(page.locator(`#day-${plus(2)}`), { steps: 10 });
  await expect(page.locator(`#day-${plus(2)} .cc`)).toHaveText(/Para arrastrar/);
  expect(await date()).toBe(plus(2));
  // La primera fila es la semana siguiente.
  const next = page.locator(".wk-row").first().locator(".wk-row-days > div").first();
  // A la vista antes de pulsar: si la página baja con el botón ya pulsado, el arrastre no empieza.
  await next.scrollIntoViewIfNeeded();
  await page.locator(".cc", { hasText: "Para arrastrar" }).dragTo(next, { steps: 10 });
  await expect(page.locator(".wk-chip", { hasText: "Para arrastrar" })).toBeVisible();
  expect(await date()).toBe(plus(7));
  await page.request.delete(`/api/workouts/${id}`, { headers });
});
