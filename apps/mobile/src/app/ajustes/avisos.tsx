import type { AlertsResponse, EmailDailyStatus } from "@trainiq/client";
import { SceneScreen } from "../../components/home/Terrain";
import { ALERT_KINDS, ALERT_LABELS, type AlertKind, type AlertSettingsPatch } from "@trainiq/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Switch, View } from "react-native";
import { pickFrom } from "../../components/fields";
import { ListInput, ListRow, ListSection, ListSwitch } from "../../components/list";
import { Loading, T } from "../../components/ui";
import { api } from "../../lib/api";
import { enablePush } from "../../lib/push";

const HOURS = Array.from({ length: 18 }, (_, i) => `${String(i + 5).padStart(2, "0")}:00`);
const HALF_HOURS = HOURS.flatMap((h) => [h, h.replace(":00", ":30")]);
const fail = (e: unknown) => Alert.alert("Avisos", e instanceof Error ? e.message : String(e));

/** Avisos: notificación en el iPhone y correo diario con el entreno del día. */
export default function Avisos() {
  const qc = useQueryClient();
  const push = useQuery({ queryKey: ["push"], queryFn: api.push.status });
  const mail = useQuery({ queryKey: ["email-daily"], queryFn: api.emailDaily.get });
  const alerts = useQuery({ queryKey: ["alerts"], queryFn: api.alerts.list });
  if (push.isPending || mail.isPending) return <Loading />;
  const al = alerts.data?.settings;
  const setAlerts = (patch: AlertSettingsPatch) =>
    api.alerts.setSettings(patch).then((settings) => {
      qc.setQueryData<AlertsResponse>(["alerts"], (old) => (old ? { ...old, settings } : old));
      void qc.invalidateQueries({ queryKey: ["alerts"] });
    }, fail);
  const toggleAlert = (k: AlertKind, on: boolean) => al && void setAlerts({ off: on ? al.off.filter((x) => x !== k) : [...al.off, k] });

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
      fail(e);
    }
    void push.refetch();
  };
  const m = mail.data;
  const setMail = (patch: Partial<Pick<EmailDailyStatus, "enabled" | "time" | "address" | "includeYesterday">>) => {
    if (!m) return;
    const next = { enabled: m.enabled, time: m.time, address: m.address, includeYesterday: m.includeYesterday, ...patch };
    api.emailDaily.update(next).then((r) => qc.setQueryData(["email-daily"], r), fail);
  };
  const pushOn = !!push.data?.dailyTime && (push.data?.devices ?? 0) > 0;

  return (
    <SceneScreen onRefresh={() => void Promise.all([push.refetch(), mail.refetch()])} refreshing={push.isRefetching || mail.isRefetching}>
      {push.data?.available && (
        <ListSection title="En el iPhone" footer="Cada día, a la hora elegida, un aviso con lo que toca: entrenos, competición, notas o descanso.">
          <ListSwitch label="Aviso diario" value={pushOn} onChange={(v) => void setPush(v)} />
          {pushOn && (
            <>
              <ListRow label="Hora" value={push.data.dailyTime!} onPress={() => pickFrom("Hora del aviso", HOURS, (i) => void api.push.setDailyTime(HOURS[i]!).then(() => push.refetch(), fail))} />
              <ListRow
                label="Probar aviso"
                tone="accent"
                onPress={() => void api.push.test().then((r) => !r.sent && Alert.alert("Avisos", "No se ha podido entregar el aviso a este móvil."), fail)}
              />
            </>
          )}
        </ListSection>
      )}

      {al && (
        <ListSection title="Avisos inteligentes" footer="Salen arriba en Inicio mientras sigan activos. Claude los ve con get_alerts.">
          {ALERT_KINDS.map((k) => (
            <ListRow
              key={k}
              label={
                <View style={{ flexShrink: 1, gap: 1 }}>
                  <T style={{ fontSize: 17 }}>{ALERT_LABELS[k].title}</T>
                  <T muted small>{ALERT_LABELS[k].hint}</T>
                </View>
              }
              right={<Switch value={!al.off.includes(k)} onValueChange={(v) => toggleAlert(k, v)} />}
            />
          ))}
        </ListSection>
      )}
      {al && pushOn && (
        <ListSection title="Avisos en el iPhone" footer="Una vez al día, los avisos nuevos (los que ya te llegaron no se repiten).">
          <ListSwitch label="Avisarme en el iPhone" value={al.push} onChange={(v) => void setAlerts({ push: v })} />
          {al.push && <ListRow label="Hora" value={al.pushTime} onPress={() => pickFrom("Hora de los avisos", HALF_HOURS, (i) => void setAlerts({ pushTime: HALF_HOURS[i]! }))} />}
        </ListSection>
      )}

      {m && (
        <ListSection
          title="Correo diario"
          footer={
            m.available
              ? "Cada mañana, el entreno del día con sus series y objetivos y un resumen de lo de ayer. Vacío = el correo de tu cuenta."
              : "El servidor todavía no tiene configurado el envío de correo."
          }
        >
          {m.available ? (
            <>
              <ListSwitch label="Enviarme el entreno del día" value={m.enabled} onChange={(v) => setMail({ enabled: v })} />
              {m.enabled && (
                <>
                  <ListRow label="Hora" value={m.time} onPress={() => pickFrom("Hora del correo", HALF_HOURS, (i) => setMail({ time: HALF_HOURS[i]! }))} />
                  <ListInput label="Enviar a" value={m.address ?? ""} placeholder={m.accountEmail} onCommit={(t) => setMail({ address: t || null })} />
                  <ListSwitch label="Incluir el resumen de ayer" value={m.includeYesterday} onChange={(v) => setMail({ includeYesterday: v })} />
                  <ListRow
                    label="Enviarme uno de prueba"
                    tone="accent"
                    onPress={() => void api.emailDaily.test().then((r) => Alert.alert("Correo", `Enviado a ${r.to}.`), fail)}
                  />
                </>
              )}
            </>
          ) : (
            <ListRow label="Correo diario" value="No disponible" />
          )}
        </ListSection>
      )}
    </SceneScreen>
  );
}
