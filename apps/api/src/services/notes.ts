import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { NoteInput, NotePatch } from "@trainiq/core";
import { notes } from "../db/schema.js";
import { notFound } from "../errors.js";
import type { Ctx } from "./context.js";

export type Note = Omit<typeof notes.$inferSelect, "userId">;

const strip = ({ userId: _, ...n }: typeof notes.$inferSelect): Note => n;

export async function listNotes(ctx: Ctx, from: string, to: string): Promise<Note[]> {
  const rows = await ctx.db
    .select()
    .from(notes)
    .where(and(eq(notes.userId, ctx.userId), gte(notes.date, from), lte(notes.date, to)))
    .orderBy(asc(notes.date), asc(notes.createdAt));
  return rows.map(strip);
}

export async function getNote(ctx: Ctx, id: string): Promise<Note> {
  const [n] = await ctx.db.select().from(notes).where(and(eq(notes.id, id), eq(notes.userId, ctx.userId)));
  if (!n) throw notFound("Nota");
  return strip(n);
}

export async function createNote(ctx: Ctx, input: NoteInput): Promise<Note> {
  const [n] = await ctx.db.insert(notes).values({ ...input, userId: ctx.userId }).returning();
  return strip(n!);
}

export async function updateNote(ctx: Ctx, id: string, patch: NotePatch): Promise<Note> {
  const [n] = await ctx.db
    .update(notes)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(notes.id, id), eq(notes.userId, ctx.userId)))
    .returning();
  if (!n) throw notFound("Nota");
  return strip(n);
}

export async function deleteNote(ctx: Ctx, id: string): Promise<void> {
  const r = await ctx.db.delete(notes).where(and(eq(notes.id, id), eq(notes.userId, ctx.userId))).returning({ id: notes.id });
  if (!r.length) throw notFound("Nota");
}
