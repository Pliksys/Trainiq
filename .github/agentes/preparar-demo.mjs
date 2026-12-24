// Deja en el día de hoy el entreno de fuerza de la demo (la semilla lo pone los viernes), para
// que los agentes siempre tengan un modo entreno que probar. Uso: node preparar-demo.mjs <url>
const url = process.argv[2] ?? "http://localhost:8080";

async function call(method, path, body, token) {
  const r = await fetch(url + path, {
    method,
    headers: { ...(body && { "content-type": "application/json" }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const day = (offset) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(Date.now() + offset * 86_400_000);
const { token } = await call("POST", "/api/auth/login", { email: "demo@trainiq.local", password: "demodemo" });
const { days } = await call("GET", `/api/calendar?from=${day(0)}&to=${day(13)}`, undefined, token);
const strength = days.flatMap((d) => d.workouts).filter((w) => w.sport === "strength");
if (!strength.length) throw new Error("La demo no tiene ningún entreno de fuerza");
if (!strength.some((w) => w.date === day(0))) await call("POST", `/api/workouts/${strength[0].id}/copy`, { date: day(0) }, token);
console.log(`Entreno de fuerza de hoy (${day(0)}): ${strength[0].title}`);
