import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { EventInput, EventPatch } from "@trainiq/core";
import { events } from "../db/schema.js";
import { notFound } from "../errors.js";
import type { Ctx } from "./context.js";

export type TrainingEvent = typeof events.$inferSelect;

export async function listEvents(ctx: Ctx, from: string, to: string): Promise<TrainingEvent[]> {
  return ctx.db
    .select()
    .from(events)
    .where(and(eq(events.userId, ctx.userId), gte(events.date, from), lte(events.date, to)))
    .orderBy(asc(events.date));
}

export async function getEvent(ctx: Ctx, id: string): Promise<TrainingEvent> {
  const [e] = await ctx.db.select().from(events).where(and(eq(events.id, id), eq(events.userId, ctx.userId)));
  if (!e) throw notFound("Evento");
  return e;
}

export async function createEvent(ctx: Ctx, input: EventInput): Promise<TrainingEvent> {
  const [e] = await ctx.db
    .insert(events)
    .values({ ...input, userId: ctx.userId })
    .returning();
  return e!;
}

export async function updateEvent(ctx: Ctx, id: string, patch: EventPatch): Promise<TrainingEvent> {
  const [e] = await ctx.db
    .update(events)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(events.id, id), eq(events.userId, ctx.userId)))
    .returning();
  if (!e) throw notFound("Evento");
  return e;
}

export async function deleteEvent(ctx: Ctx, id: string): Promise<void> {
  const r = await ctx.db
    .delete(events)
    .where(and(eq(events.id, id), eq(events.userId, ctx.userId)))
    .returning({ id: events.id });
  if (r.length === 0) throw notFound("Evento");
}
