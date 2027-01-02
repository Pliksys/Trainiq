import { day, expect, expectHealthy, test } from "./base";

// Cada pantalla abre, enseña lo suyo y no da errores, en escritorio y en móvil.
const SCREENS: [path: string, heading: string | RegExp][] = [
  ["/", /^Hola, /],
  ["/forma", "Forma"],
  ["/semana", "Esta semana"],
  ["/actividades", "Actividades"],
  [`/metricas/${day(0)}`, /./],
  ["/rendimiento", "Rendimiento"],
  ["/nutricion", "Nutrición"],
  ["/nutricion?ver=semana", "Nutrición"],
  ["/nutricion?ver=recetas", "Nutrición"],
  ["/nutricion?ver=alimentos", "Nutrición"],
  ["/peso", "Peso"],
  ["/coach", "Coach"],
  ["/coach?t=planificar", "Coach"],
  ["/coach?t=claude", "Coach"],
  ["/ejercicios", "Ejercicios"],
  ["/admin", "Admin"],
  ["/admin?tab=usuarios", "Admin"],
  ["/admin?tab=conexiones", "Admin"],
  ["/admin?tab=sistema", "Admin"],
  ["/admin?tab=registro", "Admin"],
  ...["cuenta", "metricas", "zonas", "material", "avituallamiento", "garmin", "avisos", "apariencia", "ia"].map(
    (s): [string, string] => [`/ajustes?s=${s}`, "Configuración"],
  ),
];

for (const [path, heading] of SCREENS) {
  test(`pantalla ${path.replace(day(0), "hoy")}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: typeof heading === "string" }).first()).toBeVisible();
    await expectHealthy(page);
  });
}

test("calendario", async ({ page }) => {
  await page.goto("/calendario");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectHealthy(page);
});

// Se buscan por la API y no en el calendario: según el día del mes, puede no verse ninguno.
test("la ficha de un entreno previsto y la de una actividad hecha", async ({ page }) => {
  await page.goto("/");
  const token = await page.evaluate(() => localStorage.getItem("trainiq.token"));
  const r = await page.request.get(`/api/calendar?from=${day(-14)}&to=${day(13)}`, { headers: { authorization: `Bearer ${token}` } });
  const { days } = (await r.json()) as { days: { workouts: { id: string; sport: string; title: string }[]; activities: { id: string; title: string }[] }[] };
  const workouts = days.flatMap((d) => d.workouts);
  const pick = (sport: string) => workouts.find((w) => w.sport === sport)!;
  const activity = days.flatMap((d) => d.activities)[0]!;
  const sessions = [["entrenos", pick("bike")], ["entrenos", pick("strength")], ["actividades", activity]] as const;
  for (const [kind, s] of sessions) {
    await page.goto(`/${kind}/${s.id}`);
    await expect(page.getByRole("heading", { name: s.title, level: 1 })).toBeVisible();
    await expectHealthy(page);
  }
});

test("los interruptores de la configuración se distinguen encendidos y apagados", async ({ page }) => {
  await page.goto("/ajustes?s=avisos");
  const on = page.locator(".switch:checked").first();
  await expect(on).toHaveCSS("background-color", "rgb(34, 197, 94)");
  await expect(page.locator(".switch:not(:checked)").first()).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("el menú lleva a cada sección", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Menú" });
  const links = await menu.getByRole("link").all();
  expect(links.length).toBeGreaterThan(3);
  for (const link of links) {
    const to = await link.getAttribute("href");
    await link.click();
    await expect(page).toHaveURL(to!);
    // En el móvil las secciones se deslizan: la abierta tiene que verse entera.
    await expect(link).toBeInViewport({ ratio: 1 });
    await expectHealthy(page);
  }
});

test("el menú va arriba, se queda al bajar y no tapa el principio de la página", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Menú" });
  const saludo = page.getByRole("heading", { name: /Hola/ });
  await expect(saludo).toBeVisible();
  const barra = (await menu.boundingBox())!;
  expect(barra.y).toBeLessThan(20);
  expect((await saludo.boundingBox())!.y).toBeGreaterThanOrEqual(barra.y + barra.height);

  await page.evaluate(() => window.scrollTo(0, 400));
  expect((await menu.boundingBox())!.y).toBe(barra.y);
  await menu.getByRole("button", { name: "Tu perfil" }).click();
  await expect(page.getByRole("menuitem", { name: "Cerrar sesión" })).toBeInViewport({ ratio: 1 });
});
