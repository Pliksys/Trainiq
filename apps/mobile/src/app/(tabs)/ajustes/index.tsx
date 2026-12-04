import { formatPace } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Alert, View } from "react-native";
import { Button, Card, ErrorText, KV, Loading, Screen, T } from "../../../components/ui";
import { API_URL, api, session } from "../../../lib/api";
import { fmt } from "../../../lib/format";

export default function Ajustes() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const garmin = useQuery({ queryKey: ["garmin"], queryFn: api.garmin.status });
  const sync = useMutation({
    mutationFn: () => api.garmin.sync(),
    onSuccess: (r) => {
      void qc.invalidateQueries();
      Alert.alert("Garmin", `${r.imported} importada${r.imported === 1 ? "" : "s"}${r.failed ? `, ${r.failed} con error` : ""}.`);
    },
  });

  if (me.isPending) return <Loading />;
  const u = me.data;
  const g = garmin.data;

  return (
    <Screen onRefresh={() => void Promise.all([me.refetch(), garmin.refetch()])} refreshing={me.isRefetching}>
      <ErrorText error={me.error} />
      {u && (
        <Card title="Perfil">
          <T bold>{u.name}</T>
          <T muted small>{u.email}</T>
        </Card>
      )}
      {u && (
        <Card title="Umbrales">
          <KV label="FTP" value={u.ftp ? `${u.ftp} W` : "—"} />
          <KV label="FC umbral" value={u.lthr ? `${u.lthr} ppm` : "—"} />
          <KV label="FC máx / reposo" value={`${u.maxHr ?? "—"} / ${u.restHr ?? "—"}`} />
          <KV label="Ritmo umbral" value={u.thresholdPace ? `${formatPace(u.thresholdPace)} /km` : "—"} />
          <KV label="CSS" value={u.css ? `${formatPace(u.css)} /100m` : "—"} />
          <KV label="Peso" value={u.weightKg ? `${u.weightKg} kg` : "—"} />
          <T muted small>Las zonas y los umbrales se editan en la web.</T>
        </Card>
      )}
      {g?.available && (
        <Card title="Garmin Connect">
          {g.connected ? (
            <>
              <KV label="Cuenta" value={g.displayName ?? "Conectada"} />
              <KV label="Última sincronización" value={g.lastSyncAt ? `${fmt.short(g.lastSyncAt)} ${fmt.time(g.lastSyncAt)}` : "—"} />
              {g.status === "reauth" && <T style={{ color: "#d97706" }}>Hay que volver a conectar Garmin desde la web.</T>}
              <ErrorText error={sync.error} />
              <Button title="Sincronizar ahora" kind="plain" onPress={() => sync.mutate()} loading={sync.isPending} />
            </>
          ) : (
            <T muted>No conectado. Conéctalo desde la web (Ajustes → Garmin).</T>
          )}
        </Card>
      )}
      <View style={{ gap: 8 }}>
        <Button
          title="Cerrar sesión"
          kind="danger"
          onPress={() =>
            Alert.alert("Cerrar sesión", "¿Salir de Trainiq en este iPhone?", [
              { text: "Cancelar", style: "cancel" },
              { text: "Salir", style: "destructive", onPress: () => void session.signOut() },
            ])
          }
        />
        <T muted small style={{ textAlign: "center" }}>
          {API_URL.replace(/^https?:\/\//, "")} · v{Constants.expoConfig?.version ?? "?"}
        </T>
      </View>
    </Screen>
  );
}
