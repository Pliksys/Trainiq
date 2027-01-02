import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CLAUDE_PROJECT_INSTRUCTIONS, CLAUDE_PROJECT_NAME } from "@trainiq/core";
import { claudeOpen } from "@trainiq/client";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Alert, Linking, Pressable, TextInput } from "react-native";
import { api } from "../lib/api";
import { useColors } from "../lib/theme";
import { Button, Card, Row, T } from "./ui";

/** Proyecto de Claude del atleta (si lo ha puesto en Coach › Con Claude). */
export function useClaudeProject(): string | null {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  return me.data?.claudeProjectUrl ?? null;
}

/**
 * Abre Claude con una tarea: en el proyecto (copiando la tarea para pegarla) o, sin proyecto,
 * en un chat nuevo con la tarea escrita.
 */
export async function openClaude(text: string, project: string | null): Promise<void> {
  const o = claudeOpen(text, project);
  if (o.copy) await Clipboard.setStringAsync(text);
  await Linking.openURL(o.url);
}

/** Enlace del proyecto de Claude y sus instrucciones. */
export function ClaudeProjectCard() {
  const c = useColors();
  const qc = useQueryClient();
  const project = useClaudeProject();
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const save = useMutation({
    mutationFn: (claudeProjectUrl: string | null) => api.me.update({ claudeProjectUrl }),
    onSuccess: (u) => (qc.setQueryData(["me"], u), setUrl("")),
    onError: (e) => Alert.alert("Proyecto de Claude", e instanceof Error ? e.message : String(e)),
  });
  return (
    <Card title="Proyecto de Claude">
      <T muted small>
        Lleva todas las conversaciones del coach en un proyecto («{CLAUDE_PROJECT_NAME}») con el conector de Trainiq y estas instrucciones. Créalo una vez en
        Claude (Proyectos › Nuevo), pega las instrucciones y su enlace aquí: «Abrir en Claude» y «Afinar con Claude» abrirán el proyecto y copiarán la tarea
        para que la pegues.
      </T>
      {project ? (
        <Row>
          <Pressable style={{ flex: 1 }} onPress={() => void Linking.openURL(project)}>
            <T small style={{ color: c.accent }} numberOfLines={1}>{project}</T>
          </Pressable>
          <Pressable onPress={() => save.mutate(null)} hitSlop={8}>
            <T small style={{ color: c.danger }}>Quitar</T>
          </Pressable>
        </Row>
      ) : (
        <>
          <TextInput
            value={url}
            onChangeText={setUrl}
            placeholder="https://claude.ai/project/…"
            placeholderTextColor={c.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={{ backgroundColor: c.inputBg, borderRadius: 8, padding: 10, fontSize: 15, color: c.text }}
          />
          <Button title="Guardar el enlace" onPress={() => save.mutate(url.trim())} loading={save.isPending} disabled={!url.trim()} />
        </>
      )}
      <Button
        title={copied ? "Copiadas" : "Copiar instrucciones del proyecto"}
        kind="plain"
        onPress={() =>
          void Clipboard.setStringAsync(CLAUDE_PROJECT_INSTRUCTIONS).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          })
        }
      />
      <Button title="Ir a mis proyectos ↗" kind="plain" onPress={() => void Linking.openURL("https://claude.ai/projects")} />
    </Card>
  );
}
