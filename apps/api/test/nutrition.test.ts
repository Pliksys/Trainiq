import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, today } from "@trainiq/core";
import { buildApp } from "../src/app.js";
import { openDb, type DbHandle } from "../src/db/client.js";
import { AiService } from "../src/services/ai.js";
import { ciqualId, FoodLookup, parseOffProduct, seedFoods } from "../src/services/foods.js";

let handle: DbHandle;
let app: Awaited<ReturnType<typeof buildApp>>;
let token = "";
let other = "";
const TODAY = today("Europe/Madrid");
const YESTERDAY = addDays(TODAY, -1);
const COLA = "5449000000996";
const EMPTY = "8480000140005";
const UNKNOWN = "8410076472885";
const PLATANO = ciqualId(13005);
const ARROZ = ciqualId(9100);

let offCalls: string[] = [];
let offDown = false;
const offFetch = (async (url: string | URL | Request) => {
  offCalls.push(String(url));
  if (offDown) throw new Error("sin red");
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  if (String(url).includes(COLA))
    return reply({
      status: 1,
      product: { product_name: "Cola", brands: "Marca, Otra", quantity: "330 ml", product_quantity: "330", serving_quantity: "250", nutriments: { "energy-kcal_100g": 42, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0, sugars_100g: 10.6, salt_100g: 0 } },
    });
  if (String(url).includes(EMPTY)) return reply({ status: 1, product: { product_name: "Galletas", brands: "", nutriments: {} } });
  return reply({ status: 0, status_verbose: "product not found" });
}) as typeof fetch;

let aiReply: Record<string, unknown> = {};
let aiParams: any;

const req = async (method: string, url: string, body?: unknown, auth = token) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    headers: { authorization: `Bearer ${auth}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const mcp = async (name: string, args: unknown) => {
  const res = await app.inject({
    method: "POST",
    url: "/mcp",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const raw = res.body.startsWith("{") ? res.body : res.body.split("\n").find((l) => l.startsWith("data:"))!.slice(5);
  const r = JSON.parse(raw).result;
  return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
};

beforeAll(async () => {
  handle = await openDb("pglite:memory");
  await seedFoods(handle.db);
  // Volver a sembrar (cada arranque) no duplica ni falla.
  await seedFoods(handle.db);
  const ai = new AiService({
    create: async (p) => {
      aiParams = p;
      return { model: "claude-opus-5-6", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(aiReply) }], usage: { input_tokens: 1, output_tokens: 1 } } as never;
    },
  });
  app = await buildApp({ db: handle.db, jwtSecret: "x".repeat(40), allowSignup: true, foods: new FoodLookup({ fetch: offFetch }), ai });
  const signup = async (email: string) => (await req("POST", "/api/auth/register", { email, password: "supersecreta", name: "A" }, "")).body.token;
  token = await signup("a@example.com");
  other = await signup("b@example.com");
}, 60_000);
afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("alimentos", () => {
  it("busca sin tildes ni plurales y pone antes lo que empieza así", async () => {
    const r = (await req("GET", "/api/foods?q=platanos")).body;
    expect(r[0]).toMatchObject({ id: PLATANO, name: "Plátano", source: "ciqual", own: false, lastAmount: null });
    expect((await req("GET", "/api/foods?q=huevos")).body[0].name).toBe("Huevo");
    expect((await req("GET", "/api/foods?q=arroz%20integral")).body.map((f: any) => f.name)).toEqual(expect.arrayContaining(["Arroz integral cocido", "Arroz integral crudo"]));
    expect((await req("GET", "/api/foods?q=100%25")).body).toEqual([]);
  });

  it("un código de barras se pide una vez a Open Food Facts y sirve para todos", async () => {
    const r = await req("GET", `/api/foods/barcode/${COLA}`);
    expect(r.body).toMatchObject({ barcode: COLA, food: { name: "Cola", brand: "Marca", source: "off", unit: "ml", per100: { kcal: 42, carbs: 10.6 }, portions: [{ label: "1 ración", amount: 250 }, { label: "1 envase", amount: 330 }] } });
    const calls = offCalls.length;
    expect((await req("GET", `/api/foods/barcode/${COLA}`, undefined, other)).body.food.id).toBe(r.body.food.id);
    expect(offCalls.length).toBe(calls);
    // Ya guardado, también sale por nombre.
    expect((await req("GET", "/api/foods?q=cola")).body.map((f: any) => f.barcode)).toContain(COLA);
  });

  it("sin datos, sin producto o sin red: se crea a mano", async () => {
    expect((await req("GET", `/api/foods/barcode/${EMPTY}`)).body).toEqual({ food: null, draft: { name: "Galletas", brand: null }, barcode: EMPTY });
    expect((await req("GET", `/api/foods/barcode/${UNKNOWN}`)).body).toEqual({ food: null, draft: { name: null, brand: null }, barcode: UNKNOWN });
    expect((await req("GET", "/api/foods/barcode/1234567890123")).status).toBe(400);
    offDown = true;
    expect((await req("GET", `/api/foods/barcode/${UNKNOWN}`)).status).toBe(503);
    expect((await req("GET", `/api/foods/barcode/${COLA}`)).status).toBe(200);
    offDown = false;
  });

  it("el propio manda sobre el compartido, y nadie más lo ve", async () => {
    const f = { name: "Cola corregida", brand: "", barcode: COLA, unit: "ml", per100: { kcal: 40, protein: 0, carbs: 10, fat: 0 }, portions: [] };
    const r = await req("POST", "/api/foods", f);
    expect(r).toMatchObject({ status: 201, body: { own: true, source: "own", brand: null } });
    expect((await req("POST", "/api/foods", f)).status).toBe(409);
    expect((await req("GET", `/api/foods/barcode/${COLA}`)).body.food.name).toBe("Cola corregida");
    expect((await req("GET", "/api/foods?q=cola")).body.filter((x: any) => x.barcode === COLA)).toHaveLength(1);
    expect((await req("GET", `/api/foods/barcode/${COLA}`, undefined, other)).body.food.name).toBe("Cola");
    expect((await req("GET", `/api/foods/${r.body.id}`, undefined, other)).status).toBe(404);
    expect((await req("PATCH", `/api/foods/${r.body.id}`, { name: "x" }, other)).status).toBe(404);
    expect((await req("PATCH", `/api/foods/${PLATANO}`, { name: "x" })).status).toBe(404);
    expect((await req("DELETE", `/api/foods/${PLATANO}`)).status).toBe(404);
    expect((await req("PATCH", `/api/foods/${r.body.id}`, { portions: [{ label: "1 vaso", amount: 200 }] })).body).toMatchObject({ name: "Cola corregida", portions: [{ amount: 200 }] });
    expect((await req("GET", "/api/foods")).body).toHaveLength(1);
  });

  it("rechaza valores imposibles", async () => {
    expect((await req("POST", "/api/foods", { name: "X", per100: { kcal: 100, protein: 80, carbs: 80, fat: 0 } })).status).toBe(400);
    expect((await req("POST", "/api/foods", { name: "X", barcode: "123", per100: { kcal: 100, protein: 8, carbs: 8, fat: 0 } })).status).toBe(400);
  });

  it("lee la ficha de Open Food Facts con kJ y sin nombre en español", () => {
    const p = parseOffProduct({ product: { product_name: "Biscuits", quantity: "200 g", nutriments: { energy_100g: 2000, proteins_100g: "7", carbohydrates_100g: 60, fat_100g: 20 } } });
    expect(p).toMatchObject({ name: "Biscuits", unit: "g", per100: { kcal: 478, protein: 7, salt: null } });
    expect(parseOffProduct({ product: { product_name: "Raro", nutriments: { "energy-kcal_100g": 100, proteins_100g: 90, carbohydrates_100g: 90, fat_100g: 1 } } })!.per100).toBeNull();
  });
});

describe("foto de la etiqueta", () => {
  const image = `data:image/jpeg;base64,${Buffer.from("foto").toString("base64")}`;
  it("devuelve un borrador y no guarda nada", async () => {
    aiReply = { readable: true, name: "Yogur", brand: null, unit: "g", kcal: 60, protein: 4, carbs: 5, fat: 2.5, fiber: null, sugars: 5, satFat: 1.6, salt: 0.1, servingAmount: 125, packAmount: 500 };
    const r = await req("POST", "/api/foods/label", { image });
    expect(r.body).toMatchObject({ name: "Yogur", per100: { kcal: 60, fiber: null }, portions: [{ label: "1 ración", amount: 125 }, { label: "1 envase", amount: 500 }] });
    expect(aiParams.messages[0].content[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg" } });
    expect((await req("GET", "/api/foods?q=yogur%20propio")).body).toEqual([]);
  });
  it("si no se lee, lo dice", async () => {
    aiReply = { readable: false };
    expect((await req("POST", "/api/foods/label", { image })).status).toBe(422);
    expect((await req("POST", "/api/foods/label", { image: "data:text/html;base64,AAAA" })).status).toBe(400);
  });
});

describe("diario", () => {
  it("propone objetivos con el peso, y se guardan los suyos", async () => {
    await req("PATCH", "/api/me", { weightKg: 70 });
    expect((await req("GET", "/api/nutrition/day")).body.targets).toMatchObject({ suggested: true, protein: 125 });
    const t = { protein: 150, carbs: 250, fat: 70, addTraining: true, trainingMacro: "carbs" };
    expect((await req("PUT", "/api/nutrition/targets", t)).body).toEqual({ ...t, suggested: false });
    expect((await req("PUT", "/api/nutrition/targets", { ...t, carbs: -1 })).status).toBe(400);
    expect((await req("GET", "/api/nutrition/day")).body).toMatchObject({ date: TODAY, goal: { kcal: 2230 }, eaten: { kcal: 0 }, burned: null });
  });

  it("apunta, descuenta, cambia y borra", async () => {
    const r = await req("POST", "/api/nutrition/entries", { date: TODAY, meal: "snack", items: [{ foodId: PLATANO, amount: 120 }, { name: "Café con pastas", kcal: 200, carbs: 30 }] });
    expect(r.status).toBe(201);
    const day = (await req("GET", "/api/nutrition/day")).body;
    const snack = day.meals.find((m: any) => m.meal === "snack");
    expect(day.meals.map((m: any) => m.meal)).toEqual(["breakfast", "midmorning", "lunch", "snack", "dinner"]);
    expect(snack.entries.map((e: any) => [e.name, e.nutrients.kcal])).toEqual([["Plátano", 108], ["Café con pastas", 200]]);
    expect(day.eaten.kcal).toBe(308);
    expect(day.left).toMatchObject({ kcal: 2230 - 308 });
    expect((await req("PATCH", `/api/nutrition/entries/${snack.entries[0].id}`, { amount: 240, meal: "dinner" })).body).toMatchObject({ meal: "dinner", nutrients: { kcal: 216 } });
    expect((await req("PATCH", `/api/nutrition/entries/${snack.entries[0].id}`, { amount: 1 }, other)).status).toBe(404);
    expect((await req("DELETE", `/api/nutrition/entries/${snack.entries[0].id}`, undefined, other)).status).toBe(404);
    expect((await req("DELETE", `/api/nutrition/entries/${snack.entries[1].id}`)).status).toBe(204);
    expect((await req("GET", "/api/nutrition/day")).body.eaten.kcal).toBe(216);
    expect((await req("GET", "/api/nutrition/day", undefined, other)).body.eaten.kcal).toBe(0);
    expect((await req("GET", "/api/foods?q=platano")).body[0].lastAmount).toBe(240);
    expect((await req("GET", "/api/dashboard")).body.nutrition).toMatchObject({ eaten: { kcal: 216 }, left: { kcal: 2014 }, suggested: false });
  });

  it("suma el entreno previsto de hoy en hidratos; mañana también, y uno pasado sin hacer, no", async () => {
    for (const date of [TODAY, addDays(TODAY, 1), addDays(TODAY, -2)]) await req("POST", "/api/workouts", { date, sport: "run", title: "Rodaje", plannedDurationS: 3600 });
    const day = (await req("GET", "/api/nutrition/day")).body;
    // Sin historial: 9 kcal por kg y hora por encima del reposo.
    expect(day.training).toEqual({ kcal: 630, items: [{ title: "Rodaje", sport: "run", kcal: 630, done: false }] });
    expect(day.goal).toEqual({ kcal: 2860, protein: 150, carbs: 408, fat: 70 });
    const range = (await req("GET", `/api/nutrition/range?from=${addDays(TODAY, -2)}&to=${addDays(TODAY, 1)}`)).body;
    expect(range.map((d: any) => d.goal.kcal)).toEqual([2230, 2230, 2860, 2860]);
    expect(range.map((d: any) => d.logged)).toEqual([false, false, true, false]);
  });

  it("una actividad sin kcal del reloj cuenta lo que se suele gastar", async () => {
    const date = addDays(TODAY, -5);
    expect((await req("POST", "/api/activities", { sport: "run", startTime: `${date}T10:00:00Z`, title: "A mano", durationS: 1800 })).status).toBe(201);
    expect((await req("GET", `/api/nutrition/day?date=${date}`)).body.training).toEqual({ kcal: 315, items: [{ title: "A mano", sport: "run", kcal: 315, done: true }] });
  });

  it("copia de otro día y sugiere lo habitual", async () => {
    for (const d of [3, 2, 1]) await req("POST", "/api/nutrition/entries", { date: addDays(TODAY, -d), meal: "breakfast", items: [{ foodId: ARROZ, amount: 50 + d }] });
    await req("POST", "/api/nutrition/entries", { date: YESTERDAY, meal: "breakfast", items: [{ foodId: PLATANO, amount: 100 }] });
    const s = (await req("GET", `/api/nutrition/suggestions?meal=breakfast&date=${TODAY}`)).body;
    expect(s.usual).toMatchObject([{ foodId: ARROZ, amount: 51, unit: "g" }]);
    expect(s.repeat).toMatchObject({ date: YESTERDAY, items: [{ foodId: ARROZ }, { foodId: PLATANO }] });
    expect(s.recent.map((r: any) => r.foodId)).toEqual([PLATANO]);
    expect((await req("POST", "/api/nutrition/copy", { from: YESTERDAY, to: TODAY, meal: "breakfast" })).body).toHaveLength(2);
    expect((await req("POST", "/api/nutrition/copy", { from: YESTERDAY, to: TODAY, meal: "dinner" })).status).toBe(404);
    expect((await req("GET", "/api/nutrition/day")).body.meals[0].entries).toHaveLength(2);
  });
});

describe("recetas", () => {
  it("calcula por ración, se apunta y conserva lo apuntado al borrarla", async () => {
    const own = (await req("POST", "/api/foods", { name: "Salsa mía", per100: { kcal: 100, protein: 0, carbs: 10, fat: 6.7 } })).body;
    const r = await req("POST", "/api/recipes", { name: "Arroz con plátano", servings: 2, items: [{ foodId: ARROZ, amount: 200 }, { foodId: own.id, amount: 100 }] });
    expect(r).toMatchObject({ status: 201, body: { total: { kcal: 804 }, perServing: { kcal: 402 } } });
    const id = r.body.id;
    // Borrar un ingrediente no rompe la receta, ni volver a guardarla con él.
    await req("DELETE", `/api/foods/${own.id}`);
    const p = await req("PATCH", `/api/recipes/${id}`, { items: [{ foodId: ARROZ, amount: 200 }, { foodId: own.id, amount: 200 }], notes: "Cocer 18 min" });
    expect(p.body).toMatchObject({ total: { kcal: 904 }, notes: "Cocer 18 min", servings: 2 });
    const e = await req("POST", "/api/nutrition/entries", { date: YESTERDAY, meal: "dinner", items: [{ recipeId: id, servings: 1.5 }] });
    expect(e.body[0]).toMatchObject({ unit: "serving", amount: 1.5, nutrients: { kcal: 678 } });
    expect((await req("POST", "/api/nutrition/entries", { date: YESTERDAY, meal: "dinner", items: [{ recipeId: id, servings: 1 }] }, other)).status).toBe(404);
    expect((await req("GET", `/api/recipes/${id}`, undefined, other)).status).toBe(404);
    expect((await req("DELETE", `/api/recipes/${id}`)).status).toBe(204);
    expect((await req("GET", `/api/nutrition/day?date=${YESTERDAY}`)).body.meals[4].entries[0]).toMatchObject({ recipeId: null, name: "Arroz con plátano", nutrients: { kcal: 678 } });
  });
});

describe("MCP", () => {
  it("busca y apunta desde Claude", async () => {
    const [egg] = await mcp("search_food", { q: "huevo" });
    const day = await mcp("log_food", { meal: "dinner", items: [{ foodId: egg.id, amount: 110 }, { name: "Postre fuera", kcal: 300 }] });
    const dinner = day.meals.find((m: any) => m.meal === "dinner");
    expect(dinner.entries.map((e: any) => e.name)).toEqual(expect.arrayContaining(["Huevo", "Postre fuera"]));
    expect(await mcp("update_food_entry", { id: dinner.entries.at(-1).id, amount: 2 })).toMatchObject({ nutrients: { kcal: 600 } });
    expect(await mcp("set_nutrition_targets", { protein: 160 })).toMatchObject({ protein: 160, carbs: 250 });
    const recipe = await mcp("save_recipe", { name: "Tortilla", servings: 1, items: [{ foodId: egg.id, amount: 120 }] });
    expect(await mcp("save_recipe", { id: recipe.id, servings: 2 })).toMatchObject({ name: "Tortilla", perServing: { kcal: 84 } });
    expect(await mcp("get_nutrition", { from: YESTERDAY, to: TODAY })).toHaveLength(2);
    expect((await mcp("log_food", { meal: "dinner", items: [{ amount: 3 }] })).error).toContain("Error");
  });
});
