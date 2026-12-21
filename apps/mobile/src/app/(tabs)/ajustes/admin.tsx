import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminUser, Invitation } from "@trainiq/client";
import * as Application from "expo-application";
import * as Clipboard from "expo-clipboard";
import { Stack, router } from "expo-router";
import { Alert, Pressable, Share, View } from "react-native";
import { Avatar } from "../../../components/Avatar";
import { Icon } from "../../../components/Icon";
import { pickFrom } from "../../../components/fields";
import { ListRow, ListSection } from "../../../components/list";
import { ErrorText, Loading, Screen, T } from "../../../components/ui";
import { api } from "../../../lib/api";
import { useColors } from "../../../lib/theme";

/**
 * Admin (solo rol admin; la API lo comprueba): invitaciones pendientes, usuarios y sistema.
 * Invitar se abre en una hoja (admin-invitar).
 */
export default function Admin() {
  const c = useColors();
  const qc = useQueryClient();
  const invitations = useQuery({ queryKey: ["admin", "invitations"], queryFn: api.admin.invitations });
  const users = useQuery({ queryKey: ["admin", "users"], queryFn: api.admin.users });
  const summary = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin"] });
  const fail = (e: unknown) => Alert.alert("Admin", e instanceof Error ? e.message : String(e));
  const resend = useMutation({ mutationFn: api.admin.resend, onSuccess: (r) => (Alert.alert("Invitación reenviada", `Le ha llegado otra vez a ${r.email}.`), refresh()), onError: fail });
  const revoke = useMutation({ mutationFn: api.admin.revoke, onSuccess: refresh, onError: fail });
  const setRole = useMutation({ mutationFn: (u: AdminUser) => api.admin.setRole(u.id, u.role === "admin" ? "athlete" : "admin"), onSuccess: refresh, onError: fail });
  const reset = useMutation({
    mutationFn: (u: AdminUser) => api.admin.passwordReset(u.id, false),
    onSuccess: (r) => void Share.share({ message: `Enlace para cambiar tu contraseña de Trainiq (caduca en 3 días): ${r.url}` }),
    onError: fail,
  });
  const del = useMutation({ mutationFn: ({ id, email }: { id: string; email: string }) => api.admin.deleteUser(id, email), onSuccess: refresh, onError: fail });

  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable hitSlop={10} accessibilityLabel="Invitar a alguien" onPress={() => router.push("/ajustes/admin-invitar")}>
            <Icon name="plus" color={c.accent} size={22} glyph="+" />
          </Pressable>
        ),
      }}
    />
  );
  if (invitations.isPending || users.isPending) return <>{header}<Loading /></>;
  const pending = invitations.data?.filter((i) => i.status === "pending") ?? [];
  const mail = summary.data?.mail ?? false;

  const invitationActions = (i: Invitation) => {
    const opts = ["Compartir enlace", "Copiar enlace", ...(mail ? [i.sentAt ? "Reenviar el correo" : "Enviar por correo"] : []), "Anular"];
    pickFrom(i.email, opts, (k) => {
      const o = opts[k];
      if (o === "Compartir enlace") void Share.share({ message: `Te invito a Trainiq. Crea tu cuenta aquí: ${i.url}` });
      else if (o === "Copiar enlace") void Clipboard.setStringAsync(i.url!);
      else if (o === "Anular")
        Alert.alert("Anular la invitación", `El enlace de ${i.email} dejará de valer.`, [
          { text: "Cancelar", style: "cancel" },
          { text: "Anular", style: "destructive", onPress: () => revoke.mutate(i.id) },
        ]);
      else resend.mutate(i.id);
    }, opts.length - 1);
  };

  const userActions = (u: AdminUser) => {
    const opts = [u.role === "admin" ? "Quitar admin" : "Hacer admin", "Enlace para cambiar la contraseña", "Borrar la cuenta y sus datos…"];
    pickFrom(u.name, opts, (k) => {
      if (k === 0) setRole.mutate(u);
      else if (k === 1) reset.mutate(u);
      else
        Alert.prompt(
          "Borrar la cuenta",
          `Se borran la cuenta de ${u.name} y todos sus datos. No se puede deshacer. Escribe ${u.email} para confirmar.`,
          [
            { text: "Cancelar", style: "cancel" },
            { text: "Borrar", style: "destructive", onPress: (text?: string) => del.mutate({ id: u.id, email: text ?? "" }) },
          ],
          "plain-text",
          "",
          "email-address",
        );
    }, 2);
  };

  return (
    <>
      {header}
      <Screen onRefresh={refresh} refreshing={invitations.isRefetching || users.isRefetching}>
        <ErrorText error={invitations.error ?? users.error} />
        <ListSection
          title="Invitaciones pendientes"
          footer={pending.length ? "Toca una para compartir el enlace, reenviarla o anularla. «+» invita a alguien." : "No hay invitaciones pendientes. Toca «+» para invitar a alguien."}
        >
          {pending.map((i) => (
            <ListRow
              key={i.id}
              onPress={() => invitationActions(i)}
              chevron={false}
              label={
                <View style={{ flexShrink: 1, gap: 2 }}>
                  <T numberOfLines={1} style={{ fontSize: 17 }}>{i.email}</T>
                  <T muted small>{(i.sentAt ? `Enviada ${dayLabel(i.sentAt)}` : "Solo enlace") + ` · caduca ${expiresLabel(i.expiresAt)}`}</T>
                </View>
              }
              right={<Icon name="ellipsis" color={c.muted} size={18} glyph="…" />}
            />
          ))}
        </ListSection>

        <ListSection title={`Usuarios · ${users.data?.length ?? 0}`} footer="Tu cuenta no se puede cambiar de rol ni borrar desde aquí, para que siempre quede un admin.">
          {(users.data ?? []).map((u) => (
            <ListRow
              key={u.id}
              left={<Avatar user={u} size={32} />}
              onPress={u.isYou ? undefined : () => userActions(u)}
              label={
                <View style={{ flexShrink: 1, gap: 2 }}>
                  <T numberOfLines={1} style={{ fontSize: 17 }}>{u.name}{u.isYou ? " (tú)" : ""}</T>
                  <T muted small numberOfLines={1}>{`${u.role === "admin" ? "Admin" : "Atleta"} · ${seenLabel(u.lastSeenAt)}`}</T>
                </View>
              }
            />
          ))}
        </ListSection>

        {summary.data && (
          <ListSection title="Sistema">
            <ListRow label="Registro" value={summary.data.signup === "invite" ? "Solo por invitación" : "Abierto"} />
            <ListRow label="Correo" value={summary.data.mail ? "Configurado" : "Sin configurar"} />
            <ListRow label="Versión" value={Application.nativeApplicationVersion ?? "—"} />
          </ListSection>
        )}
      </Screen>
    </>
  );
}

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysAgo = (iso: string) => Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / DAY);

function dayLabel(iso: string): string {
  const d = daysAgo(iso);
  if (d <= 0) return "hoy";
  if (d === 1) return "ayer";
  return `el ${new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}`;
}

function expiresLabel(iso: string): string {
  const d = Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / DAY));
  return d <= 1 ? "hoy" : `en ${d} días`;
}

function seenLabel(iso: string | null): string {
  if (!iso) return "sin entrar";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 15 * 60_000) return "ahora";
  if (ms < 12 * 3_600_000) return `hace ${Math.max(1, Math.round(ms / 3_600_000))} h`;
  const d = daysAgo(iso);
  if (d <= 0) return "hoy";
  if (d === 1) return "ayer";
  return `hace ${d} días`;
}
