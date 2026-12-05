import { useQuery } from "@tanstack/react-query";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { router } from "expo-router";
import { Alert, View } from "react-native";
import { ListRow, ListSection } from "../../../components/list";
import { ErrorText, Loading, Screen, T } from "../../../components/ui";
import { API_URL, api, session } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

/** Ajustes al estilo de TrainingPeaks: listas agrupadas que llevan a cada sección. */
export default function Ajustes() {
  const c = useColors();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const garmin = useQuery({ queryKey: ["garmin"], queryFn: api.garmin.status });
  if (me.isPending) return <Loading />;
  const u = me.data;
  const g = garmin.data;
  const version = `${Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "?"}${Application.nativeBuildVersion ? ` (${Application.nativeBuildVersion})` : ""}`;

  return (
    <Screen onRefresh={() => void Promise.all([me.refetch(), garmin.refetch()])} refreshing={me.isRefetching}>
      <ErrorText error={me.error} />
      {u && (
        <ListSection title="Ajustes de Trainiq">
          <ListRow
            onPress={() => router.push("/ajustes/cuenta")}
            left={
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
                <T bold style={{ color: "#fff", fontSize: 17 }}>{initials(u.name)}</T>
              </View>
            }
            label={
              <View style={{ flexShrink: 1 }}>
                <T bold style={{ fontSize: 17 }} numberOfLines={1}>{u.name}</T>
                <T muted small numberOfLines={1}>{u.email}</T>
              </View>
            }
          />
          <ListRow label="Cuenta" onPress={() => router.push("/ajustes/cuenta")} />
          <ListRow label="Métricas" onPress={() => router.push("/ajustes/metricas")} />
          <ListRow label="Zonas" onPress={() => router.push("/ajustes/zonas")} />
        </ListSection>
      )}

      {g?.available && (
        <ListSection title="Conexiones">
          <ListRow
            label="Garmin Connect"
            value={g.connected ? (g.status === "reauth" ? "Volver a conectar" : "Conectado") : "No conectado"}
            onPress={() => router.push("/ajustes/garmin")}
          />
        </ListSection>
      )}

      <ListSection title="Ajustes de la app">
        <ListRow label="Servidor" value={API_URL.replace(/^https?:\/\//, "")} />
        <ListRow label="Versión" value={version} />
      </ListSection>

      <ListSection>
        <ListRow
          label="Cerrar sesión"
          tone="danger"
          onPress={() =>
            Alert.alert("Cerrar sesión", "¿Salir de Trainiq en este iPhone?", [
              { text: "Cancelar", style: "cancel" },
              { text: "Salir", style: "destructive", onPress: () => void session.signOut() },
            ])
          }
        />
      </ListSection>
    </Screen>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}
