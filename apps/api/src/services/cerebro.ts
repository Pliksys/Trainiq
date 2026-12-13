import { eq } from "drizzle-orm";
import type { Cipher } from "../crypto.js";
import { cerebroConnections } from "../db/schema.js";
import { HttpError, badRequest } from "../errors.js";
import type { Ctx } from "./context.js";

/**
 * «Cerebro»: repositorio de GitHub del usuario con su conocimiento de entrenamiento en
 * Markdown (wiki, bloque actual, decisiones, revisiones semanales). Trainiq solo lo lee,
 * con un token fine-grained de «Contents: read» de ese repo, guardado cifrado.
 *
 * No se leen `raw/` (fuentes en bruto) ni archivos que no sean Markdown.
 */

export interface CerebroStatus {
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
    return c ? { repo: c.repo, branch: c.branch, connectedAt: c.connectedAt.toISOString() } : null;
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
    return { repo, branch, connectedAt: row.connectedAt.toISOString() };
  }

  async disconnect(ctx: Ctx): Promise<void> {
    await ctx.db.delete(cerebroConnections).where(eq(cerebroConnections.userId, ctx.userId));
    this.trees.delete(ctx.userId);
  }

  /** Archivos Markdown legibles del repo. */
  async files(ctx: Ctx): Promise<CerebroFile[]> {
    const { entries } = await this.tree(ctx);
    return entries.map((e) => ({ path: e.path, size: e.size }));
  }

  async read(ctx: Ctx, path: string): Promise<{ path: string; content: string }> {
    const t = await this.tree(ctx);
    const clean = path.replace(/^\.?\//, "");
    const entry = t.entries.find((e) => e.path === clean);
    if (!entry) throw new HttpError(404, `No existe ${clean} en el cerebro (o no se puede leer)`);
    return { path: entry.path, content: await this.blob(t.conn, entry) };
  }

  async overview(ctx: Ctx): Promise<CerebroOverview> {
    const t = await this.tree(ctx);
    const paths = t.entries.map((e) => e.path);
    const sections: CerebroSection[] = [];
    for (const s of SECTIONS) {
      const path = s.find(paths);
      const entry = path && t.entries.find((e) => e.path === path);
      if (entry) sections.push({ key: s.key, title: s.title, path: entry.path, content: await this.blob(t.conn, entry) });
    }
    return {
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
    const conn = await this.conn(ctx);
    const path = input.path.replace(/^\/+/, "");
    if (!/^[\w./-]+\.md$/.test(path) || path.includes("..") || EXCLUDED.test(path)) throw badRequest("Ruta del cerebro no válida");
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
    // Si el archivo ya existe en la principal, se actualiza (hace falta su sha).
    let sha: string | undefined;
    try {
      sha = (await this.gh<{ sha: string }>(conn.token, `/repos/${conn.repo}/contents/${path}?ref=${encodeURIComponent(conn.branch)}`)).sha;
    } catch {
      sha = undefined;
    }
    await write("PUT", `/repos/${conn.repo}/contents/${path}`, {
      message: input.title,
      content: Buffer.from(input.content, "utf8").toString("base64"),
      branch: input.branch,
      ...(sha ? { sha } : {}),
    });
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
