import { parseMarkdown, resolveRepoLink, type MdSpan } from "@trainiq/core";
import { useMemo } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import { useColors } from "../lib/theme";

/**
 * Markdown del cerebro o del coach (mismo intérprete que la web, en @trainiq/core). Con
 * `path` y `onOpen`, los enlaces a otros archivos del repo se abren en la app.
 */
export function Markdown({ text, path, onOpen, color }: { text: string; path?: string; onOpen?: (path: string) => void; color?: string }) {
  const c = useColors();
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const fg = color ?? c.text;

  const spans = (xs: MdSpan[], base: object = {}) =>
    xs.map((s, i) => {
      const repo = s.href && path !== undefined && onOpen ? resolveRepoLink(path, s.href) : null;
      const web = s.href && /^https?:/.test(s.href) ? s.href : null;
      return (
        <Text
          key={i}
          onPress={repo ? () => onOpen!(repo) : web ? () => void Linking.openURL(web) : undefined}
          style={[
            base,
            s.bold && { fontWeight: "600" },
            s.italic && { fontStyle: "italic" },
            s.code && { fontFamily: "Menlo", fontSize: 14, backgroundColor: c.bg },
            (repo || web) && { color: c.accent },
          ]}
        >
          {s.text}
        </Text>
      );
    });

  const body = { color: fg, fontSize: 16, lineHeight: 22 };
  return (
    <View style={{ gap: 8 }}>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading":
            return (
              <Text key={i} style={{ color: fg, fontWeight: "700", fontSize: b.level <= 1 ? 20 : b.level === 2 ? 18 : 16, marginTop: i ? 6 : 0 }}>
                {spans(b.spans)}
              </Text>
            );
          case "paragraph":
            return <Text key={i} style={body}>{spans(b.spans)}</Text>;
          case "quote":
            return (
              <View key={i} style={{ borderLeftWidth: 3, borderLeftColor: c.border, paddingLeft: 10 }}>
                <Text style={[body, { color: c.muted }]}>{spans(b.spans)}</Text>
              </View>
            );
          case "code":
            return (
              <ScrollView key={i} horizontal style={{ backgroundColor: c.bg, borderRadius: 8, padding: 10 }}>
                <Text style={{ fontFamily: "Menlo", fontSize: 13, color: fg }}>{b.text}</Text>
              </ScrollView>
            );
          case "hr":
            return <View key={i} style={{ height: 1, backgroundColor: c.border, marginVertical: 4 }} />;
          case "list":
            return (
              <View key={i} style={{ gap: 4 }}>
                {b.items.map((it, j) => (
                  <View key={j} style={{ flexDirection: "row", gap: 6, paddingLeft: it.depth * 16 }}>
                    <Text style={[body, { minWidth: b.ordered ? 22 : 12 }]}>{b.ordered ? `${it.n ?? j + 1}.` : "•"}</Text>
                    <Text style={[body, { flex: 1 }]}>{spans(it.spans)}</Text>
                  </View>
                ))}
              </View>
            );
          case "table": {
            const width = (k: number) => (k === 0 ? 130 : 170);
            return (
              <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false}>
                <View>
                  <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: c.border }}>
                    {b.header.map((h, k) => (
                      <Text key={k} style={{ width: width(k), padding: 6, fontSize: 13, fontWeight: "600", color: c.muted }}>{spans(h)}</Text>
                    ))}
                  </View>
                  {b.rows.map((r, j) => (
                    <View key={j} style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: c.border }}>
                      {r.map((cell, k) => (
                        <Text key={k} style={{ width: width(k), padding: 6, fontSize: 14, lineHeight: 19, color: fg }}>{spans(cell)}</Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          }
        }
      })}
    </View>
  );
}
