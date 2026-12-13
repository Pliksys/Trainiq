import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";
import { ListRow, ListSection, ListSwitch } from "../../../components/list";
import { ErrorText, Loading, Screen } from "../../../components/ui";
import { api } from "../../../lib/api";

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1).replace(".", ",")} k` : String(n));
const modelName = (m: string) =>
  m.replace("claude-", "Claude ").replace(/-(\d+)-(\d+)$/, " $1.$2").replace("opus", "Opus").replace("sonnet", "Sonnet").replace("haiku", "Haiku");

/** Atleta IA: interruptor y consumo del mes. */
export default function Ia() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const toggle = useMutation({
    mutationFn: api.ai.setEnabled,
    onSuccess: (r) => qc.setQueryData(["ai-status"], r),
    onError: (e) => Alert.alert("Atleta IA", e instanceof Error ? e.message : String(e)),
  });
  if (st.isPending) return <Loading />;
  if (!st.data) return <Screen><ErrorText error={st.error} /></Screen>;
  const s = st.data;
  return (
    <Screen onRefresh={() => void st.refetch()} refreshing={st.isRefetching}>
      <ListSection
        footer={
          s.available
            ? "Analiza tu forma, tu semana y cada actividad (y el aviso de actividad cargada lleva su resumen), y añade un consejo al correo diario. Usa tus datos de Trainiq y tu cerebro, solo para leer: nunca cambia nada."
            : "El servidor todavía no tiene configurada la clave de la IA."
        }
      >
        <ListSwitch label="Análisis con IA" value={s.enabled && s.available} onChange={(v) => s.available && toggle.mutate(v)} />
      </ListSection>
      {s.available && (
        <ListSection title="Consumo">
          <ListRow label="Modelo" value={modelName(s.model)} />
          <ListRow label="Este mes" value={`${s.month.calls} · ${s.month.costUsd.toFixed(2).replace(".", ",")} $`} />
          <ListRow label="Tokens" value={`${k(s.month.inputTokens + s.month.cacheReadTokens + s.month.cacheWriteTokens)} / ${k(s.month.outputTokens)}`} />
          <ListRow label="Últimas 24 h" value={`${s.last24h} de ${s.dailyLimit}`} />
        </ListSection>
      )}
    </Screen>
  );
}
