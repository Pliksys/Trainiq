import { parseMarkdown, resolveRepoLink, type MdSpan } from "@trainiq/core";
import { Fragment, useMemo } from "react";

/**
 * Markdown del cerebro o del coach. Con `path` y `onOpen`, los enlaces relativos a otros
 * archivos del repo se abren dentro de Trainiq.
 */
export function Markdown({ text, path, onOpen }: { text: string; path?: string; onOpen?: (path: string) => void }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const spans = (xs: MdSpan[]) =>
    xs.map((s, i) => {
      let el = <>{s.text}</>;
      if (s.code) el = <code>{el}</code>;
      if (s.italic) el = <em>{el}</em>;
      if (s.bold) el = <strong>{el}</strong>;
      if (s.href) {
        const repo = path !== undefined && onOpen ? resolveRepoLink(path, s.href) : null;
        el = repo ? (
          <a href="#" onClick={(e) => (e.preventDefault(), onOpen!(repo))}>{el}</a>
        ) : /^https?:/.test(s.href) ? (
          <a href={s.href} target="_blank" rel="noreferrer">{el}</a>
        ) : (
          el
        );
      }
      return <Fragment key={i}>{el}</Fragment>;
    });
  return (
    <div className="md">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading": {
            const H = (`h${Math.min(b.level + 1, 6)}`) as "h2";
            return <H key={i}>{spans(b.spans)}</H>;
          }
          case "paragraph":
            return <p key={i}>{spans(b.spans)}</p>;
          case "quote":
            return <blockquote key={i}>{spans(b.spans)}</blockquote>;
          case "code":
            return <pre key={i}>{b.text}</pre>;
          case "hr":
            return <hr key={i} />;
          case "list": {
            const L = b.ordered ? "ol" : "ul";
            return (
              <L key={i}>
                {b.items.map((it, j) => (
                  <li key={j} style={{ marginLeft: it.depth * 18 }} value={it.n}>{spans(it.spans)}</li>
                ))}
              </L>
            );
          }
          case "table":
            return (
              <div key={i} className="table-scroll">
                <table>
                  <thead>
                    <tr>{b.header.map((c, j) => <th key={j}>{spans(c)}</th>)}</tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>{r.map((c, k) => <td key={k}>{spans(c)}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
