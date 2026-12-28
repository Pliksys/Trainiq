import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, startOfWeek, today, type MenuDay, type MenuWeekView } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { AiService } from "../src/services/ai.js";
import { ciqualId, seedFoods } from "../src/services/foods.js";

const TODAY = today("Europe/Madrid");
const NEXT = addDays(startOfWeek(TODAY), 7);
const TUE = addDays(NEXT, 1);

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let calls: any[] = [];
let reply: () => unknown = () => ({});
const ai = new AiService({
  create: async (p) => {
    calls.push(p);
    return { model: "claude-opus-5-6", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(reply()) }], usage: { input_tokens: 1, output_tokens: 1 } } as never;
  },
});
const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({ method: method as "GET", url, headers: { authorization: `Bearer ${auth}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const mcp = async (name: string, args: unknown) => {
  const res = await app.inject({ method: "POST", url: "/mcp", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const r = JSON.parse(res.body.startsWith("{") ? res.body : res.body.split("\n").find((l) => l.startsWith("data:"))!.slice(5)).result;
  return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
};
const menu = async (): Promise<MenuWeekView> => {
  for (let i = 0; i < 100; i++) {
    const v = (await req("GET", `/api/nutrition/menu?week=${NEXT}`)).body;
    if (v.status !== "generating") return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("no termina");
};
const dish = (date: string, meal: string, name: string, p: object = {}) => ({ date, meal, home: true, name, ref: null, amount: 1, fixed: false, kcal: 600, protein: 40, carbs: 60, fat: 22, ...p });
const items = (d: MenuDay) => d.meals.flatMap((m) => m.items);

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  await seedFoods(handle.db);
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true, ai });
  token = (await req("POST", "/api/auth/register", { email: "a@example.com", password: "supersecreta", name: "A" })).body.token;
}, 60_000);
afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("menú de casa", () => {
  it("necesita la IA y algo que leer", async () => {
    expect((await req("POST", "/api/nutrition/menu", { week: NEXT })).status).toBe(400);
    await req("PUT", "/api/ai", { enabled: false });
    expect((await req("POST", "/api/nutrition/menu", { week: NEXT, text: "Lunes: lentejas" })).body.error).toMatch(/desactivada/);
    await req("PUT", "/api/ai", { enabled: true });
    expect((await req("POST", "/api/nutrition/menu", { week: addDays(TODAY, -14), text: "Lunes: lentejas" })).body.error).toMatch(/pasado/);
  });

  it("coloca los platos, usa recetas y genéricos, y ajusta las raciones al día", async () => {
    await req("POST", "/api/recipes", { name: "Lentejas de casa", servings: 2, items: [{ foodId: ciqualId(20504), amount: 200 }] });
    reply = () => ({
      readable: true,
      text: "Lunes: lentejas de casa",
      items: [
        dish(NEXT, "lunch", "lentejas de casa"),
        dish(NEXT, "dinner", "Tortilla francesa", { kcal: 9000 }),
        dish(NEXT, "breakfast", "Copos", { home: false, ref: "C9311", amount: 60, kcal: 0, protein: 0, carbs: 0, fat: 0 }),
        dish(TUE, "lunch", "Arroz con pollo"),
        dish(addDays(NEXT, 9), "lunch", "Fuera de la semana"),
      ],
    });
    const started = await req("POST", "/api/nutrition/menu", { week: NEXT, text: "Lunes: lentejas de casa, tortilla\nMartes: arroz con pollo", people: 3 });
    expect(started.status).toBe(202);
    const v = await menu();
    expect(v).toMatchObject({ status: "ready", people: 3, error: null, text: expect.stringContaining("arroz con pollo") });
    const mon = items(v.days[0]!);
    expect(mon).toHaveLength(3);
    expect(mon.find((i) => i.meal === "lunch")).toMatchObject({ estimated: false, recipeId: expect.any(String), name: "lentejas de casa" });
    expect(mon.find((i) => i.meal === "dinner")).toMatchObject({ estimated: true, per: { kcal: 598 }, amount: 2 });
    expect(mon.find((i) => i.meal === "breakfast")).toMatchObject({ home: false, unit: "g", foodId: ciqualId(9311) });
    expect(items(v.days[2]!)).toHaveLength(0);
    const sent = JSON.stringify(calls.at(-1));
    expect(sent).toContain("R1|Lentejas de casa");
    expect(sent).toContain('\\"people\\":3');
  });

  it("se apunta con un toque, una sola vez, y al borrarlo vuelve", async () => {
    const day = (await req("GET", `/api/nutrition/day?date=${NEXT}`)).body;
    const lunch = day.meals.find((m: any) => m.meal === "lunch");
    expect(lunch.planned).toHaveLength(1);
    const [a, b] = await Promise.all([1, 2].map(() => req("POST", "/api/nutrition/menu/log", { date: NEXT, meal: "lunch" })));
    expect([a!.status, b!.status].sort()).toContain(201);
    const after = (await req("GET", `/api/nutrition/day?date=${NEXT}`)).body.meals.find((m: any) => m.meal === "lunch");
    expect(after.entries).toHaveLength(1);
    expect(after.entries[0]).toMatchObject({ name: "lentejas de casa", amount: lunch.planned[0].amount });
    expect(after.planned).toHaveLength(0);
    expect(items((await menu()).days[0]!).find((i) => i.meal === "lunch")).toMatchObject({ logged: true });
    await req("DELETE", `/api/nutrition/entries/${after.entries[0].id}`);
    expect((await req("GET", `/api/nutrition/day?date=${NEXT}`)).body.meals.find((m: any) => m.meal === "lunch").planned).toHaveLength(1);
  });

  it("corregir un plato vale para la próxima vez", async () => {
    const rice = items((await menu()).days[1]!)[0]!;
    expect((await req("PATCH", `/api/nutrition/menu/${rice.id}`, { per: { kcal: 800, protein: 45, carbs: 95, fat: 24 }, amount: 1.2 })).status).toBe(204);
    expect(items((await menu()).days[1]!)[0]).toMatchObject({ estimated: false, corrected: true, fixed: true, amount: 1.2, per: { kcal: 800 } });
    reply = () => ({ readable: true, text: "", items: [dish(TUE, "dinner", "Arroz con pollo", { kcal: 500 })] });
    await req("POST", "/api/nutrition/menu", { week: NEXT, text: "Martes cena: arroz con pollo" });
    expect(items((await menu()).days[1]!)[0]).toMatchObject({ meal: "dinner", corrected: true, per: { kcal: 800 } });
  });

  it("ajusta el resto del día con lo que cuenta", async () => {
    const [cur] = items((await menu()).days[1]!);
    await req("POST", "/api/nutrition/entries", { date: TUE, meal: "breakfast", items: [{ name: "Café con leche", kcal: 120 }] });
    reply = () => ({ reply: "Dejo la pizza para cenar y paso el arroz a la comida.", items: [dish(TUE, "lunch", "Arroz con pollo", { ref: "P1" }), dish(TUE, "dinner", "Pizza", { home: false, fixed: true, kcal: 1000, protein: 40, carbs: 110, fat: 44 })] });
    const r = await req("POST", "/api/nutrition/menu/adjust", { date: TUE, message: "Hoy ceno pizza fuera" });
    expect(r.body.reply).toMatch(/pizza/);
    const planned = r.body.day.meals.flatMap((m: any) => m.planned);
    expect(planned.map((p: any) => [p.meal, p.name, p.fixed])).toEqual([["lunch", "Arroz con pollo", false], ["dinner", "Pizza", true]]);
    expect(planned[0].id).toBe(cur!.id);
    expect(r.body.day.plannedKcal).toBeGreaterThan(1300);
    expect(JSON.stringify(calls.at(-1))).toContain("Café con leche");
    expect((await req("POST", "/api/nutrition/menu/adjust", { date: addDays(TODAY, -1), message: "x" })).status).toBe(400);
  });

  it("si no hay menú que leer lo dice y conserva lo que había", async () => {
    reply = () => ({ readable: false, text: "", items: [] });
    await req("POST", "/api/nutrition/menu", { week: NEXT, image: "data:image/jpeg;base64,AAAA" });
    const v = await menu();
    expect(v.error).toMatch(/otra foto/);
    expect(v.status).toBe("ready");
  });

  it("Claude escribe y apunta el menú con el conector", async () => {
    const day = addDays(NEXT, 3);
    const v = await mcp("set_home_menu", { items: [{ date: day, meal: "lunch", name: "Merluza al horno", per: { kcal: 420, protein: 45, carbs: 20, fat: 16 } }, { date: day, meal: "dinner", home: false, foodId: ciqualId(9311), amount: 50 }] });
    expect(v.days[3].meals).toHaveLength(2);
    expect(v.days[1].meals.length).toBeGreaterThan(0);
    expect((await mcp("set_home_menu", { items: [{ date: day, meal: "lunch", name: "Sin valores" }] })).error).toMatch(/valores/);
    const d = await mcp("log_planned_meal", { date: day, meal: "lunch" });
    expect(d.meals.find((m: any) => m.meal === "lunch").entries).toHaveLength(1);
    expect((await mcp("get_home_menu", { week: NEXT })).weekStart).toBe(NEXT);
  });

  it("con el conector se hace todo lo de Nutrición", async () => {
    const day = addDays(NEXT, 4);
    const v = await mcp("set_home_menu", { items: [{ date: day, meal: "lunch", name: "Paella", per: { kcal: 650, protein: 30, carbs: 85, fat: 20 } }] });
    const id = v.days[4].meals[0].items[0].id;
    await mcp("update_menu_item", { id, per: { kcal: 700, protein: 32, carbs: 90, fat: 23 }, amount: 1.5 });
    expect((await mcp("get_home_menu", { week: NEXT })).days[4].meals[0].items[0]).toMatchObject({ amount: 1.5, per: { kcal: 700 }, corrected: true });
    expect((await mcp("update_menu_item", { id })).error).toMatch(/Nada/);
    expect(await mcp("delete_menu_item", { id })).toEqual({ deleted: id });

    const food = await mcp("create_food", { name: "Pan de casa", per100: { kcal: 250, protein: 8, carbs: 50, fat: 2 } });
    expect(await mcp("update_food", { id: food.id, name: "Pan de masa madre" })).toMatchObject({ name: "Pan de masa madre", per100: { kcal: 250 } });
    expect((await mcp("search_food", { mine: true })).map((f: any) => f.id)).toEqual([food.id]);
    expect((await mcp("update_food", { id: ciqualId(9311), name: "x" })).error).toMatch(/Alimento/);

    await mcp("log_food", { date: TODAY, meal: "snack", items: [{ foodId: food.id, amount: 60 }] });
    const copied = await mcp("copy_meals", { from: TODAY, to: day, meal: "snack" });
    expect(copied.meals.find((m: any) => m.meal === "snack").entries).toMatchObject([{ name: "Pan de masa madre", amount: 60 }]);
    expect((await mcp("get_usual_foods", { meal: "snack", date: day })).usual[0]).toMatchObject({ foodId: food.id });
    expect(await mcp("delete_food", { id: food.id })).toEqual({ deleted: food.id });

    await req("POST", "/api/weight", { weightKg: 80 });
    await mcp("set_nutrition_goal", { direction: "maintain" });
    expect((await mcp("propose_nutrition_plan", { week: NEXT, days: [{ date: NEXT, adjustKcal: 0, proteinPerKg: 1.8, fatPerKg: 1, note: "" }], summary: "Mantener." })).status).toBe("proposed");
    expect((await mcp("discard_nutrition_plan", { week: NEXT })).status).toBe("none");
  });

  it("no se toca lo de otro atleta", async () => {
    const other = (await req("POST", "/api/auth/register", { email: "b@example.com", password: "supersecreta", name: "B" })).body.token;
    const id = items((await menu()).days[1]!)[0]!.id;
    expect((await req("DELETE", `/api/nutrition/menu/${id}`, undefined, other)).status).toBe(404);
    expect((await req("DELETE", `/api/nutrition/menu/${id}`)).status).toBe(204);
  });
});
