import { useQuery } from "@tanstack/react-query";
import { SceneScreen } from "../../components/home/Terrain";
import * as WebBrowser from "expo-web-browser";
import * as Application from "expo-application";
import { router } from "expo-router";
import { Alert, Linking, Share } from "react-native";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, Screen } from "../../components/ui";
import { API_URL, api } from "../../lib/api";
import { useHeartRate } from "../../lib/heartRate";
import { THEME_PREF_LABELS, useThemePref } from "../../lib/theme";
import { appVersionLabel } from "../../lib/updates";

/** Configuración al estilo de TrainingPeaks: listas agrupadas que llevan a cada sección. */
export default function Configuracion() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const garmin = useQuery({ queryKey: ["garmin"], queryFn: api.garmin.status });
  const cerebro = useQuery({ queryKey: ["cerebro"], queryFn: api.cerebro.status });
  const tp = useQuery({ queryKey: ["trainerplan"], queryFn: api.trainerplan.status });
  const push = useQuery({ queryKey: ["push"], queryFn: api.push.status });
  const mail = useQuery({ queryKey: ["email-daily"], queryFn: api.emailDaily.get });
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: api.ai.status });
  const strava = useQuery({ queryKey: ["strava"], queryFn: api.strava.status });
  const feed = useQuery({ queryKey: ["calendar-feed"], queryFn: api.calendarFeed.get });
  const themePref = useThemePref();
  const hr = useHeartRate();
  if (me.isPending) return <Loading />;
  const u = me.data;
  const g = garmin.data;
  const st = strava.data;
  // Con una actualización en caliente, la versión es la de la actualización (no la del binario).
  const avisos = [push.data?.dailyTime && push.data.devices > 0 ? "iPhone" : null, mail.data?.enabled ? "correo" : null].filter(Boolean).join(" y ") || "Desactivados";
  const version = appVersionLabel(Application.nativeApplicationVersion, Application.nativeBuildVersion);

  return (
    <SceneScreen onRefresh={() => void Promise.all([me.refetch(), garmin.refetch(), strava.refetch()])} refreshing={me.isRefetching}>
      <ErrorText error={me.error} />
      {u && (
        <ListSection title="Atleta">
          <ListRow label="Cuenta" onPress={() => router.push("/ajustes/cuenta")} />
          <ListRow label="Métricas" onPress={() => router.push("/ajustes/metricas")} />
          <ListRow label="Zonas" onPress={() => router.push("/ajustes/zonas")} />
          <ListRow label="Material" onPress={() => router.push("/ajustes/material")} />
          <ListRow label="Avituallamiento" onPress={() => router.push("/ajustes/avituallamiento")} />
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
                  Alert.alert("TrainerPlan", "Conecta la clave de la API de TrainerPlan y elige qué se importa desde la web: Configuración → Conexiones → TrainerPlan.");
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
                    ? `Conectado a ${cerebro.data.connection.repo} (${cerebro.data.connection.branch}). Se gestiona desde la web: Configuración → Conexiones.`
                    : "Conecta el repositorio de GitHub de tu cerebro desde la web: Configuración → Conexiones → Cerebro.",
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

      <ListSection title="Avisos e IA">
        <ListRow label="Avisos y correo diario" value={avisos} onPress={() => router.push("/ajustes/avisos")} />
        <ListRow label="Calendario del iPhone" value={feed.data?.url ? "Activado" : "Desactivado"} onPress={() => calendarFeedMenu(feed.data?.url ?? null, () => void feed.refetch())} />
        <ListRow label="Atleta IA" value={ai.data?.available ? (ai.data.enabled ? "Activado" : "Desactivado") : "No disponible"} onPress={() => router.push("/ajustes/ia")} />
      </ListSection>

      <ListSection title="Ajustes de la app">
        <ListRow label="Dispositivos" value={hr.device?.name ?? "Ninguno"} onPress={() => router.push("/dispositivos")} />
        <ListRow label="Apariencia" value={THEME_PREF_LABELS[themePref]} onPress={() => router.push("/ajustes/apariencia")} />
        <ListRow label="Servidor" value={API_URL.replace(/^https?:\/\//, "")} />
        <ListRow label="Versión" value={version} />
      </ListSection>

    </SceneScreen>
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

/**
 * Calendario suscribible (.ics): abrir el enlace webcal:// hace que iOS pregunte si suscribirse
 * en Calendario. El enlace también se puede compartir (Google Calendar, Outlook…).
 */
function calendarFeedMenu(url: string | null, done: () => void) {
  const subscribe = (u: string) => void Linking.openURL(u.replace(/^https?:/, "webcal:")).catch((e: Error) => Alert.alert("Calendario", e.message));
  const fail = (e: Error) => Alert.alert("Calendario", e.message);
  if (!url) {
    Alert.alert("Calendario del iPhone", "Crea un enlace privado para ver tus entrenos, competiciones y notas en la app Calendario. Se actualiza solo.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Crear y añadir", onPress: () => void api.calendarFeed.rotate().then((r) => r.url && subscribe(r.url)).catch(fail).finally(done) },
    ]);
    return;
  }
  Alert.alert("Calendario del iPhone", "Cualquiera que tenga el enlace ve tu calendario. Si lo compartes sin querer, cámbialo.", [
    { text: "Añadir a Calendario", onPress: () => subscribe(url) },
    { text: "Compartir enlace", onPress: () => void Share.share({ message: url }) },
    {
      text: "Cambiar enlace",
      onPress: () =>
        Alert.alert("Cambiar enlace", "El actual dejará de funcionar y tendrás que volver a suscribirte.", [
          { text: "Cancelar", style: "cancel" },
          { text: "Cambiar", onPress: () => void api.calendarFeed.rotate().then((r) => r.url && subscribe(r.url)).catch(fail).finally(done) },
        ]),
    },
    { text: "Desactivar", style: "destructive", onPress: () => void api.calendarFeed.disable().catch(fail).finally(done) },
    { text: "Cerrar", style: "cancel" },
  ]);
}
