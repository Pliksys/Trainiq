import type { User } from "@trainiq/client";
import { SPORT_LABELS, formatPace, type Sport } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { router } from "expo-router";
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
          {thresholdRows(u).map(([label, value]) => <KV key={label} label={label} value={value} />)}
          <Button title="Editar umbrales y zonas" kind="plain" onPress={() => router.push("/ajustes/zonas")} />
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
          {API_URL.replace(/^https?:\/\//, "")} · v{Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "?"}
          {Application.nativeBuildVersion ? ` (${Application.nativeBuildVersion})` : ""}
        </T>
      </View>
    </Screen>
  );
}

/** Umbrales del perfil y los propios de cada disciplina (CP de carrera, FC de bici…). */
function thresholdRows(u: User): [string, string][] {
  const z = u.zones;
  const own = <T extends { sport: string }>(sets: T[] | undefined) => (sets ?? []).filter((x) => x.sport !== "default" && x.sport !== "swim") as (T & { sport: Sport })[];
  const name = (sp: Sport) => SPORT_LABELS[sp].toLowerCase();
  const rows: [string, string][] = [["FTP", u.ftp ? `${u.ftp} W` : "—"]];
  for (const s of own(z?.power)) if (s.threshold) rows.push([s.sport === "run" ? "CP carrera" : `FTP ${name(s.sport)}`, `${Math.round(s.threshold)} W`]);
  rows.push(["FC umbral", u.lthr ? `${u.lthr} ppm` : "—"]);
  for (const s of own(z?.hr)) if (s.lthr) rows.push([`FC umbral ${name(s.sport)}`, `${Math.round(s.lthr)} ppm`]);
  rows.push(["FC máx / reposo", `${u.maxHr ?? "—"} / ${u.restHr ?? "—"}`]);
  rows.push(["Ritmo umbral", u.thresholdPace ? `${formatPace(u.thresholdPace)} /km` : "—"]);
  for (const s of own(z?.pace)) if (s.threshold) rows.push([`Ritmo umbral ${name(s.sport)}`, `${formatPace(s.threshold)} /km`]);
  const css = z?.pace?.find((s) => s.sport === "swim")?.threshold ?? u.css;
  rows.push(["CSS", css ? `${formatPace(css)} /100m` : "—"]);
  rows.push(["Peso", u.weightKg ? `${u.weightKg} kg` : "—"]);
  return rows;
}
