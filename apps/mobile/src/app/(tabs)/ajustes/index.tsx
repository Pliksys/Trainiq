import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import * as Application from "expo-application";
import { router } from "expo-router";
import { Alert, View } from "react-native";
import { pickFrom } from "../../../components/fields";
import { ListRow, ListSection, ListSwitch } from "../../../components/list";
import { ErrorText, Loading, Screen, T } from "../../../components/ui";
import { API_URL, api, session } from "../../../lib/api";
import { enablePush } from "../../../lib/push";
import { appVersionLabel } from "../../../lib/updates";
import { useColors } from "../../../lib/theme";

/** Ajustes al estilo de TrainingPeaks: listas agrupadas que llevan a cada sección. */
export default function Ajustes() {
  const c = useColors();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const garmin = useQuery({ queryKey: ["garmin"], queryFn: api.garmin.status });
  const cerebro = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const tp = useQuery({ queryKey: ["trainerplan"], queryFn: api.trainerplan.status });
  const push = useQuery({ queryKey: ["push"], queryFn: api.push.status });
  const setPush = async (on: boolean) => {
    try {
      if (on) {
        if (!(await enablePush())) {
          Alert.alert("Avisos", "Activa las notificaciones de Trainiq en Ajustes del iPhone → Notificaciones.");
          return;
        }
        if (!push.data?.dailyTime) await api.push.setDailyTime("07:00");
      } else await api.push.setDailyTime(null);
    } catch (e) {
      Alert.alert("Avisos", e instanceof Error ? e.message : String(e));
    }
    void push.refetch();
  };
  const HOURS = Array.from({ length: 18 }, (_, i) => `${String(i + 5).padStart(2, "0")}:00`);
  const strava = useQuery({ queryKey: ["strava"], queryFn: api.strava.status });
  if (me.isPending) return <Loading />;
  const u = me.data;
  const g = garmin.data;
  const st = strava.data;
  // Con una actualización en caliente, la versión es la de la actualización (no la del binario).
  const version = appVersionLabel(Application.nativeApplicationVersion, Application.nativeBuildVersion);

  return (
    <Screen onRefresh={() => void Promise.all([me.refetch(), garmin.refetch(), strava.refetch()])} refreshing={me.isRefetching}>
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

      {(g?.available || st?.available || cerebro.data?.available || tp.data?.available) && (
        <ListSection
          title="Conexiones"
          footer={st?.available ? "Con Strava, en cuanto Garmin sube una actividad a Strava, Trainiq la importa de Garmin al momento." : undefined}
        >
          {g?.available && (
            <ListRow
              label="Garmin Connect"
              value={g.connected ? (g.status === "reauth" ? "Volver a conectar" : "Conectado") : "No conectado"}
              onPress={() => router.push("/ajustes/garmin")}
            />
          )}
          {tp.data?.available && (
            <ListRow
              label="TrainerPlan"
              value={tp.data.connection ? (tp.data.connection.lastError ? "Error" : "Conectado") : "Conectar en la web"}
              onPress={() => {
                const c = tp.data.connection;
                if (!c) {
                  Alert.alert("TrainerPlan", "Conecta la clave de la API de TrainerPlan y elige qué se importa desde la web: Ajustes → Conexiones → TrainerPlan.");
                  return;
                }
                Alert.alert("TrainerPlan", c.lastError ?? "Los entrenos de la entrenadora se importan solos cada 30 minutos.", [
                  { text: "Cerrar", style: "cancel" },
                  {
                    text: "Importar ahora",
                    onPress: () =>
                      void api.trainerplan
                        .sync()
                        .then((r) => Alert.alert("TrainerPlan", `${r.created} nuevos, ${r.updated} cambiados, ${r.deleted} quitados.`))
                        .catch((e: Error) => Alert.alert("TrainerPlan", e.message))
                        .finally(() => void tp.refetch()),
                  },
                ]);
              }}
            />
          )}
          {cerebro.data?.available && (
            <ListRow
              label="Cerebro (GitHub)"
              value={cerebro.data.connection?.repo ?? "Conectar en la web"}
              onPress={() =>
                Alert.alert(
                  "Cerebro",
                  cerebro.data.connection
                    ? `Conectado a ${cerebro.data.connection.repo} (${cerebro.data.connection.branch}). Se gestiona desde la web: Ajustes → Conexiones.`
                    : "Conecta el repositorio de GitHub de tu cerebro desde la web: Ajustes → Conexiones → Cerebro.",
                )
              }
            />
          )}
          {st?.available && (
            <ListRow
              label="Strava (aviso)"
              value={st.connected ? (st.athleteName ?? "Conectado") : "Conectar"}
              onPress={() => (st.connected ? confirmDisconnect(() => void strava.refetch()) : void connectStrava(() => void strava.refetch()))}
            />
          )}
        </ListSection>
      )}

      {push.data?.available && (
        <ListSection title="Avisos" footer="Cada día, a la hora elegida, un aviso con lo que toca: entrenos, competición, notas o descanso. Siempre con el calendario al día.">
          <ListSwitch label="Aviso diario" value={!!push.data.dailyTime && push.data.devices > 0} onChange={(v) => void setPush(v)} />
          {push.data.dailyTime && push.data.devices > 0 && (
            <>
              <ListRow
                label="Hora"
                value={push.data.dailyTime}
                onPress={() => pickFrom("Hora del aviso", HOURS, (i) => void api.push.setDailyTime(HOURS[i]!).then(() => push.refetch()))}
              />
              <ListRow
                label="Probar aviso"
                tone="accent"
                onPress={() =>
                  void api.push
                    .test()
                    .then((r) => !r.sent && Alert.alert("Avisos", "No se ha podido entregar el aviso a este móvil."))
                    .catch((e: Error) => Alert.alert("Avisos", e.message))
                }
              />
            </>
          )}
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

/** Permiso en Strava con la hoja de inicio de sesión de iOS; vuelve a trainiq://ajustes. */
async function connectStrava(done: () => void) {
  try {
    const { url } = await api.strava.authorize(true);
    const r = await WebBrowser.openAuthSessionAsync(url, "trainiq://ajustes");
    if (r.type !== "success") return;
    const q = new URL(r.url).searchParams;
    if (q.get("strava") === "ok") Alert.alert("Strava conectado", "Las actividades nuevas entrarán en cuanto lleguen a Strava.");
    else Alert.alert("Strava", q.get("msg") ?? "No se pudo conectar.");
  } catch (e) {
    Alert.alert("Strava", e instanceof Error ? e.message : String(e));
  } finally {
    done();
  }
}

function confirmDisconnect(done: () => void) {
  Alert.alert("Strava", "¿Dejar de usar Strava como aviso? Para quitar el permiso del todo: Strava → Ajustes → Mis aplicaciones.", [
    { text: "Cancelar", style: "cancel" },
    { text: "Desconectar", style: "destructive", onPress: () => void api.strava.disconnect().finally(done) },
  ]);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}
