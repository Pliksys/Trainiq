import { CEREBRO_QUESTIONS } from "@trainiq/core";
import { SceneScreen } from "../../../components/home/Terrain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, TextInput, View } from "react-native";
import { Button, Card, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";
import { Icon } from "../../../components/Icon";

/** Asistente «Crear mi cerebro» (se guarda en Trainiq). */
export default function Crear() {
  const c = useColors();
  const qc = useQueryClient();
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: (useAi: boolean) => api.cerebro.create(answers, useAi),
    onSuccess: () => (void qc.invalidateQueries({ queryKey: ["cerebro"] }), void qc.invalidateQueries({ queryKey: ["cerebro-overview"] }), router.back()),
    onError: (e) => Alert.alert("Cerebro", e instanceof Error ? e.message : String(e)),
  });
  const withAi = !!ai.data?.available && !!ai.data.enabled;
  return (
    <SceneScreen>
      <T muted small>Contesta lo que quieras (lo que dejes en blanco quedará «pendiente de completar»). Lo podrás editar después.</T>
      {CEREBRO_QUESTIONS.map((q) => (
        <Card key={q.key}>
          <T bold>{q.label}</T>
          <TextInput
            multiline
            value={answers[q.key] ?? ""}
            onChangeText={(t) => setAnswers({ ...answers, [q.key]: t })}
            placeholder={q.placeholder}
            placeholderTextColor={c.muted}
            style={{ minHeight: 64, fontSize: 15, color: c.text }}
          />
        </Card>
      ))}
      <Pressable
        onPress={() => create.mutate(true)}
        disabled={!withAi || create.isPending}
        style={{ backgroundColor: c.ai, borderRadius: 8, minHeight: 48, flexDirection: "row", gap: 8, justifyContent: "center", alignItems: "center", opacity: !withAi || create.isPending ? 0.5 : 1 }}
      >
        <Icon name="sparkles" color={c.onAi} size={15} glyph="✦" />
        <T bold style={{ color: c.onAi }}>Crear con Atleta IA</T>
      </Pressable>
      <Button title="Crear con la plantilla" kind="plain" onPress={() => create.mutate(false)} loading={create.isPending} />
      <View>
        <T muted small>
          {withAi
            ? "Con Atleta IA: usa tus respuestas y tus datos de Trainiq (umbrales, carreras, últimas semanas). Tarda ~1 min."
            : "Para crearlo con IA, activa Atleta IA en Configuración › IA. Con la plantilla se guardan tus respuestas tal cual."}
        </T>
      </View>
    </SceneScreen>
  );
}
