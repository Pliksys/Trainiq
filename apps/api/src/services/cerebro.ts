import { and, asc, desc, eq } from "drizzle-orm";
import type { Cipher } from "../crypto.js";
import { cerebroConnections, cerebroFiles, cerebroVersions } from "../db/schema.js";
import { HttpError, badRequest } from "../errors.js";
import type { Ctx } from "./context.js";

/**
 * «Cerebro»: el conocimiento de entrenamiento del atleta en Markdown (wiki, bloque actual,
 * decisiones, revisiones semanales), en uno de dos sitios:
 *
 * - **GitHub**: un repositorio suyo, con un token fine-grained guardado cifrado. Trainiq lo lee
 *   y solo escribe con un PR (Planificar), si el token lo permite.
 * - **Trainiq**: los mismos archivos guardados en la base de datos (`cerebro_files`), con
 *   historial de cambios (`cerebro_versions`). Sin GitHub ni conectores; el atleta, Atleta IA y
 *   Claude (MCP) escriben directamente.
 *
 * No se leen `raw/` (fuentes en bruto) ni archivos que no sean Markdown.
 */

export type CerebroKind = "github" | "trainiq";
const PATH_RE = /^[\w.\-/]+\.md$/;
const MAX_LOCAL_FILE = 200_000;
const MAX_LOCAL_FILES = 500;

/** Ruta válida de un archivo del cerebro (Markdown, sin salirse ni carpetas excluidas). */
export function cleanCerebroPath(path: string): string {
  const p = path.trim().replace(/^\.?\/+/, "");
  if (!PATH_RE.test(p) || p.includes("..") || p.includes("//") || EXCLUDED.test(p) || p.length > 200) throw badRequest("Ruta del cerebro no válida (archivo .md)");
  return p;
}

export interface CerebroStatus {
  kind: CerebroKind;
  repo: string;
  branch: string;
  connectedAt: string;
}

export interface CerebroFile {
  path: string;
  size: number;
}

export interface CerebroSection {
  key: string;
  title: string;
  path: string;
  content: string;
}

export interface CerebroOverview extends CerebroStatus {
  sections: CerebroSection[];
  files: CerebroFile[];
}

/** Archivos que se muestran en Seguimiento, en este orden, si existen. */
const SECTIONS: { key: string; title: string; find: (paths: string[]) => string | undefined }[] = [
  { key: "block", title: "Bloque actual", find: (p) => p.find((x) => x === "operaciones/bloques/bloque_actual.md") },
  { key: "week", title: "Última revisión semanal", find: (p) => p.filter((x) => /^operaciones\/semanas\/\d{4}-S\d{2}\.md$/.test(x)).sort().at(-1) },
  { key: "decisions", title: "Decisiones vigentes", find: (p) => p.find((x) => x === "wiki/decisiones_vigentes.md") },
  { key: "goals", title: "Objetivos y calendario", find: (p) => p.find((x) => x === "wiki/objetivos_y_calendario.md") },
  { key: "health", title: "Salud, molestias y alertas", find: (p) => p.find((x) => x === "wiki/salud_molestias_y_alertas.md") },
];

const EXCLUDED = /^(raw|\.github)\//;
const MAX_FILE = 300_000;
const TREE_TTL_MS = 2 * 60_000;
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

interface TreeEntry {
  path: string;
  sha: string;
  size: number;
}

export class CerebroService {
  private readonly api: string;
  private readonly fetch: typeof fetch;
  private readonly trees = new Map<string, { at: number; entries: TreeEntry[] }>();
  private readonly blobs = new Map<string, string>();

  constructor(private readonly opts: { cipher: Cipher; apiUrl?: string; fetch?: typeof fetch }) {
    this.api = (opts.apiUrl ?? "https://api.github.com").replace(/\/$/, "");
    this.fetch = opts.fetch ?? fetch;
  }

  async status(ctx: Ctx): Promise<CerebroStatus | null> {
    const [c] = await ctx.db.select().from(cerebroConnections).where(eq(cerebroConnections.userId, ctx.userId));
    if (c) return { kind: "github", repo: c.repo, branch: c.branch, connectedAt: c.connectedAt.toISOString() };
    const [first] = await ctx.db.select({ at: cerebroVersions.createdAt }).from(cerebroVersions).where(eq(cerebroVersions.userId, ctx.userId)).orderBy(asc(cerebroVersions.createdAt)).limit(1);
    const [any] = await ctx.db.select({ path: cerebroFiles.path }).from(cerebroFiles).where(eq(cerebroFiles.userId, ctx.userId)).limit(1);
    return any ? { kind: "trainiq", repo: "Trainiq", branch: "", connectedAt: (first?.at ?? new Date()).toISOString() } : null;
  }

  /** true si el cerebro del atleta está en Trainiq (y no en GitHub). */
  private async isLocal(ctx: Ctx): Promise<boolean> {
    return (await this.status(ctx))?.kind === "trainiq";
  }

  // --- Cerebro en Trainiq ---------------------------------------------------------

  /**
   * Crea el cerebro en Trainiq con sus archivos iniciales (asistente «Crear mi cerebro» o
   * plantilla). No se puede si ya tiene uno (en GitHub o en Trainiq).
   */
  async createLocal(ctx: Ctx, files: { path: string; content: string }[], author: string): Promise<CerebroStatus> {
    if (await this.status(ctx)) throw new HttpError(409, "Ya tienes un cerebro; para empezar de cero, bórralo antes");
    for (const f of files.slice(0, MAX_LOCAL_FILES)) await this.writeFile(ctx, f.path, f.content, { author, message: "Creación del cerebro" }, true);
    return (await this.status(ctx))!;
  }

  /** Escribe un archivo del cerebro de Trainiq y guarda la versión en el historial. */
  async writeFile(ctx: Ctx, path: string, content: string, meta: { author: string; message: string }, creating = false) {
    if (!creating && !(await this.isLocal(ctx))) throw new HttpError(409, "Tu cerebro está en GitHub: allí se cambia con PR");
    const p = cleanCerebroPath(path);
    if (content.length > MAX_LOCAL_FILE) throw badRequest("El archivo es demasiado grande");
    const [prev] = await ctx.db.select().from(cerebroFiles).where(and(eq(cerebroFiles.userId, ctx.userId), eq(cerebroFiles.path, p)));
    if (prev?.content === content) return { path: p, changed: false };
    await ctx.db
      .insert(cerebroFiles)
      .values({ userId: ctx.userId, path: p, content })
      .onConflictDoUpdate({ target: [cerebroFiles.userId, cerebroFiles.path], set: { content, updatedAt: new Date() } });
    await ctx.db.insert(cerebroVersions).values({ userId: ctx.userId, path: p, content, author: meta.author, message: meta.message.slice(0, 300) });
    return { path: p, changed: true };
  }

  async deleteFile(ctx: Ctx, path: string, meta: { author: string; message: string }) {
    if (!(await this.isLocal(ctx))) throw new HttpError(409, "Tu cerebro está en GitHub: allí se cambia con PR");
    const p = cleanCerebroPath(path);
    const gone = await ctx.db.delete(cerebroFiles).where(and(eq(cerebroFiles.userId, ctx.userId), eq(cerebroFiles.path, p))).returning();
    if (!gone.length) throw new HttpError(404, `No existe ${p} en el cerebro`);
    await ctx.db.insert(cerebroVersions).values({ userId: ctx.userId, path: p, content: null, author: meta.author, message: meta.message.slice(0, 300) });
  }

  /** Historial de cambios (de un archivo o de todo el cerebro), el más reciente primero. */
  async history(ctx: Ctx, path?: string, limit = 50) {
    const cond = path ? and(eq(cerebroVersions.userId, ctx.userId), eq(cerebroVersions.path, cleanCerebroPath(path))) : eq(cerebroVersions.userId, ctx.userId);
    const rows = await ctx.db.select().from(cerebroVersions).where(cond).orderBy(desc(cerebroVersions.createdAt)).limit(limit);
    return rows.map((r) => ({ id: r.id, path: r.path, author: r.author, message: r.message, createdAt: r.createdAt.toISOString(), deleted: r.content == null, size: r.content?.length ?? 0 }));
  }

  /** Contenido de una versión (para verla o restaurarla). */
  async version(ctx: Ctx, id: string) {
    const [v] = await ctx.db.select().from(cerebroVersions).where(and(eq(cerebroVersions.id, id), eq(cerebroVersions.userId, ctx.userId)));
    if (!v) throw new HttpError(404, "Versión no encontrada");
    return { id: v.id, path: v.path, content: v.content, author: v.author, message: v.message, createdAt: v.createdAt.toISOString() };
  }

  /** Vuelve un archivo a una versión anterior (queda como un cambio más en el historial). */
  async restore(ctx: Ctx, id: string) {
    const v = await this.version(ctx, id);
    if (v.content == null) {
      await this.deleteFile(ctx, v.path, { author: "atleta", message: `Restaurado a ${v.createdAt.slice(0, 16)} (borrado)` });
      return { path: v.path, deleted: true };
    }
    await this.writeFile(ctx, v.path, v.content, { author: "atleta", message: `Restaurado a la versión del ${v.createdAt.slice(0, 16).replace("T", " ")}` });
    return { path: v.path, deleted: false };
  }

  /** Borra el cerebro de Trainiq entero (archivos e historial). */
  async deleteLocal(ctx: Ctx) {
    await ctx.db.delete(cerebroFiles).where(eq(cerebroFiles.userId, ctx.userId));
    await ctx.db.delete(cerebroVersions).where(eq(cerebroVersions.userId, ctx.userId));
  }

  /** Todos los archivos con su contenido (Trainiq o GitHub): para descargar y buscar. */
  async allFiles(ctx: Ctx): Promise<{ path: string; content: string }[]> {
    if (await this.isLocal(ctx)) return (await this.localFiles(ctx)).map((f) => ({ path: f.path, content: f.content }));
    const t = await this.tree(ctx);
    const out: { path: string; content: string }[] = [];
    for (const e of t.entries) out.push({ path: e.path, content: await this.blob(t.conn, e) });
    return out;
  }

  /**
   * Pasa el cerebro de GitHub a Trainiq: copia todos sus `.md` (lo que se lee del repo) y quita
   * la conexión con GitHub. El repositorio queda intacto. Devuelve lo copiado y lo que no cabe.
   */
  async importFromGithub(ctx: Ctx) {
    const st = await this.status(ctx);
    if (st?.kind !== "github") throw new HttpError(409, "Para importar, conecta antes tu cerebro de GitHub");
    const t = await this.tree(ctx);
    const skipped: { path: string; reason: string }[] = [];
    const files: { path: string; content: string }[] = [];
    for (const e of t.entries) {
      if (files.length >= MAX_LOCAL_FILES) {
        skipped.push({ path: e.path, reason: "más de 500 archivos" });
        continue;
      }
      try {
        const path = cleanCerebroPath(e.path);
        const content = await this.blob(t.conn, e);
        if (content.length > MAX_LOCAL_FILE) skipped.push({ path, reason: "más de 200 KB" });
        else files.push({ path, content });
      } catch {
        skipped.push({ path: e.path, reason: "nombre no admitido" });
      }
    }
    // Lo que hubiera de antes en Trainiq (oculto mientras mandaba GitHub) se sustituye.
    await ctx.db.delete(cerebroFiles).where(eq(cerebroFiles.userId, ctx.userId));
    const message = `Importado de GitHub (${t.conn.repo}@${t.conn.branch})`;
    for (const f of files) await this.writeFile(ctx, f.path, f.content, { author: "atleta", message }, true);
    await this.disconnect(ctx);
    return { imported: files.length, skipped, repo: t.conn.repo, branch: t.conn.branch };
  }

  /** Busca un texto en todos los archivos (sin distinguir mayúsculas ni tildes). */
  async search(ctx: Ctx, query: string, limit = 40) {
    const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = norm(query.trim());
    if (q.length < 2) throw badRequest("Busca al menos dos letras");
    const matches: { path: string; line: number; text: string }[] = [];
    for (const f of await this.allFiles(ctx)) {
      const lines = f.content.split("\n");
      const inPath = norm(f.path).includes(q);
      if (inPath) matches.push({ path: f.path, line: 0, text: "(nombre del archivo)" });
      lines.forEach((l, i) => {
        if (matches.length < limit && norm(l).includes(q)) matches.push({ path: f.path, line: i + 1, text: l.trim().slice(0, 240) });
      });
      if (matches.length >= limit) break;
    }
    return { query, matches, truncated: matches.length >= limit };
  }

  /** Cambia un fragmento exacto de un archivo (debe aparecer una sola vez). */
  async editFile(ctx: Ctx, path: string, oldText: string, newText: string, meta: { author: string; message: string }) {
    const { content } = await this.read(ctx, path);
    const count = oldText ? content.split(oldText).length - 1 : 0;
    if (count === 0) throw badRequest("El texto a cambiar no está en el archivo (tiene que coincidir exactamente)");
    if (count > 1) throw badRequest(`El texto a cambiar aparece ${count} veces: añade más contexto para que sea único`);
    return this.writeFile(ctx, path, content.replace(oldText, () => newText), meta);
  }

  /** Mueve o renombra un archivo (queda en el historial como borrado y creado). */
  async moveFile(ctx: Ctx, from: string, to: string, meta: { author: string; message: string }) {
    const src = cleanCerebroPath(from);
    const dst = cleanCerebroPath(to);
    if (src === dst) throw badRequest("Es la misma ruta");
    const { content } = await this.read(ctx, src);
    const [exists] = await ctx.db.select({ p: cerebroFiles.path }).from(cerebroFiles).where(and(eq(cerebroFiles.userId, ctx.userId), eq(cerebroFiles.path, dst)));
    if (exists) throw new HttpError(409, `Ya existe ${dst}`);
    await this.writeFile(ctx, dst, content, meta);
    await this.deleteFile(ctx, src, meta);
    return { from: src, to: dst };
  }

  private async localFiles(ctx: Ctx) {
    return ctx.db.select().from(cerebroFiles).where(eq(cerebroFiles.userId, ctx.userId)).orderBy(asc(cerebroFiles.path));
  }

  /** Contenido de un archivo, o null si no existe (o no se puede leer). */
  async tryRead(ctx: Ctx, path: string): Promise<string | null> {
    try {
      return (await this.read(ctx, path)).content;
    } catch {
      return null;
    }
  }

  /**
   * Guarda varios archivos: en Trainiq, directamente (cada uno con su versión en el
   * historial); en GitHub, en un solo PR.
   */
  async saveFiles(
    ctx: Ctx,
    files: { path: string; content: string }[],
    meta: { author: string; title: string; body: string; branch: string },
  ): Promise<{ kind: CerebroKind; prUrl: string | null; written: string[] }> {
    if (!files.length) return { kind: (await this.isLocal(ctx)) ? "trainiq" : "github", prUrl: null, written: [] };
    if (await this.isLocal(ctx)) {
      const written: string[] = [];
      for (const f of files) {
        const r = await this.writeFile(ctx, f.path, f.content, { author: meta.author, message: meta.title });
        written.push(r.path);
      }
      return { kind: "trainiq", prUrl: null, written };
    }
    const prUrl = await this.proposeFiles(ctx, { files, title: meta.title, body: meta.body, branch: meta.branch });
    return { kind: "github", prUrl, written: files.map((f) => f.path) };
  }

  /**
   * Guarda el archivo de una semana (Planificar): en Trainiq se escribe directamente; en
   * GitHub, con un PR. Devuelve la URL del PR (GitHub) o null (Trainiq).
   */
  async saveWeekFile(ctx: Ctx, input: { path: string; content: string; title: string; body: string; branch: string }): Promise<{ kind: CerebroKind; prUrl: string | null }> {
    if (await this.isLocal(ctx)) {
      await this.writeFile(ctx, input.path, input.content, { author: "atleta-ia", message: input.title });
      return { kind: "trainiq", prUrl: null };
    }
    return { kind: "github", prUrl: await this.proposeFile(ctx, input) };
  }

  /** Comprueba el acceso al repo (y que la rama existe) y guarda la conexión. */
  async connect(ctx: Ctx, input: { repo: string; branch?: string | null; token: string }): Promise<CerebroStatus> {
    const repo = input.repo.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$|\/$/g, "");
    if (!REPO_RE.test(repo)) throw badRequest("El repositorio debe ser «propietario/nombre»");
    const token = input.token.trim();
    if (token.length < 20) throw badRequest("Token de GitHub no válido");
    const info = await this.gh<{ default_branch: string }>(token, `/repos/${repo}`);
    const branch = input.branch?.trim() || info.default_branch;
    await this.gh(token, `/repos/${repo}/branches/${encodeURIComponent(branch)}`);
    const row = { repo, branch, tokenEnc: this.opts.cipher.encrypt(token, `cerebro:${ctx.userId}`), connectedAt: new Date() };
    await ctx.db
      .insert(cerebroConnections)
      .values({ userId: ctx.userId, ...row })
      .onConflictDoUpdate({ target: cerebroConnections.userId, set: row });
    this.trees.delete(ctx.userId);
    return { kind: "github", repo, branch, connectedAt: row.connectedAt.toISOString() };
  }

  async disconnect(ctx: Ctx): Promise<void> {
    await ctx.db.delete(cerebroConnections).where(eq(cerebroConnections.userId, ctx.userId));
    this.trees.delete(ctx.userId);
  }

  /** Archivos Markdown legibles del repo. */
  async files(ctx: Ctx): Promise<CerebroFile[]> {
    if (await this.isLocal(ctx)) return (await this.localFiles(ctx)).map((f) => ({ path: f.path, size: f.content.length }));
    const { entries } = await this.tree(ctx);
    return entries.map((e) => ({ path: e.path, size: e.size }));
  }

  async read(ctx: Ctx, path: string): Promise<{ path: string; content: string }> {
    if (await this.isLocal(ctx)) {
      const p = path.trim().replace(/^\.?\//, "");
      const [f] = await ctx.db.select().from(cerebroFiles).where(and(eq(cerebroFiles.userId, ctx.userId), eq(cerebroFiles.path, p)));
      if (!f) throw new HttpError(404, `No existe ${p} en el cerebro`);
      return { path: f.path, content: f.content };
    }
    const t = await this.tree(ctx);
    const clean = path.replace(/^\.?\//, "");
    const entry = t.entries.find((e) => e.path === clean);
    if (!entry) throw new HttpError(404, `No existe ${clean} en el cerebro (o no se puede leer)`);
    return { path: entry.path, content: await this.blob(t.conn, entry) };
  }

  async overview(ctx: Ctx): Promise<CerebroOverview> {
    const st = await this.status(ctx);
    if (st?.kind === "trainiq") {
      const files = await this.localFiles(ctx);
      const paths = files.map((f) => f.path);
      const sections: CerebroSection[] = [];
      for (const s of SECTIONS) {
        const path = s.find(paths);
        const f = path && files.find((x) => x.path === path);
        if (f) sections.push({ key: s.key, title: s.title, path: f.path, content: f.content });
      }
      return { ...st, sections, files: files.map((f) => ({ path: f.path, size: f.content.length })) };
    }
    const t = await this.tree(ctx);
    const paths = t.entries.map((e) => e.path);
    const sections: CerebroSection[] = [];
    for (const s of SECTIONS) {
      const path = s.find(paths);
      const entry = path && t.entries.find((e) => e.path === path);
      if (entry) sections.push({ key: s.key, title: s.title, path: entry.path, content: await this.blob(t.conn, entry) });
    }
    return {
      kind: "github",
      repo: t.conn.repo,
      branch: t.conn.branch,
      connectedAt: t.conn.connectedAt.toISOString(),
      sections,
      files: t.entries.map((e) => ({ path: e.path, size: e.size })),
    };
  }

  // --- GitHub ---------------------------------------------------------------

  private async conn(ctx: Ctx) {
    const [c] = await ctx.db.select().from(cerebroConnections).where(eq(cerebroConnections.userId, ctx.userId));
    if (!c) throw new HttpError(409, "No hay ningún cerebro conectado (Configuración → Conexiones → Cerebro)");
    return { ...c, token: this.opts.cipher.decrypt(c.tokenEnc, `cerebro:${ctx.userId}`) };
  }

  private async tree(ctx: Ctx) {
    const conn = await this.conn(ctx);
    const key = ctx.userId;
    const cached = this.trees.get(key);
    if (cached && Date.now() - cached.at < TREE_TTL_MS) return { conn, entries: cached.entries };
    const r = await this.gh<{ tree: { path: string; type: string; sha: string; size?: number }[]; truncated: boolean }>(
      conn.token,
      `/repos/${conn.repo}/git/trees/${encodeURIComponent(conn.branch)}?recursive=1`,
    );
    const entries = r.tree
      .filter((e) => e.type === "blob" && e.path.endsWith(".md") && !EXCLUDED.test(e.path) && (e.size ?? 0) <= MAX_FILE)
      .map((e) => ({ path: e.path, sha: e.sha, size: e.size ?? 0 }))
      .sort((a, b) => a.path.localeCompare(b.path));
    this.trees.set(key, { at: Date.now(), entries });
    return { conn, entries };
  }

  private async blob(conn: { repo: string; token: string }, entry: TreeEntry): Promise<string> {
    const hit = this.blobs.get(entry.sha);
    if (hit !== undefined) return hit;
    const text = await this.gh<string>(conn.token, `/repos/${conn.repo}/git/blobs/${entry.sha}`, true);
    if (this.blobs.size > 500) this.blobs.delete(this.blobs.keys().next().value!);
    this.blobs.set(entry.sha, text);
    return text;
  }

  /**
   * Propone un archivo en el cerebro con un PR (rama nueva desde la principal). Es lo único
   * que Trainiq escribe en el repo, y solo si el token lo permite (Contents y Pull requests
   * de lectura y escritura). Devuelve la URL del PR.
   */
  async proposeFile(ctx: Ctx, input: { path: string; content: string; title: string; body: string; branch: string }): Promise<string> {
    return this.proposeFiles(ctx, { files: [{ path: input.path, content: input.content }], title: input.title, body: input.body, branch: input.branch });
  }

  /** Varios archivos en un solo PR (rama nueva desde la principal). */
  async proposeFiles(ctx: Ctx, input: { files: { path: string; content: string }[]; title: string; body: string; branch: string }): Promise<string> {
    const conn = await this.conn(ctx);
    const files = input.files.map((f) => {
      const path = f.path.replace(/^\/+/, "");
      if (!/^[\w./-]+\.md$/.test(path) || path.includes("..") || EXCLUDED.test(path)) throw badRequest("Ruta del cerebro no válida");
      return { path, content: f.content };
    });
    const write = async <T>(method: string, url: string, body: unknown): Promise<T> => {
      const res = await this.fetch(`${this.api}${url}`, {
        method,
        headers: {
          authorization: `Bearer ${conn.token}`,
          accept: "application/vnd.github+json",
          "content-type": "application/json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "trainiq",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      }).catch(() => {
        throw new HttpError(502, "No se puede contactar con GitHub");
      });
      if (res.status === 403 || res.status === 404) {
        throw new HttpError(400, "El token del cerebro no puede escribir: créalo con «Contents» y «Pull requests» de lectura y escritura");
      }
      if (!res.ok) throw new HttpError(502, `GitHub respondió ${res.status}`);
      return (await res.json()) as T;
    };
    const base = await this.gh<{ object: { sha: string } }>(conn.token, `/repos/${conn.repo}/git/ref/heads/${encodeURIComponent(conn.branch)}`);
    await write("POST", `/repos/${conn.repo}/git/refs`, { ref: `refs/heads/${input.branch}`, sha: base.object.sha });
    for (const { path, content } of files) {
      // Si el archivo ya existe en la rama, se actualiza (hace falta su sha).
      let sha: string | undefined;
      try {
        sha = (await this.gh<{ sha: string }>(conn.token, `/repos/${conn.repo}/contents/${path}?ref=${encodeURIComponent(input.branch)}`)).sha;
      } catch {
        sha = undefined;
      }
      await write("PUT", `/repos/${conn.repo}/contents/${path}`, {
        message: input.title,
        content: Buffer.from(content, "utf8").toString("base64"),
        branch: input.branch,
        ...(sha ? { sha } : {}),
      });
    }
    const pr = await write<{ html_url: string }>("POST", `/repos/${conn.repo}/pulls`, { title: input.title, head: input.branch, base: conn.branch, body: input.body });
    this.trees.delete(ctx.userId);
    return pr.html_url;
  }

  private async gh<T>(token: string, path: string, raw = false): Promise<T> {
    let res: Response;
    try {
      res = await this.fetch(`${this.api}${path}`, {
        headers: {
          authorization: `Bearer ${token}`,
          accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "trainiq",
        },
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new HttpError(502, "No se puede contactar con GitHub");
    }
    if (res.status === 401) throw new HttpError(400, "GitHub rechaza el token (caducado o revocado)");
    if (res.status === 403 || res.status === 404) throw new HttpError(400, "GitHub no deja leer ese repositorio o rama con este token");
    if (!res.ok) throw new HttpError(502, `GitHub respondió ${res.status}`);
    return (raw ? await res.text() : await res.json()) as T;
  }
}
