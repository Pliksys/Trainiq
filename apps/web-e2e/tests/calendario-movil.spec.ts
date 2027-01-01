import { day, expect, test } from "./base";

// El mes de arriba y la agenda van a la par: el día elegido no salta al plegar el mes ni al tocar
// un día de otro mes.
test("plegar el mes y tocar un día del mes siguiente", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Solo en el calendario del móvil");
  await page.goto("/calendario");
  const picked = page.locator(".mcal-day.sel");
  const today = String(Number(day(0).slice(8)));
  await expect(picked).toHaveText(today);
  await page.getByRole("button", { name: "Ocultar" }).click();
  await page.waitForTimeout(1000);
  await expect(picked).toHaveText(today);
  await page.getByRole("button", { name: "Ver mes" }).click();
  // En un mes de cuatro semanas justas no se ve ningún día de otro mes.
  const other = page.locator(".mcal-day.out").last();
  if (!(await other.count())) return;
  const number = await other.textContent();
  await other.click();
  await page.waitForTimeout(1000);
  await expect(picked).toHaveText(number!);
});
