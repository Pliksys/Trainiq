import { SESSION } from "../playwright.config";
import { expect, test } from "./base";

// Entra por la pantalla de inicio de sesión y guarda la sesión para las demás pruebas.
test("iniciar sesión con la cuenta de demo", async ({ page }) => {
  await page.goto("/calendario");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill("demo@trainiq.local");
  await page.getByLabel("Contraseña").fill("demodemo");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/calendario$/);
  await page.context().storageState({ path: SESSION });
});
