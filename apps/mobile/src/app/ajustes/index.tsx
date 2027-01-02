import { ATHLETE_TYPE_LABELS, LOCALE_LABELS } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { useQuery } from "@tanstack/react-query";
import * as Application from "expo-application";
import { router } from "expo-router";
import { Alert, Pressable, View } from "react-native";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icon";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, T } from "../../components/ui";
import { api, session } from "../../lib/api";
import { THEME_PREF_LABELS, useThemePref } from "../../lib/theme";
import { appVersionLabel } from "../../lib/updates";

/** Perfil del atleta (se abre con la foto de arriba): foto, nombre y, debajo, Configuración, Idioma, Admin (si lo es) y Cerrar sesión. */
export default function Perfil() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const admin = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary, enabled: me.data?.role === "admin" });
  const themePref = useThemePref();
  if (me.isPending) return <Loading />;
  const u = me.data;
  if (!u) return <SceneScreen><ErrorText error={me.error} /></SceneScreen>;
  const sub = [u.athleteType ? ATHLETE_TYPE_LABELS[u.athleteType] : null, u.age != null ? `${u.age} años` : null].filter(Boolean).join(" · ");
  const version = appVersionLabel(Application.nativeApplicationVersion, Application.nativeBuildVersion);
  const badge = (name: Parameters<typeof Icon>[0]["name"], bg: string, glyph: string) => (
    <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Icon name={name} color="#fff" size={17} glyph={glyph} />
    </View>
  );

  return (
    <SceneScreen onRefresh={() => void me.refetch()} refreshing={me.isRefetching}>
      <Pressable onPress={() => router.push("/ajustes/cuenta")} style={{ alignItems: "center", gap: 6, paddingVertical: 12 }}>
        <Avatar user={u} size={96} />
        <T bold style={{ fontSize: 24, marginTop: 6 }}>{u.name}</T>
        <T muted>{sub || u.email}</T>
      </Pressable>

      <ListSection>
        <ListRow left={badge("gearshape.fill", "#8e8e93", "⚙")} label="Configuración" onPress={() => router.push("/ajustes/configuracion")} />
        <ListRow left={badge("globe", "#0891b2", "🌐")} label="Idioma" value={LOCALE_LABELS[u.locale ?? "es"]} onPress={() => router.push("/ajustes/idioma")} />
        <ListRow left={badge("circle.lefthalf.filled", "#64748b", "◐")} label="Apariencia" value={THEME_PREF_LABELS[themePref]} onPress={() => router.push("/ajustes/apariencia")} />
      </ListSection>

      {u.role === "admin" && (
        <ListSection>
          <ListRow
            left={badge("checkmark.shield.fill", "#334155", "◆")}
            label="Admin"
            value={admin.data?.pendingInvitations ? `${admin.data.pendingInvitations} ${admin.data.pendingInvitations === 1 ? "pendiente" : "pendientes"}` : undefined}
            onPress={() => router.push("/ajustes/admin")}
          />
        </ListSection>
      )}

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
      <T muted small style={{ textAlign: "center" }}>Trainiq {version}</T>
    </SceneScreen>
  );
}
