import { router } from "expo-router";
import { SceneScreen } from "../../components/home/Terrain";
import { ATHLETE_TYPE_LABELS, ATHLETE_TYPES, GENDER_LABELS, GENDERS } from "@trainiq/core";
import { useQueryClient } from "@tanstack/react-query";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { Avatar } from "../../components/Avatar";
import { pickFrom } from "../../components/fields";
import { ListInput, ListRow, ListSection } from "../../components/list";
import { ErrorText, Loading, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useProfile } from "../../lib/profile";
import { useColors } from "../../lib/theme";

export default function Cuenta() {
  const c = useColors();
  const qc = useQueryClient();
  const { me, save } = useProfile();
  const [busy, setBusy] = useState(false);
  if (me.isPending) return <Loading />;
  const u = me.data;
  if (!u) return <SceneScreen><ErrorText error={me.error} /></SceneScreen>;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["me"] });
    } catch (e) {
      Alert.alert("Foto de perfil", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const choosePhoto = () =>
    run(async () => {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1 });
      const asset = r.canceled ? null : r.assets[0];
      if (!asset) return;
      // Cuadrado de 256 px en JPEG: cabe de sobra en el límite de la API y carga al instante.
      const img = await ImageManipulator.manipulate(asset.uri).resize({ width: 256, height: 256 }).renderAsync();
      const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
      if (!out.base64) throw new Error("No se pudo procesar la foto");
      await api.me.setAvatar(`data:image/jpeg;base64,${out.base64}`);
    });
  const photoMenu = () =>
    u.avatar
      ? pickFrom("Foto de perfil", ["Elegir otra foto", "Quitar foto"], (i) => void (i === 0 ? choosePhoto() : run(() => api.me.removeAvatar())), 1)
      : void choosePhoto();

  return (
    <SceneScreen>
      <View style={{ alignItems: "center", gap: 8, paddingVertical: 8 }}>
        <Pressable onPress={photoMenu} disabled={busy}>
          <Avatar user={u} size={96} />
          {busy && (
            <View style={{ position: "absolute", inset: 0, borderRadius: 48, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="#fff" />
            </View>
          )}
        </Pressable>
        <Pressable onPress={photoMenu} disabled={busy} hitSlop={8}>
          <T style={{ color: c.accent, fontSize: 16 }}>{u.avatar ? "Cambiar foto" : "Añadir foto"}</T>
        </Pressable>
      </View>

      <ListSection title="Perfil">
        <ListInput label="Nombre" value={u.name} onCommit={(t) => t && save({ name: t })} />
        <ListRow label="Correo electrónico" value={u.email} />
      </ListSection>

      <ListSection title="Atleta" footer="Lo usa el coach para ajustar los planes y las recomendaciones.">
        <ListRow
          label="Género"
          value={u.gender ? GENDER_LABELS[u.gender] : "Sin indicar"}
          onPress={() => pickFrom("Género", GENDERS.map((g) => GENDER_LABELS[g]), (i) => save({ gender: GENDERS[i] }))}
        />
        <ListInput
          label="Nacimiento"
          value={u.birthDate ? toDmy(u.birthDate) : ""}
          placeholder="dd/mm/aaaa"
          keyboardType="numbers-and-punctuation"
          onCommit={(t) => {
            if (!t) return save({ birthDate: null });
            const iso = fromDmy(t);
            if (iso) save({ birthDate: iso });
            else Alert.alert("Fecha de nacimiento", "Escríbela como dd/mm/aaaa, por ejemplo 14/03/1988.");
          }}
        />
        {u.age != null && <ListRow label="Edad" value={`${u.age} años`} />}
        <ListRow
          label="Tipo de atleta"
          value={u.athleteType ? ATHLETE_TYPE_LABELS[u.athleteType] : "Sin indicar"}
          onPress={() => pickFrom("Tipo de atleta", ATHLETE_TYPES.map((t) => ATHLETE_TYPE_LABELS[t]), (i) => save({ athleteType: ATHLETE_TYPES[i] }))}
        />
      </ListSection>

      <ListSection title="Región" footer="Las fechas del calendario usan tu zona horaria. El correo y la contraseña se cambian en la web.">
        <ListRow label="Zona horaria" value={u.timeZone} />
        <ListRow label="Unidades" value="Métrica" />
      </ListSection>

      <ListSection title="Tiempo" footer="Para la previsión del entreno de hoy y los avisos. Solo la ciudad: no se usa tu ubicación.">
        <ListRow label="Localidad" value={u.weatherPlace?.name ?? "Sin elegir"} onPress={() => router.push("/ajustes/localidad")} />
      </ListSection>
    </SceneScreen>
  );
}

const toDmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** "14/3/1988" o "1988-03-14" → "1988-03-14"; null si no es una fecha pasada válida. */
function fromDmy(text: string): string | null {
  const dmy = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  const iso = dmy ? `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}` : /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  if (!iso) return null;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso || dt > new Date()) return null;
  return iso;
}
