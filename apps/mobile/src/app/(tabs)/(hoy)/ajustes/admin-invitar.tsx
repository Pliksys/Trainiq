import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Share, View } from "react-native";
import { TextField } from "../../../../components/fields";
import { Button, ErrorText, Screen, T } from "../../../../components/ui";
import { api } from "../../../../lib/api";

/** Invitar a alguien: correo (o solo el enlace, para compartirlo por WhatsApp). */
export default function AdminInvitar() {
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ["admin", "summary"], queryFn: api.admin.summary });
  const mail = summary.data?.mail ?? false;
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const invite = useMutation({
    mutationFn: (send: boolean) => api.admin.invite({ email: email.trim(), name: name.trim() || null, message: message.trim() || null, send }),
    onSuccess: async (r) => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      router.back();
      if (r.sent) Alert.alert("Invitación enviada", `Le llega un correo a ${r.email}.`);
      else if (r.url) {
        if (r.sendError) Alert.alert("El correo no salió", `${r.sendError}. Comparte tú el enlace.`);
        await Share.share({ message: `Te invito a Trainiq. Crea tu cuenta aquí: ${r.url}` });
      }
    },
  });
  return (
    <Screen>
      <View style={{ gap: 14 }}>
        <T muted>
          {mail ? "Le llega un correo con un enlace para crear su cuenta." : "El servidor no tiene correo: se crea el enlace y lo compartes tú."} Caduca a los 14 días y sirve una vez.
        </T>
        <TextField label="Correo" value={email} onChange={setEmail} placeholder="nombre@correo.com" email />
        <TextField label="Nombre (opcional, para el saludo)" value={name} onChange={setName} />
        {mail && <TextField label="Mensaje (opcional)" value={message} onChange={setMessage} multiline />}
        <ErrorText error={invite.error} />
        {mail && <Button title="Enviar invitación" kind="brand" onPress={() => invite.mutate(true)} disabled={!email.includes("@")} loading={invite.isPending && invite.variables} />}
        <Button title={mail ? "Solo crear enlace y compartir" : "Crear enlace y compartir"} kind={mail ? "plain" : "brand"} onPress={() => invite.mutate(false)} disabled={!email.includes("@")} loading={invite.isPending && !invite.variables} />
      </View>
    </Screen>
  );
}
