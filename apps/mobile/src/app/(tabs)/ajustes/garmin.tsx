import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";
import { ListRow, ListSection } from "../../../components/list";
import { ErrorText, Loading, Screen } from "../../../components/ui";
import { api } from "../../../lib/api";
import { fmt } from "../../../lib/format";

export default function Garmin() {
  const qc = useQueryClient();
  const garmin = useQuery({ queryKey: ["garmin"], queryFn: api.garmin.status });
  const sync = useMutation({
    mutationFn: () => api.garmin.sync(),
    onSuccess: (r) => {
      void qc.invalidateQueries();
      Alert.alert("Garmin", `${r.imported} importada${r.imported === 1 ? "" : "s"}${r.failed ? `, ${r.failed} con error` : ""}.`);
    },
  });
  if (garmin.isPending) return <Loading />;
  const g = garmin.data;
  if (!g) return <Screen><ErrorText error={garmin.error} /></Screen>;
  if (!g.connected)
    return (
      <Screen>
        <ListSection footer="Conéctalo desde la web: Ajustes → Garmin.">
          <ListRow label="Estado" value="No conectado" />
        </ListSection>
      </Screen>
    );
  return (
    <Screen onRefresh={() => void garmin.refetch()} refreshing={garmin.isRefetching}>
      <ListSection
        title="Cuenta"
        footer={g.status === "reauth" ? "Garmin ha pedido volver a iniciar sesión: vuelve a conectarlo desde la web." : "Las actividades nuevas se importan solas; aquí puedes forzarlo."}
      >
        <ListRow label="Cuenta" value={g.displayName ?? "Conectada"} />
        <ListRow label="Estado" value={g.status === "reauth" ? "Volver a conectar" : "Conectado"} />
        <ListRow label="Última sincronización" value={g.lastSyncAt ? `${fmt.short(g.lastSyncAt)} ${fmt.time(g.lastSyncAt)}` : "—"} />
      </ListSection>
      <ErrorText error={sync.error} />
      <ListSection>
        <ListRow label={sync.isPending ? "Sincronizando…" : "Sincronizar ahora"} tone="accent" onPress={() => !sync.isPending && sync.mutate()} />
      </ListSection>
    </Screen>
  );
}
