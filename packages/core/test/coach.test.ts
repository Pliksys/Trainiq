import { describe, expect, it } from "vitest";
import { COACH_TASKS, coachInstruction, coachPrompt } from "../src/coach.js";

describe("Tareas del coach", () => {
  it("la instrucción para pegar lleva el conector, la tarea y las reglas", () => {
    const t = COACH_TASKS.find((x) => x.name === "proponer_semana")!;
    const text = coachInstruction(t, "2026-S51");
    expect(text.startsWith("Usa el conector de Trainiq")).toBe(true);
    expect(text).toContain("la semana 2026-S51");
    expect(text).toContain("Trainiq es el calendario maestro");
    expect(text).toContain("No inventes datos");
    expect(coachPrompt(t)).toContain("la semana que viene");
  });

  it("seis tareas con nombre único (también crear el cerebro en GitHub)", () => {
    expect(new Set(COACH_TASKS.map((t) => t.name)).size).toBe(6);
    expect(COACH_TASKS.map((t) => t.name)).toContain("crear_cerebro_github");
  });
});
