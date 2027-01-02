import { aiModelLabel } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import type { AiStatus } from "@trainiq/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, TextInput, View } from "react-native";
import { pickFrom } from "../../components/fields";
import { ListRow, ListSection, ListSwitch } from "../../components/list";
import { Button, ErrorText, Loading, Screen } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

const usd = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;
const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1).replace(".", ",")} k` : String(n));

/** Atleta IA: interruptor, modelo para analizar y para planificar (con su coste), consumo y clave. */
export default function Ia() {
  const c = useColors();
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const fail = (e: unknown) => Alert.alert("Atleta IA", e instanceof Error ? e.message : String(e));
  const set = (r: AiStatus) => qc.setQueryData(["ai-status"], r);
  const toggle = useMutation({ mutationFn: api.ai.setEnabled, onSuccess: set, onError: fail });
  const models = useMutation({ mutationFn: api.ai.setModels, onSuccess: set, onError: fail });
  const [key, setKey] = useState("");
  const saveKey = useMutation({ mutationFn: () => api.ai.setKey(key), onSuccess: (r) => (set(r), setKey("")), onError: fail });
  const removeKey = useMutation({ mutationFn: api.ai.removeKey, onSuccess: set, onError: fail });
  if (st.isPending) return <Loading />;
  if (!st.data) return <SceneScreen><ErrorText error={st.error} /></SceneScreen>;
  const s = st.data;
  const choose = (task: "analysis" | "plan") =>
    pickFrom(
      task === "analysis" ? "Modelo para analizar" : "Modelo para planificar",
      s.models.map((m) => `${m.label} · ~${usd(task === "analysis" ? m.analyses : m.plans)}/mes`),
      (i) => models.mutate(task === "analysis" ? { analysisModel: s.models[i]!.line } : { planModel: s.models[i]!.line }),
    );
  const priceUnknown = s.models.filter((m) => !m.priceKnown && (m.line === s.analysisLine || m.line === s.planLine)).map((m) => m.label);
  return (
    <SceneScreen onRefresh={() => void st.refetch()} refreshing={st.isRefetching}>
      <ListSection footer="Analiza tu forma, tu semana y cada actividad, planifica la semana y añade un consejo al correo diario. Usa tus datos de Trainiq y tu cerebro.">
        <ListSwitch label="Análisis con IA" value={s.enabled && s.available} onChange={(v) => s.available && toggle.mutate(v)} />
        <ListRow label="Clave" value={s.keySource === "own" ? "La tuya" : s.keySource === "server" ? "La del servidor" : "Falta tu clave"} />
      </ListSection>
      <ListSection title="Modelos y coste" footer={`Estimación con un uso normal (una actividad, la forma y el consejo al día; la semana y una propuesta por semana). Cuando Anthropic saca un modelo nuevo de la familia que eliges, se usa solo.${priceUnknown.length ? ` ${priceUnknown.join(" y ")}: coste calculado con el precio del modelo anterior.` : ""}`}>
        <ListRow label="Para analizar" value={aiModelLabel(s.analysisModel)} onPress={() => choose("analysis")} />
        <ListRow label="Para planificar" value={aiModelLabel(s.planModel)} onPress={() => choose("plan")} />
        <ListRow label="Estimación al mes" value={`~${usd(s.estimate.total)}`} />
      </ListSection>
      <ListSection title="Este mes">
        <ListRow label="Gastado" value={`${usd(s.month.costUsd)} · ${s.month.calls}`} />
        <ListRow label="A este ritmo" value={`~${usd(s.month.projectedUsd)}`} />
        <ListRow label="Tokens" value={`${k(s.month.inputTokens + s.month.cacheReadTokens + s.month.cacheWriteTokens)} / ${k(s.month.outputTokens)}`} />
        <ListRow label="Últimas 24 h" value={`${s.last24h} de ${s.dailyLimit}`} />
      </ListSection>
      <ListSection
        title="Tu clave de Anthropic"
        footer="Cada atleta usa su propia clave y paga su consumo. Créala en platform.claude.com (Settings → Workspaces → un workspace → API Keys), con saldo y un límite mensual. Se guarda cifrada y nunca se muestra."
      >
        {s.hasOwnKey ? (
          <ListRow label="Quitar mi clave" tone="danger" onPress={() => removeKey.mutate()} />
        ) : (
          <View style={{ padding: 12, gap: 8 }}>
            <TextInput
              value={key}
              onChangeText={setKey}
              placeholder="sk-ant-…"
              placeholderTextColor={c.muted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              style={{ fontSize: 16, color: c.text, paddingVertical: 6 }}
            />
            <Button title={saveKey.isPending ? "Comprobando…" : "Guardar clave"} onPress={() => saveKey.mutate()} disabled={key.length < 20} loading={saveKey.isPending} />
          </View>
        )}
      </ListSection>
    </SceneScreen>
  );
}
