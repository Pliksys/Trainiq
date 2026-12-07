import { describe, expect, it } from "vitest";
import { eventCountdown } from "../src/events.js";
import { parseInline, parseMarkdown, resolveRepoLink } from "../src/markdown.js";

describe("Markdown", () => {
  it("separa bloques", () => {
    const md = [
      "# Bloque actual",
      "",
      "Estado: semana **2026-S49** ([informe](../ingestas/x.md)).",
      "Sigue.",
      "",
      "- **Nombre:** Tercera",
      "  - anidado",
      "",
      "1. uno",
      "2. dos",
      "",
      "| Día | Sesión |",
      "|---|---|",
      "| Lun | Movilidad \\| fuerza |",
      "",
      "> cita",
      "",
      "---",
      "```",
      "código",
      "```",
    ].join("\n");
    const b = parseMarkdown(md);
    expect(b.map((x) => x.type)).toEqual(["heading", "paragraph", "list", "list", "table", "quote", "hr", "code"]);
    expect(b[1]).toEqual({
      type: "paragraph",
      spans: [
        { text: "Estado: semana " },
        { text: "2026-S49", bold: true },
        { text: " (" },
        { text: "informe", href: "../ingestas/x.md" },
        { text: "). Sigue." },
      ],
    });
    expect(b[2]).toMatchObject({ ordered: false, items: [{ depth: 0 }, { depth: 1, spans: [{ text: "anidado" }] }] });
    expect(b[3]).toMatchObject({ ordered: true, items: [{ n: 1 }, { n: 2 }] });
    expect(b[4]).toMatchObject({ header: [[{ text: "Día" }], [{ text: "Sesión" }]], rows: [[[{ text: "Lun" }], [{ text: "Movilidad | fuerza" }]]] });
  });

  it("estilos en línea", () => {
    expect(parseInline("a *b* `c` _d_ snake_case 4 × 5'")).toEqual([
      { text: "a " },
      { text: "b", italic: true },
      { text: " " },
      { text: "c", code: true },
      { text: " " },
      { text: "d", italic: true },
      { text: " snake_case 4 × 5'" },
    ]);
  });

  it("resuelve enlaces relativos del repo", () => {
    expect(resolveRepoLink("operaciones/bloques/bloque_actual.md", "../../wiki/zonas_y_tests.md#x")).toBe("wiki/zonas_y_tests.md");
    expect(resolveRepoLink("index.md", "wiki/perfil_atleta.md")).toBe("wiki/perfil_atleta.md");
    expect(resolveRepoLink("index.md", "https://x.es")).toBeNull();
  });
});

describe("Cuenta atrás de eventos", () => {
  it("cuenta los días", () => {
    expect(eventCountdown("2026-12-20", "2026-12-07")).toBe("13 días hasta el evento");
    expect(eventCountdown("2026-12-08", "2026-12-07")).toBe("Mañana");
    expect(eventCountdown("2026-12-07", "2026-12-07")).toBe("Hoy");
    expect(eventCountdown("2026-12-04", "2026-12-07")).toBe("Hace 3 días");
  });
});
