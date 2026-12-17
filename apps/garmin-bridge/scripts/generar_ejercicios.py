"""Genera packages/core/src/garmin-exercises.ts con el catálogo de ejercicios de Garmin.

Sale de `garminconnect.exercises` (verificado contra Garmin Connect por la librería):
pares categoría / nombre que Garmin acepta en los pasos de un entreno de fuerza.
Volver a generarlo al subir `garminconnect`:

    cd apps/garmin-bridge && python scripts/generar_ejercicios.py
"""

from __future__ import annotations

import sys
from importlib.metadata import version
from pathlib import Path

from garminconnect import exercises

OUT = Path(__file__).resolve().parents[3] / "packages/core/src/garmin-exercises.ts"


def main() -> None:
    by_cat: dict[str, list[str]] = {}
    for _name, category, exercise, *_ in exercises._RAW:  # noqa: SLF001 (no hay API pública con todo)
        if category == "UNKNOWN":
            continue
        names = by_cat.setdefault(category, [])
        if exercise not in names:
            names.append(exercise)
    lines = [
        "// Generado por apps/garmin-bridge/scripts/generar_ejercicios.py: no editar a mano.",
        f"// Origen: garminconnect {version('garminconnect')} (catálogo verificado contra Garmin Connect).",
        "",
        "/**",
        " * Ejercicios que Garmin Connect acepta en un entreno de fuerza: por categoría, los nombres",
        ' * separados por espacios. Un nombre vacío ("" al principio) = la categoría sola vale.',
        " */",
        "export const GARMIN_EXERCISES: Readonly<Record<string, string>> = {",
    ]
    for cat in sorted(by_cat):
        names = by_cat[cat]
        generic = "" in names
        body = " ".join(sorted(n for n in names if n))
        lines.append(f'  {cat}: "{" " if generic else ""}{body}",')
    lines.append("};")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"{OUT}: {sum(len(v) for v in by_cat.values())} ejercicios en {len(by_cat)} categorías", file=sys.stderr)


if __name__ == "__main__":
    main()
