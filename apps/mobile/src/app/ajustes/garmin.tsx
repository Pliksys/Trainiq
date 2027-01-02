import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SceneScreen } from "../../components/home/Terrain";
import { Alert } from "react-native";
import { ListRow, ListSection, ListSwitch } from "../../components/list";
import { ErrorText, Loading, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";
import { fmt } from "../../lib/format";

export default function Garmin() {
  const c = useColors();
  const qc = useQueryClient();
  const garmin = useQuery({ queryKey: ["garmin"], queryFn: api.garmin.status });
  const sync = useMutation({
    mutationFn: () => api.garmin.sync(),
    onSuccess: (r) => {
      void qc.invalidateQueries();
      Alert.alert("Garmin", `${r.imported} importada${r.imported === 1 ? "" : "s"}${r.failed ? `, ${r.failed} con error` : ""}.`);
    },
  });
  const toggle = useMutation({ mutationFn: (on: boolean) => api.garmin.setPushWorkouts(on), onSettled: () => void qc.invalidateQueries({ queryKey: ["garmin"] }) });
  const sessions = useMutation({ mutationFn: (on: boolean) => api.garmin.setPushActivities(on), onSettled: () => void qc.invalidateQueries({ queryKey: ["garmin"] }) });
  const push = useMutation({
    mutationFn: api.garmin.pushWorkouts,
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["garmin"] });
      Alert.alert("Garmin", `${r.pushed} enviados, ${r.deleted} quitados${r.failed ? `, ${r.failed} con error` : ""}.`);
    },
  });
  if (garmin.isPending) return <Loading />;
  const g = garmin.data;
  if (!g) return <SceneScreen><ErrorText error={garmin.error} /></SceneScreen>;
  if (!g.connected)
    return (
      <SceneScreen>
        <ListSection footer="Conéctalo desde la web: Configuración → Conexiones.">
          <ListRow label="Estado" value="No conectado" />
        </ListSection>
      </SceneScreen>
    );
  return (
    <SceneScreen onRefresh={() => void garmin.refetch()} refreshing={garmin.isRefetching}>
      <ListSection
        title="Cuenta"
        footer={g.status === "reauth" ? "Garmin ha pedido volver a iniciar sesión: vuelve a conectarlo desde la web." : "Las actividades nuevas se importan solas; aquí puedes forzarlo."}
      >
        <ListRow label="Cuenta" value={g.displayName ?? "Conectada"} />
        <ListRow label="Estado" value={g.status === "reauth" ? "Volver a conectar" : "Conectado"} />
        <ListRow label="Última sincronización" value={g.lastSyncAt ? `${fmt.short(g.lastSyncAt)} ${fmt.time(g.lastSyncAt)}` : "—"} />
      </ListSection>
      <ListSection
        title="Entrenos al reloj"
        footer="Los entrenos estructurados de carrera, bici y natación de los próximos 14 días se crean en el calendario de Garmin Connect con tus vatios, pulsaciones y ritmos; el reloj los recibe al sincronizar. Va todo lo del calendario, también lo de tu entrenador/a (si usas TrainerPlan, desactiva allí el envío a Garmin para que no se dupliquen). Se envía al cambiar algo y una vez al día. Al desactivarlo, se quitan los que queden por hacer."
      >
        <ListSwitch label="Enviar los entrenos al reloj" value={!!g.pushWorkouts} onChange={(v) => !toggle.isPending && toggle.mutate(v)} />
        {g.pushWorkouts && (
          <>
            <ListRow label="En Garmin" value={`${g.pushedWorkouts ?? 0} entrenos`} />
            <ListRow label={push.isPending ? "Enviando…" : "Enviar ahora"} tone="accent" onPress={() => !push.isPending && push.mutate()} />
          </>
        )}
      </ListSection>
      {g.workoutsError ? <T small style={{ color: c.danger }}>{g.workoutsError}</T> : null}
      <ListSection
        title="Fuerza hecha en Trainiq"
        footer="La fuerza y la movilidad que completes en Trainiq sin grabarlas con el reloj se suben a Garmin Connect como actividad de Fuerza, con ejercicios, repeticiones y peso (sin pulso ni calorías). Se espera una hora por si llega la del reloj; si llega más tarde, se queda la del reloj y se quita la subida. Cuenta lo que hagas desde que lo actives."
      >
        <ListSwitch label="Subirla a Garmin" value={!!g.pushActivities} onChange={(v) => !sessions.isPending && sessions.mutate(v)} />
        {g.pushActivities && <ListRow label="Subidas" value={`${g.uploadedActivities ?? 0} sesiones`} />}
      </ListSection>
      {g.pushActivities && g.activitiesError ? <T small style={{ color: c.danger }}>{g.activitiesError}</T> : null}
      <ErrorText error={sync.error ?? toggle.error ?? sessions.error ?? push.error} />
      <ListSection>
        <ListRow label={sync.isPending ? "Sincronizando…" : "Sincronizar ahora"} tone="accent" onPress={() => !sync.isPending && sync.mutate()} />
      </ListSection>
    </SceneScreen>
  );
}
