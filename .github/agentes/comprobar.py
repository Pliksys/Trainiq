"""Comprueba, sin IA, que la app del simulador habla con la API de demo: inicia sesión y espera
a ver en Inicio el entreno de fuerza. Deja la sesión iniciada para los agentes y, si algo falla,
el trabajo se para antes de gastar tokens. Se ejecuta en la carpeta de mobile-agent-testers,
con sus herramientas. Uso: python3 comprobar.py <carpeta de capturas>. Entorno: UDID, APP_ID."""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

OUT = sys.argv[1]
ELEMENT = re.compile(r'^- (\w+) "([^"]*)".*centre=\((\d+),(\d+)\)')
# Avisos de iOS que pueden taparlo todo, y con qué botón se cierran.
ALERTS = ("Ahora no", "Not Now", "Permitir pegar", "Allow Paste", "Abrir", "Open")
shots = 0


def tool(*command):
    done = subprocess.run(command, capture_output=True, text=True, check=False)
    if done.returncode:
        print(f"{' '.join(command[:3])}: {(done.stderr or done.stdout)[-300:]}")
    return done.stdout


def look():
    global shots
    shots += 1
    out = tool("python3", "scripts/ios/screen.py", OUT, f"{shots:02}")
    print(f"--- {shots:02}\n{out}", flush=True)
    return [(m[1], m[2], int(m[3]), int(m[4])) for m in map(ELEMENT.match, out.splitlines()) if m]


def tap(x, y):
    tool("bash", "scripts/ios/gesture.sh", "tap", str(x), str(y))


def wait(text, tries=12):
    """Espera a que un elemento contenga el texto; cierra por el camino los avisos de iOS."""
    for _ in range(tries):
        els = look()
        alert = next((e for e in els if e[1] in ALERTS), None)
        if alert:
            tap(*alert[2:])
            continue
        found = next((e for e in els if text.lower() in e[1].lower()), None)
        if found:
            return found
        time.sleep(3)
    sys.exit(f"::error::No aparece «{text}» en la app")


def fill(label, text, shown):
    """Escribe en un campo y comprueba que ha entrado entero (`shown`: lo que se debe ver). Con el
    simulador recién arrancado, el borrado previo de type.py puede llegar tarde y comerse el final."""
    x, y = wait(label)[2:]
    for _ in range(5):
        tap(x, y)
        tool("python3", "scripts/ios/type.py", text)
        time.sleep(3)
        if any(e[0] == "field" and e[1] == shown for e in look()):
            return
    sys.exit(f"::error::No se ha podido escribir en «{label}»")


tool("xcrun", "simctl", "launch", os.environ["UDID"], os.environ["APP_ID"])
time.sleep(8)
wait("localhost:8080")  # la app apunta a la API de demo, no a producción
fill("Correo", "demo@trainiq.local", "demo@trainiq.local")
fill("Contraseña", "demodemo", "•" * 8)
tap(*wait("Entrar")[2:])
wait("Fuerza para corredores")
print("Sesión iniciada e Inicio con el entreno de fuerza")


def until(act, shown, what):
    """Repite un toque hasta que se ve su efecto: recién arrancado, el simulador pierde alguno."""
    for _ in range(4):
        act()
        for _ in range(4):
            time.sleep(2)
            els = look()
            found = next((e for e in els if shown(e)), None)
            if found:
                return found
    sys.exit(f"::error::Sin efecto: {what}")


def press(label, text):
    """Toca `label` hasta que aparece `text`."""
    x, y = wait(label)[2:]
    return until(lambda: tap(x, y), lambda e: text.lower() in e[1].lower(), f"tocar «{label}»")


def tab(name):
    """Va a una pestaña y devuelve su altura. La barra está abajo: de los que se llaman así, el último."""
    x, y = max((e for e in look() if e[1] == name), key=lambda e: e[3])[2:]
    # Ya está cuando sale también como título, arriba.
    until(lambda: tap(x, y), lambda e: e[1] == name and e[3] < y / 2, f"ir a {name}")
    return y


def back():
    until(lambda: tool("bash", "scripts/ios/gesture.sh", "back"), lambda e: e[1] == "Perfil y configuración", "volver")


# Buscar un alimento en la hoja de apuntar no mueve el diario, que queda debajo.
bar = tab("Nutrición")
wait("Día siguiente")
for _ in range(4):
    before = next((e for e in look() if e[1] == "Añadir a desayuno"), None)
    if before and before[3] < bar * 0.8:
        break
    tool("bash", "scripts/ios/gesture.sh", "scroll", "down")
    time.sleep(2)
else:
    sys.exit("::error::No aparece «Desayuno» en el diario")
press("Añadir a desayuno", "Buscar alimento")
x, y = wait("Buscar alimento")[2:]


def search():
    tap(x, y)
    tool("python3", "scripts/ios/type.py", "manzana")  # borra antes lo que haya: el simulador pierde alguna tecla


until(search, lambda e: "manzana (con piel)" in e[1].lower(), "buscar «manzana»")
press("Listo", "Añadir a desayuno")
time.sleep(3)
after = wait("Añadir a desayuno")
print(f"Desayuno, antes y después de buscar: {before[3]} y {after[3]}")
if abs(after[3] - before[3]) > 2:
    sys.exit("::error::El diario se mueve al cerrar la búsqueda")

# El perfil se abre desde cada pestaña siempre a la misma altura, y al volver se sigue en ella.
heights = {}
for name in ("Nutrición", "Calendario", "Rendimiento", "Coach", "Inicio"):
    tab(name)
    press("Perfil y configuración", "Idioma")
    time.sleep(2)
    heights[name] = wait("Idioma")[3]
    back()
print("Altura del perfil desde cada pestaña:", heights)
if max(heights.values()) - min(heights.values()) > 2:
    sys.exit(f"::error::El perfil no sale siempre a la misma altura: {heights}")

# Inicio desplazado: la captura enseña si las cifras se leen detrás del título.
tool("bash", "scripts/ios/gesture.sh", "scroll", "down")
time.sleep(2)
look()
print("Inicio desplazado: captura", f"{shots:02}")
tool("bash", "scripts/ios/gesture.sh", "scroll", "up")



def painted(top, bottom):
    """Parte de la última captura, entre dos alturas, que no es del color del fondo."""
    bmp = os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "captura.bmp")
    tool("sips", "-s", "format", "bmp", os.path.join(OUT, f"{shots:02}.png"), "--out", bmp)
    with open(bmp, "rb") as f:
        raw = f.read()
    start, width, height = (int.from_bytes(raw[i : i + 4], "little", signed=True) for i in (10, 18, 22))
    size = int.from_bytes(raw[28:30], "little") // 8
    row = (width * size + 3) // 4 * 4
    colors = {}
    for y in range(top, bottom, 3):
        line = start + row * (height - 1 - y if height > 0 else y)
        for x in range(0, width, 3):
            c = raw[line + x * size : line + x * size + 3]
            colors[c] = colors.get(c, 0) + 1
    return 1 - max(colors.values()) / sum(colors.values())


def see_map(top, bottom, where):
    """Espera a que se vea el terreno: el simulador lo pinta por software y tarda."""
    for _ in range(8):
        time.sleep(3)
        look()
        part = painted(top, bottom)
        if part > 0.5:
            print(f"{where}: captura {shots:02}, pintado el {part:.0%}")
            return
    sys.exit(f"::error::{where}: el mapa no se ve (pintado el {part:.0%})")


def pick_run():
    """Elige en Inicio la sesión con ruta y devuelve la altura de la fila de sesiones. Los sábados los datos de
    demo llevan además un entreno por hacer, que sale primero y deja esta fuera de la pantalla."""
    row = None
    for _ in range(10):
        els = look()
        row = next((e[3] for e in els if e[0] == "button" and e[1].startswith("Fuerza para corredores")), row)
        if any(e[0] == "button" and e[1] == "Series junto al río, hecho" for e in els) and row:
            return row
        chip = next((e for e in els if e[0] == "button" and e[1].startswith("Series junto al río") and 0 < e[2] < 380), None)
        if chip:
            tap(*chip[2:])
        elif row and row > 150:
            tool("bash", "scripts/ios/gesture.sh", "swipe", "330", str(row), "60", str(row))
        else:
            tool("bash", "scripts/ios/gesture.sh", "scroll", "up")
        time.sleep(2)
    sys.exit("::error::No se puede elegir «Series junto al río» en Inicio")


# El mapa de la ruta: se pinta con un módulo nativo (expo-gl), así que solo aquí se ve si funciona en iOS.
# Inicio también lleva el mapa: se sube hasta que el título de la sesión no quede detrás de la cabecera y se
# espera a algo que solo sale en la ficha.
pick_run()
for _ in range(5):
    title = next((e for e in look() if e[0] == "button" and e[1] == "Series junto al río, hecho"), None)
    if title and title[3] > 150:
        break
    tool("bash", "scripts/ios/gesture.sh", "scroll", "up")
    time.sleep(2)
press("Series junto al río, hecho", "Opciones de la actividad")
x, y = wait("Ampliar el mapa")[2:]
see_map(y - 200, y - 40, "Mapa de la actividad")
tool("bash", "scripts/ios/gesture.sh", "swipe", "90", str(y - 90), "290", str(y - 90))
time.sleep(2)
if any(e[1] == "Perfil y configuración" for e in look()):
    sys.exit("::error::Al girar el mapa se cierra la actividad")  # el gesto de volver atrás de iOS 26
after = wait("Ampliar el mapa")
see_map(y - 200, y - 40, "Mapa girado con el dedo")
if abs(after[3] - y) > 2:
    sys.exit("::error::Al girar el mapa se desplaza la página")
press("Ampliar el mapa", "Cerrar el mapa")
see_map(90, 300, "Mapa ampliado")
tap(*wait("Seguir")[2:])
see_map(90, 300, "Mapa siguiendo al punto")
press("Cerrar el mapa", "Ampliar el mapa")


# Pantallas a las que no llega lo de arriba, por su enlace: arriba y desplazadas, para verlas en las capturas.
API = "http://localhost:8080/api"


def api(path, token=None, body=None):
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    data = json.dumps(body).encode() if body else None
    with urllib.request.urlopen(urllib.request.Request(API + path, data, headers), timeout=20) as r:
        return json.load(r)


token = api("/auth/login", body={"email": "demo@trainiq.local", "password": "demodemo"})["token"]
today = time.strftime("%Y-%m-%d")
run = next(a for a in api(f"/activities?from={today}&to={today}", token) if a["title"] == "Series junto al río")
for path, shown in (("forma", "Forma"), ("semana", "Esta semana"), (f"activity/{run['id']}", run["title"])):
    tool("xcrun", "simctl", "openurl", os.environ["UDID"], f"trainiq:///{path}")
    time.sleep(4)
    wait(shown)
    time.sleep(4)  # el relieve tarda un poco en salir
    look()
    print(f"{shown}: captura {shots:02} y siguiente")
    tool("bash", "scripts/ios/gesture.sh", "scroll", "down")
    time.sleep(2)
    look()

# El resto de pantallas, por su enlace. El cristal de Apple y la letra grande solo se ven aquí, no en el export web.
ahead = time.strftime("%Y-%m-%d", time.localtime(time.time() + 13 * 86400))
workouts = [w for d in api(f"/calendar?from={today}&to={ahead}", token)["days"] for w in d["workouts"]]
strength = next(w for w in workouts if w["sport"] == "strength")
long = next(w for w in workouts if w["title"] == "Salida larga")
exercise = api("/exercises", token)[0]["id"]
SCREENS = (
    "rendimiento", "actividades", "coach", "nutricion", "nutrition/recipes", "nutrition/menu-week", "peso", f"metrics/{today}",
    "library", f"exercise/{exercise}", f"fueling?workoutId={long['id']}", "dispositivos", "ajustes", "ajustes/configuracion",
    "ajustes/zonas", "ajustes/material", "ajustes/avisos", "ajustes/cuenta", "coach/crear", f"nutrition/add?date={today}&meal=lunch",
    f"event/edit?date={today}", f"workout/{strength['id']}", f"workout/train?id={strength['id']}",
)
for path in SCREENS:
    tool("xcrun", "simctl", "openurl", os.environ["UDID"], f"trainiq:///{path}")
    time.sleep(6)
    els = look()
    alert = next((e for e in els if e[1] in ALERTS), None)
    if alert:
        tap(*alert[2:])
        time.sleep(4)
        els = look()
    if any("Algo ha fallado" in e[1] for e in els):
        sys.exit(f"::error::{path}: la pantalla falla")
    print(f"{path}: captura {shots:02} y siguiente")
    tool("bash", "scripts/ios/gesture.sh", "scroll", "down")
    time.sleep(2)
    look()

# Calendario: una semana ya hecha y otra por hacer, que se dibujan distinto que la de hoy.
tool("bash", "scripts/ios/gesture.sh", "relaunch")
tab("Calendario")
for label, shown in (("Semana anterior", "la pasada"), ("Semana siguiente", "esta"), ("Semana siguiente", "la próxima")):
    tap(*wait(label)[2:])
    time.sleep(4)
    look()
    print(f"Calendario, {shown}: captura {shots:02}")
tool("bash", "scripts/ios/gesture.sh", "relaunch")  # los agentes empiezan en Inicio
# El mapa empieza debajo de las sesiones; en el iPhone pequeño, su botón queda detrás de la barra de pestañas.
wait("Fuerza para corredores")
y = pick_run()
see_map(y + 50, y + 200, "Mapa en Inicio")
