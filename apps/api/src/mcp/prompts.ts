import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { COACH_TASKS, coachPrompt } from "@trainiq/core";
import { z } from "zod";

/**
 * Prompts del MCP: las tareas del «coach» (textos y reglas en @trainiq/core, compartidos con
 * la web y la app, que los copian para pegarlos en Claude Code o en el chat).
 */
const week = z.string().regex(/^\d{4}-S\d{2}$/).optional().describe("Semana ISO YYYY-Sww (por defecto, la última terminada o la siguiente)");

export function registerPrompts(server: McpServer) {
  const message = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });
  for (const task of COACH_TASKS) {
    if (task.takesWeek) {
      server.registerPrompt(task.name, { title: task.title, description: task.description, argsSchema: { semana: week } }, ({ semana }) =>
        message(coachPrompt(task, semana)),
      );
    } else {
      server.registerPrompt(task.name, { title: task.title, description: task.description }, () => message(coachPrompt(task)));
    }
  }
}
