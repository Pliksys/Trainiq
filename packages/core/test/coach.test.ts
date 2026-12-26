import { describe, expect, it } from "vitest";
import { COACH_TASKS, coachInstruction, coachPrompt, discussAnalysisInstruction } from "../src/coach.js";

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
    expect(new Set(COACH_TASKS.map((t) => t.name)).size).toBe(8);
    expect(COACH_TASKS.map((t) => t.name)).toContain("crear_cerebro_github");
  });

  it("comentar un análisis: lleva su texto, sus datos y acaba donde escribe el atleta", () => {
    const week = discussAnalysisInstruction({ kind: "week", ref: "2026-12-21", body: "Buena semana.\n\n- Falta la natación", coachNote: "Va bien" });
    expect(week).toContain("mi semana 2026-S52");
    expect(week).toContain("week_start 2026-12-21");
    expect(week).toContain("> Buena semana.\n>\n> - Falta la natación\n>\n> Para la entrenadora: Va bien");
    expect(week).toContain("No inventes datos");
    expect(week.endsWith("Lo que quiero comentar: ")).toBe(true);
    const act = discussAnalysisInstruction({ kind: "activity", ref: "abc", body: "Rodaje suave", coachNote: "" });
    expect(act).toContain("id abc; sus datos, con get_activity");
    expect(act).not.toContain("Para la entrenadora");
    expect(discussAnalysisInstruction({ kind: "form", ref: "2026-12-26", body: "Fresco" })).toContain("get_form_report");
  });
});
