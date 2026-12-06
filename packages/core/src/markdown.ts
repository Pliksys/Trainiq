/**
 * Markdown sencillo (el del cerebro y el del coach) a bloques, para pintarlo igual en la
 * web y en la app sin dependencias: títulos, párrafos, listas (con sangría), tablas,
 * citas, código y separadores; en línea, negrita, cursiva, código y enlaces.
 */

export interface MdSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

export type MdBlock =
  | { type: "heading"; level: number; spans: MdSpan[] }
  | { type: "paragraph"; spans: MdSpan[] }
  | { type: "list"; ordered: boolean; items: { depth: number; spans: MdSpan[]; n?: number }[] }
  | { type: "table"; header: MdSpan[][]; rows: MdSpan[][][] }
  | { type: "quote"; spans: MdSpan[] }
  | { type: "code"; text: string }
  | { type: "hr" };

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function parseMarkdown(src: string): MdBlock[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^```/.test(line.trim())) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!.trim())) code.push(lines[i++]!);
      i++;
      out.push({ type: "code", text: code.join("\n") });
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      out.push({ type: "heading", level: h[1]!.length, spans: parseInline(h[2]!) });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ type: "hr" });
      i++;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!)) {
      const header = cells(line);
      const rows: MdSpan[][][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim()) rows.push(cells(lines[i++]!));
      out.push({ type: "table", header, rows });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push({ type: "quote", spans: parseInline(q.join(" ")) });
      continue;
    }
    const first = line.match(LIST);
    if (first) {
      const ordered = /\d/.test(first[2]!);
      const items: { depth: number; spans: MdSpan[]; n?: number }[] = [];
      const base = first[1]!.length;
      while (i < lines.length) {
        const m = lines[i]!.match(LIST);
        if (m) {
          const depth = Math.max(0, Math.floor((m[1]!.length - base) / 2));
          items.push({ depth, spans: parseInline(m[3]!), ...(/\d/.test(m[2]!) ? { n: parseInt(m[2]!, 10) } : {}) });
          i++;
        } else if (lines[i]!.trim() && /^\s{2,}/.test(lines[i]!) && items.length) {
          // Continuación de un elemento.
          items[items.length - 1]!.spans.push({ text: " " }, ...parseInline(lines[i]!.trim()));
          i++;
        } else break;
      }
      out.push({ type: "list", ordered, items });
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,6})\s/.test(lines[i]!) &&
      !/^```/.test(lines[i]!.trim()) &&
      !/^\s*>/.test(lines[i]!) &&
      !LIST.test(lines[i]!) &&
      !(lines[i]!.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!))
    ) {
      para.push(lines[i++]!.trim());
    }
    out.push({ type: "paragraph", spans: parseInline(para.join(" ")) });
  }
  return out;
}

function cells(line: string): MdSpan[][] {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  // Las barras escapadas (\|) no separan celdas.
  return t.split(/(?<!\\)\|/).map((c) => parseInline(c.trim().replace(/\\\|/g, "|")));
}

/** Negrita (** o __), cursiva (* o _), `código` y [enlaces](url). */
export function parseInline(src: string): MdSpan[] {
  const out: MdSpan[] = [];
  const push = (s: MdSpan) => {
    if (!s.text) return;
    const prev = out.at(-1);
    if (prev && prev.href === s.href && !!prev.bold === !!s.bold && !!prev.italic === !!s.italic && !!prev.code === !!s.code) {
      prev.text += s.text;
    } else out.push(s);
  };
  const walk = (text: string, style: Omit<MdSpan, "text">) => {
    const re = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s][^*]*?)\*|(?<![\p{L}\d])_([^_\s][^_]*?)_(?![\p{L}\d])/gu;
    let last = 0;
    for (const m of text.matchAll(re)) {
      push({ ...style, text: text.slice(last, m.index) });
      if (m[1] !== undefined) push({ ...style, code: true, text: m[1] });
      else if (m[2] !== undefined) walk(m[2], { ...style, href: m[3] });
      else if (m[4] !== undefined || m[5] !== undefined) walk((m[4] ?? m[5])!, { ...style, bold: true });
      else walk((m[6] ?? m[7])!, { ...style, italic: true });
      last = m.index + m[0].length;
    }
    push({ ...style, text: text.slice(last) });
  };
  walk(src, {});
  return out;
}

/** Resuelve un enlace relativo de un archivo del repo (p. ej. ../../wiki/x.md#y). */
export function resolveRepoLink(from: string, href: string): string | null {
  if (/^[a-z]+:/i.test(href) || href.startsWith("#")) return null;
  const target = href.split("#")[0]!;
  const parts = from.split("/").slice(0, -1);
  for (const p of target.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}
