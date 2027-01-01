import { expect, expectHealthy, test } from "./base";

// La demo no tiene clave de IA: aquí se finge el análisis (docs/ia.md).
const SUMMARY = "Vas cargado y toca estarlo: mañana, solo fuerza.";
const BODY = "La fatiga va por encima del estado físico.";

test("la frase de Coach IA sale en Inicio y en Coach, y lleva al análisis de Forma", async ({ page }) => {
  await page.route("**/api/ai", async (r) => {
    const response = await r.fetch();
    await r.fulfill({ response, json: { ...(await response.json()), available: true, enabled: true } });
  });
  const asked: string[] = [];
  await page.route("**/api/ai/analysis**", (r) => {
    asked.push(r.request().method());
    const analysis = { kind: "form", ref: "", summary: SUMMARY, body: BODY, coachNote: "", model: "x", createdAt: new Date().toISOString() };
    return r.fulfill({ json: r.request().method() === "GET" ? { analysis, stale: true } : analysis });
  });
  for (const path of ["/", "/coach"]) {
    await page.goto(path);
    await expect(page.getByText(SUMMARY)).toBeVisible();
  }
  // Aunque los datos hayan cambiado, la frase no paga otro análisis.
  expect(asked.every((m) => m === "GET")).toBe(true);
  await page.getByRole("link", { name: "Ver el análisis" }).click();
  await expect(page).toHaveURL("/forma");
  await expect(page.getByText(BODY)).toBeVisible();
  await expectHealthy(page);
});
